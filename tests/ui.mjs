import {navigate,routeLink} from './helpers/navigate.mjs';
import {openPreview} from './helpers/preview.mjs';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { zipSync, strToU8 } from 'fflate';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { createBridge } from '../runner/bridge.mjs';
const require=createRequire(import.meta.url), out=path.resolve('evidence/screens');
await fs.mkdir(out,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'error'});
await server.listen();
const url='http://127.0.0.1:'+server.httpServer.address().port;
let browser, page, bridge;
const checks=[], errors=[], start=performance.now();
async function check(name,fn) {
  const t=performance.now();
  try {await fn();checks.push({name,pass:true,ms:Math.round(performance.now()-t)});console.log('통과 · '+name);}
  catch(e){checks.push({name,pass:false,error:e.message});throw e;}
}
const action=(a)=>page.locator('[data-action="'+a+'"]');
const dialog=()=>page.locator('dialog[open]');
async function click(a){await action(a).first().click();}
async function nav(p){
  const menu=page.locator('.mobile-menu');if(await menu.isVisible())await menu.click();
  await navigate(page,p);
}
async function waitAnalysis(){await page.locator('.progress-text').waitFor({state:'hidden',timeout:30000});}
try {
  browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
  const context=await browser.newContext({viewport:{width:1440,height:960},acceptDownloads:true});
  page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
  await check('상세 모드 전환과 시작 화면',async()=>{await page.goto(url);await nav('settings');await action('toggle-mode').first().click();
    await page.locator('[data-action="toggle-mode"]').filter({hasText:'간편 모드'}).waitFor();await click('go-home');
    await page.getByRole('heading',{name:/프로그램을 수정한 뒤/}).waitFor();await page.screenshot({path:path.join(out,'01-start.png')});});
  await check('프로젝트 생성 및 잘못된 ZIP 거부',async()=>{
    await click('new-project');await dialog().locator('[name="name"]').fill('회귀 검증 시험');await dialog().getByRole('button',{name:'프로젝트 생성'}).click();
    await dialog().locator('[name="label"]').fill('v1');await dialog().locator('[name="method"]').selectOption('zip');
    await dialog().locator('[data-input="source"]').setInputFiles({name:'bad.zip',mimeType:'application/zip',buffer:Buffer.from('bad zip')});
    await dialog().getByText(/ZIP을 읽지 못했습니다|ZIP에 분석 가능한 소스/).waitFor();
  });
  const zip=(js)=>Buffer.from(zipSync({'app/index.html':strToU8('<!doctype html><html><body><button id="go">시작</button><script src="app.js"></script></body></html>'),'app/app.js':strToU8(js)}));
  async function setZip(js){
    await dialog().locator('[data-input="source"]').setInputFiles({name:'project.zip',mimeType:'application/zip',buffer:zip(js)});
    await dialog().getByText('2개 파일 준비',{exact:false}).waitFor();
    await dialog().getByRole('button',{name:'버전 저장'}).click();await dialog().waitFor({state:'hidden'});
  }
  await check('이전·이후 ZIP 등록과 코드 비교',async()=>{
    await setZip('function go(){return 1;} document.querySelector("#go").onclick=go;');
    await click('add-version');await dialog().locator('[name="label"]').fill('v2');await dialog().locator('[name="method"]').selectOption('zip');
    await setZip('function go(){return 2;} document.querySelector("#go").onclick=go;');await waitAnalysis();
    await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor();await nav('code');
    await page.getByText('app.js',{exact:true}).first().click();await click('unified');
    assert.match(await page.locator('.unified').innerText(),/return 2/);
    await click('split');await page.locator('[data-change="whitespace"]').check();
  });
  await check('시나리오 편집과 단계 저장',async()=>{
    await nav('tests');await click('new-scenario');
    await dialog().locator('[name="name"]').fill('버튼 확인');
    await dialog().locator('[data-action="step-add"]').click();
    await dialog().locator('[name="action-1"]').selectOption('visible');await dialog().locator('[name="target-1"]').fill('#go');
    await dialog().getByRole('button',{name:'동작 저장'}).click();await dialog().waitFor({state:'hidden'});
    await page.getByRole('button',{name:'버튼 확인'}).waitFor();
      await click('import-scenarios');
      await dialog().locator('[name="file"]').setInputFiles({name:'recorded.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schema:1,scenarios:[{id:'recorded-test',name:'기록 가져오기 확인',viewport:{width:1366,height:768},steps:[{id:'start',action:'goto',target:'/',value:'',timeoutMs:3000}]}]}))});
      await dialog().getByRole('button',{name:'가져오기'}).click();await dialog().waitFor({state:'hidden'});
      await page.getByRole('button',{name:'기록 가져오기 확인'}).waitFor();
  });
  await check('이미지 비교 및 승인',async()=>{
    await nav('visual');await click('new-visual');
    await dialog().locator('[name="name"]').fill('화면 비교 시험');
    const png=await page.screenshot();
    for(const field of ['before','after'])await dialog().locator('[name="'+field+'"]').setInputFiles({name:field+'.png',mimeType:'image/png',buffer:png});
    await dialog().getByRole('button',{name:'비교 추가'}).click();await dialog().waitFor({state:'hidden'});
    await page.getByText('변경 픽셀 0%',{exact:false}).waitFor();await click('approve-visual');
    await page.getByText('승인',{exact:true}).first().waitFor();
  });
  await check('가상 자료 분리와 지표 비교',async()=>{
    await nav('behavior');await click('demo-trace');await page.getByText('악화 경고',{exact:true}).first().waitFor();
    assert.equal(await page.locator('[data-change="source"]').inputValue(),'synthetic');
  });
  await check('보고서 HTML 저장과 백업 복원',async()=>{
    await nav('report');
    const [report]=await Promise.all([page.waitForEvent('download'),click('save-report')]);
    const html=await fs.readFile(await report.path(),'utf8');assert.match(html,/회귀 검증 시험/);assert.match(html,/기존 기능 작동 확인/);
    const [backup]=await Promise.all([page.waitForEvent('download'),click('export-project')]);
    const buf=await fs.readFile(await backup.path());
    await click('projects');await dialog().locator('[data-action="restore-project"]').click();
    await dialog().locator('[name="file"]').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:buf});
    await dialog().getByRole('button',{name:'복원'}).click();await dialog().waitFor({state:'hidden'});await waitAnalysis();
    assert.match(await page.locator('.context-project').innerText(),/회귀 검증 시험/);
  });
  await check('새로고침과 테마 유지',async()=>{
    await click('theme');await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
    await page.reload();await page.locator('.context-project').getByText('회귀 검증 시험',{exact:true}).waitFor();
    await nav('overview');await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor();await waitAnalysis();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');await click('theme');
  });
  await check('사용자 제외 설정 저장과 복원',async()=>{
    await nav('settings');
    const form=page.locator('form[data-form="settings"]'), patterns=form.locator('[name="excludePatterns"]');
    await patterns.fill('tests/fixtures/**');await form.getByRole('button',{name:'설정 저장'}).click();
    await page.getByText('설정을 저장했습니다.',{exact:true}).waitFor();
    await page.reload();await page.getByRole('heading',{name:'설정',exact:true}).waitFor();await waitAnalysis();
    await nav('settings');assert.equal(await patterns.inputValue(),'tests/fixtures/**');
    await patterns.fill('');await form.getByRole('button',{name:'설정 저장'}).click();
    await page.getByText('설정을 저장했습니다.',{exact:true}).waitFor();
  });
  await check('GitHub 요청 제한 안내',async()=>{
    await page.route('https://api.github.com/**',r=>r.fulfill({status:403,contentType:'application/json',body:'{}',headers:{'access-control-allow-origin':'*'}}));
    await click('add-version');await dialog().locator('[name="method"]').selectOption('github');
    await dialog().locator('[name="repo"]').fill('https://github.com/example/project');
    await dialog().locator('[data-action="github-refs"]').click();await dialog().getByText(/GitHub 요청 제한/).waitFor();
    await dialog().locator('[data-action="close-modal"]').first().click();await page.unroute('https://api.github.com/**');
  });
  await check('실제 퀴즈 시험본 불러오기',async()=>{
    await openPreview(page);await dialog().locator('[data-action="load-example-default"]').click();
    await page.waitForFunction(()=>document.querySelector('.context-project')?.textContent?.includes('Memora'),{},{timeout:60000});await waitAnalysis();
    await page.getByText('우선 점검 항목',{exact:true}).waitFor();
  });
  await check('로컬 실행기 인증과 두 버전 일괄 검증',async()=>{
    const beforeId=await page.locator('[data-change="before"]').inputValue(),afterId=await page.locator('[data-change="after"]').inputValue();
    bridge=await createBridge({beforeRoot:path.resolve('public/examples/quiz/after'),afterRoot:path.resolve('public/examples/quiz/fault'),
      beforeId,afterId,origin:url,port:0,browserPath:process.env.PATCHSCOPE_BROWSER});
    const endpoint='http://127.0.0.1:'+bridge.port;
    assert.equal((await fetch(endpoint+'/health',{headers:{Origin:url,'X-PatchScope-Token':'bad'}})).status,401);
    assert.equal((await fetch(endpoint+'/health',{headers:{Origin:'https://other.example','X-PatchScope-Token':bridge.token}})).status,403);
    await nav('tests');await click('connect-bridge');
    await dialog().locator('[name="port"]').fill(String(bridge.port));await dialog().locator('[name="token"]').fill(bridge.token);
    await dialog().getByRole('button',{name:'연결 확인'}).click();await dialog().waitFor({state:'hidden'});
    await click('run-bridge');await page.getByText('두 버전의 테스트 결과를 저장했습니다.').waitFor({timeout:90000});
    await bridge.close();bridge=undefined;
  });
  await check('주요 화면 스크린샷과 탐색',async()=>{
    const sections=['overview','code','tests','visual','behavior','issues','report','settings'];
    for(const [i,p] of sections.entries()) {
      await nav(p);await page.locator('main h1').waitFor();
      if(p==='code'){
        await page.locator('[data-action="file"][data-path="index.html"]').click();
        const panes=page.locator('.split > div');
        const dimensions=await panes.first().evaluate(el=>({width:el.clientWidth,content:el.scrollWidth,overflow:getComputedStyle(el).overflowX}));
        assert.ok(dimensions.content>dimensions.width&&dimensions.overflow==='auto',JSON.stringify(dimensions));
        await panes.first().evaluate(el=>{el.scrollTop=el.scrollHeight;});
        await page.waitForFunction(()=>{const p=[...document.querySelectorAll('.split > div')];return p.length===2&&Math.abs(p[0].scrollTop-p[1].scrollTop)<=1;});
      }
      if(p==='visual'){await click('visual-from-run');await dialog().locator('[name="id"]').selectOption({index:0});
        await dialog().getByRole('button',{name:'비교 추가'}).click();await dialog().waitFor({state:'hidden'});
        await page.getByText(/변경 픽셀/).waitFor();}
      if(p==='behavior'){await click('demo-trace');await page.getByText('악화 경고',{exact:true}).first().waitFor();}
      await page.waitForFunction(()=>!document.querySelector('#toast')?.textContent,{},{timeout:10000});
      await page.screenshot({path:path.join(out,String(i+2).padStart(2,'0')+'-'+p+'.png'),fullPage:true});
    }
  });
  await check('실행 화면 가져오기와 차이 표시',async()=>{
    await nav('visual');
    await page.getByText(/변경 픽셀/).waitFor();await click('visual-diff');await page.getByAltText('변경 픽셀 강조').waitFor();
    await page.getByRole('heading',{name:'요소 변경'}).waitFor();
  });
  await check('문제에서 코드 위치로 이동',async()=>{
    await nav('issues');await action('open-issue').first().click();
    await dialog().getByRole('heading',{name:'문제 발생 과정'}).waitFor();
      await dialog().locator('[data-action="ai-review"]').click();
      await dialog().locator('[name="response"]').fill(JSON.stringify({hypothesis:'시험용 가설',test:'같은 동작 재시험'}));
      await dialog().getByRole('button',{name:'제안 저장'}).click();await dialog().waitFor({state:'hidden'});
      await action('open-issue').first().click();await dialog().getByText('시험용 가설').waitFor();
    await dialog().locator('[name="status"]').selectOption('review');await dialog().getByRole('button',{name:'검토 저장'}).click();
    await dialog().waitFor({state:'hidden'});
  });
  await check('접근성 자동 검사',async()=>{
    await nav('overview');await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
    const audit=await page.evaluate(async()=>globalThis.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
    await fs.writeFile('evidence/verification/axe.json',JSON.stringify(audit.violations,null,2));
    assert.equal(audit.violations.filter(v=>['critical','serious'].includes(v.impact)).length,0,JSON.stringify(audit.violations.map(v=>[v.id,v.impact])));
  });
  await check('모바일 화면과 수평 넘침',async()=>{
    await page.setViewportSize({width:390,height:844});await nav('overview');await page.screenshot({path:path.join(out,'10-mobile.png'),fullPage:true});
    const size=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth}));
    assert.ok(size.scroll<=size.width+1,JSON.stringify(size));
    await nav('code');await page.screenshot({path:path.join(out,'11-mobile-code.png'),fullPage:true});
  });
  await check('미처리 브라우저 예외 없음',async()=>assert.deepEqual(errors,[]));
} catch(e) {console.error(e);process.exitCode=1;if(page)await page.screenshot({path:path.join(out,'failure.png'),fullPage:true}).catch(()=>{});}
finally {
  await fs.writeFile('evidence/verification/ui.json',JSON.stringify({checks,errors,durationMs:Math.round(performance.now()-start)},null,2));
  if(bridge)await bridge.close();if(browser)await browser.close();await server.close();
}
