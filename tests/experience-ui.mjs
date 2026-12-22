import {navigate,routeLink} from './helpers/navigate.mjs';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {zipSync,strToU8,unzipSync} from 'fflate';
import {createBridge} from '../runner/bridge.mjs';
import {redact} from '../src/core/requests.ts';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

const out=path.resolve('evidence/experience'), scratch=await fs.mkdtemp(path.join(os.tmpdir(),'patchscope-ui-'));
await fs.mkdir(out,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
const origin='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const checks=[];let bridge;
const require=createRequire(import.meta.url);
const action=(p,a)=>p.locator('[data-action="'+a+'"]');
const dialog=p=>p.locator('dialog[open]');
async function check(name,fn) {
  try {await fn();checks.push({name,status:'pass'});console.log('통과',name);}
  catch(e){checks.push({name,status:'fail',error:e.message});console.error('실패',name,e.message);process.exitCode=1;}
}
async function fresh(viewport={width:1440,height:960}) {
  const ctx=await browser.newContext({viewport,acceptDownloads:true,permissions:['clipboard-read','clipboard-write']});
  const page=await ctx.newPage();await page.goto(origin);await page.getByRole('heading',{name:/하나를 고쳤더니 다른 기능이/}).waitFor();
  await page.locator('.cover-button img').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode())));return {ctx,page};
}
async function load(page,id='onbit') {
  await action(page,'preview-example').filter({hasNot:page.locator('nothing')}).count();
  await page.locator('[data-action="preview-example"][data-id="'+id+'"]').last().click();
  await dialog(page).locator('[data-action="load-experience"]').click();
  await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor({timeout:45000});
  await page.getByText(/업데이트 후 .*개의 문제를 확인했습니다/).waitFor({timeout:45000});
}
async function nav(page,id){
  if(await page.locator('.mobile-menu').isVisible())await page.locator('.mobile-menu').click();
  await navigate(page,id);
}
try {
  await check('A · 예시 체험, 수정 요청, 재검사, 보고서',async()=>{
    const {ctx,page}=await fresh();
    try {
      await page.screenshot({path:path.join(out,'01-home.png')});
      assert.equal(await page.locator('.experience-card').count(),3);
      await action(page,'examples-home').click();
      await dialog(page).getByRole('button',{name:'Memora'}).click();
      const left=page.frameLocator('[data-preview-frame="0"]'),right=page.frameLocator('[data-preview-frame="1"]');
      await left.locator('[data-action="start"]').click();await left.locator('[data-action="stop"]').click();
      await left.locator('[data-action="start"]').waitFor();
      await right.locator('[data-action="start"]').click();await right.locator('[data-action="stop"]').click();
      await right.locator('[data-action="stop"]').waitFor();
      await page.locator('[data-preview-frame]').evaluateAll(frames=>frames.forEach(f=>{try{f.contentWindow.scrollTo(0,0);}catch{}}));
      await page.screenshot({path:path.join(out,'02-preview.png')});
      await dialog(page).locator('[data-preview-version="1"]').selectOption('fixed');
      await right.locator('[data-action="start"]').click();await right.locator('[data-action="stop"]').click();await right.locator('[data-action="start"]').waitFor();
      await dialog(page).locator('[data-action="load-experience"]').click();
      await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor({timeout:45000});
      assert.match(await page.locator('[data-change="after"] option:checked').innerText(),/C-2/);
      await page.locator('[data-action="preview-example"][data-id="onbit"]').last().click();
      await dialog(page).locator('[data-action="load-example-default"]').click();
      await page.getByText(/업데이트 후 .*개의 문제를 확인했습니다/).waitFor({timeout:45000});
      await page.screenshot({path:path.join(out,'03-results.png')});
      await nav(page,'issues');await page.locator('[data-action="request-issue"][data-key="test:q-stop"]').click();
      const text=dialog(page).locator('[name="request-text"]');assert.match(await text.inputValue(),/그만하기/);
      await page.screenshot({path:path.join(out,'04-request.png')});
      await text.fill((await text.inputValue())+'\n검토한 요청');await dialog(page).locator('[data-action="copy-request"]').click();
      assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/검토한 요청/);
      for(const [a,ext] of [['save-request-txt','.txt'],['save-request-md','.md']]) {
        const [d]=await Promise.all([page.waitForEvent('download'),dialog(page).locator('[data-action="'+a+'"]').click()]);
        assert.ok(d.suggestedFilename().endsWith(ext));assert.match(await fs.readFile(await d.path(),'utf8'),/검토한 요청/);
      }
      const edited=await text.inputValue();await dialog(page).locator('[data-change="request-code"]').check();
      assert.equal(await text.inputValue(),edited,'코드 범위를 바꿔도 편집 내용을 보존합니다.');
      page.once('dialog',d=>d.accept());await dialog(page).locator('[data-action="regenerate-request"]').click();
      assert.match(await text.inputValue(),/코드 발췌/);
      await dialog(page).locator('[data-action="close-modal"]').click();
      await page.locator('[data-select-issue]').first().check();await action(page,'request-selected').click();
      assert.ok((await dialog(page).locator('[name="request-text"]').inputValue()).length>40);
      await dialog(page).locator('[data-action="close-modal"]').click();
      await nav(page,'recheck');await page.getByText('기존 문제 해결',{exact:true}).first().waitFor();
      await nav(page,'report');
      const [d]=await Promise.all([page.waitForEvent('download'),action(page,'save-report').click()]);
      assert.match(await fs.readFile(await d.path(),'utf8'),/Memora/);
    } finally {await ctx.close();}
  });
  await check('B · 예시 ZIP 다운로드 및 직접 등록',async()=>{
    const {ctx,page}=await fresh();
    try {
      await page.locator('[data-action="download-example"][data-id="onbit"]').click();
      const zipPaths=[];
      for(const v of ['before','fault']) {
        const [d]=await Promise.all([page.waitForEvent('download'),dialog(page).locator('a[href*="/'+v+'.zip?"]').click()]);
        const dest=path.join(scratch,v+'.zip');await d.saveAs(dest);zipPaths.push(dest);
      }
      await dialog(page).locator('[data-action="close-modal"]').click();await action(page,'new-project').click();
      await dialog(page).locator('[name="name"]').fill('직접 등록 시험');
      for(const [i,side] of ['before','after'].entries()){
        await dialog(page).locator('[data-pair-file="'+side+'"]').setInputFiles(zipPaths[i]);
        await dialog(page).locator('[data-pair-status="'+side+'"]').getByText(/개 파일/).waitFor();
      }
      await dialog(page).getByRole('button',{name:'변경된 부분 확인하기'}).click();
      await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor({timeout:45000});
      await nav(page,'code');await page.getByText(/test-fault|app\.js|index\.html/).first().waitFor();
    } finally {await ctx.close();}
  });
  await check('C · 다른 정적 웹 프로그램 및 동일 파일 비교',async()=>{
    const {ctx,page}=await fresh();
    try {
      const mk=(js)=>Buffer.from(zipSync({'index.html':strToU8('<!doctype html><button id="go">시작</button><script src="app.js"></script>'),'app.js':strToU8(js)}));
      await action(page,'new-project').click();await dialog(page).locator('[name="name"]').fill('다른 웹앱');
      for(const [side,js] of [['before','function go(){return 1;}'],['after','function go(){return 2;}']]) {
        await dialog(page).locator('[data-pair-file="'+side+'"]').setInputFiles({name:side+'.zip',mimeType:'application/zip',buffer:mk(js)});
        await dialog(page).locator('[data-pair-status="'+side+'"]').getByText(/개 파일/).waitFor();
      }
      await dialog(page).getByRole('button',{name:'변경된 부분 확인하기'}).click();await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor();
      await nav(page,'code');await page.getByText('app.js',{exact:true}).waitFor();assert.equal(await page.getByText('index.html',{exact:true}).count(),0);
      await nav(page,'overview');assert.match(await page.locator('.result-banner').innerText(),/아직 실행하지 않았습니다/);
    } finally {await ctx.close();}
  });
  await check('D · 잘못된 파일 및 결과 입력 거부',async()=>{
    const {ctx,page}=await fresh();
    try {
      await action(page,'new-project').click();await dialog(page).locator('[name="name"]').fill('입력 검사');
      for(const [name,buffer] of [['bad.zip',Buffer.from('not zip')],['empty.zip',Buffer.from(zipSync({}))]]) {
        await dialog(page).locator('[data-pair-file="before"]').setInputFiles({name,mimeType:'application/zip',buffer});
        await dialog(page).locator('[data-pair-status="before"]').getByText(/못|없|오류|읽/).waitFor();
        assert.ok(await dialog(page).getByRole('button',{name:'변경된 부분 확인하기'}).isDisabled());
      }
      await dialog(page).locator('[data-pair-file="before"]').setInputFiles({name:'photo.png',mimeType:'image/png',buffer:Buffer.from([1,2,3])});
      await dialog(page).locator('[data-pair-status="before"]').getByText(/못|없|오류|읽/).waitFor();
      await dialog(page).getByRole('button',{name:'닫기'}).click();await load(page);await nav(page,'tests');
      await action(page,'import-run').click();await dialog(page).locator('[name="file"]').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});
      await dialog(page).getByRole('button',{name:/불러오기|가져오기/}).last().click();
      await dialog(page).locator('[data-modal-message]').getByText(/./).waitFor();
    } finally {await ctx.close();}
  });
  await check('E · 수정한 파일 재등록 후 동일 조건 자동 검사',async()=>{
    const {ctx,page}=await fresh();
    try {
      await load(page,'calculator');
      await nav(page,'issues');await page.locator('[data-action="request-issue"][data-key="test:c-zero"]').click();
      assert.match(await dialog(page).locator('[name="request-text"]').inputValue(),/0/);
      await dialog(page).locator('[data-action="close-modal"]').click();await nav(page,'recheck');
      await page.getByText('기존 문제 해결',{exact:true}).first().waitFor();
      // Edit the downloaded faulty source, register it as a third version, then run it in the local bridge.
      const base=path.resolve('public/experience/calculator'), roots={};
      for(const v of ['before','fault']){
        const dir=path.join(scratch,'calculator-'+v);await fs.mkdir(dir,{recursive:true});roots[v]=dir;
        const entries=unzipSync(new Uint8Array(await fs.readFile(path.join(base,v+'.zip'))));
        for(const [n,data] of Object.entries(entries)) {
          const dest=path.join(dir,n);await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,data);
        }
      }
      roots.fixed=path.join(scratch,'calculator-fixed');await fs.cp(roots.fault,roots.fixed,{recursive:true});
      const js=await fs.readFile(path.join(roots.fixed,'app.js'),'utf8');assert.match(js,/return Infinity/);
      await fs.writeFile(path.join(roots.fixed,'app.js'),js.replace('return Infinity',"throw Error('0으로 나눌 수 없습니다.')"));
      await nav(page,'overview');
      const faultId=await page.locator('[data-change="after"]').inputValue();
      await action(page,'add-version').click();await dialog(page).locator('[name="label"]').fill('직접 수정한 버전');
      await dialog(page).locator('[name="method"]').selectOption('zip');
      await dialog(page).locator('[data-input="source"]').setInputFiles({name:'fixed.zip',mimeType:'application/zip',
        buffer:Buffer.from(zipSync(Object.fromEntries(await Promise.all(['app.js','index.html','style.css'].map(async n=>[n,new Uint8Array(await fs.readFile(path.join(roots.fixed,n)))])))))});
      await dialog(page).getByText(/개 파일 준비/).waitFor();
      await dialog(page).getByRole('button',{name:'버전 저장'}).click();await dialog(page).waitFor({state:'hidden'});
      const fixedId=await page.locator('[data-change="after"]').inputValue();
      await page.locator('[data-change="before"]').selectOption(faultId);
      bridge=await createBridge({beforeRoot:roots.fault,afterRoot:roots.fixed,beforeId:faultId,afterId:fixedId,
        origin,port:0,browserPath:process.env.PATCHSCOPE_BROWSER});
      await nav(page,'tests');await action(page,'connect-bridge').click();
      await dialog(page).locator('[name="port"]').fill(String(bridge.port));await dialog(page).locator('[name="token"]').fill(bridge.token);
      await dialog(page).getByRole('button',{name:'연결 확인'}).click();await dialog(page).waitFor({state:'hidden'});
      await action(page,'run-bridge').click();await page.getByText('두 버전의 테스트 결과를 저장했습니다.').waitFor({timeout:90000});
      await nav(page,'recheck');
      await page.locator('[data-change="recheck-fixed"]').selectOption(fixedId);
      await page.getByText('기존 문제 해결',{exact:true}).first().waitFor();
      await bridge.close();bridge=undefined;
    } finally {await ctx.close();}
  });
  await check('F · 모바일, 쉬운 용어, 저장 결과와 직접 실행 구분',async()=>{
    const {ctx,page}=await fresh({width:390,height:844});
    try {
      assert.equal(await page.locator('.experience-card').count(),3);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.screenshot({path:path.join(out,'05-mobile.png'),fullPage:true});
      await load(page,'tasks');await nav(page,'tests');
      await page.getByText(/로컬 실행기가 필요/).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await nav(page,'overview');await page.getByText(/별도로|저장/).first().count();
      assert.equal(redact('api_key=abc user@example.com 010-1234-5678').includes('abc'),false);
    } finally {await ctx.close();}
  });
  await check('G · 화면 동작 기록과 수동 확인 기록 분리',async()=>{
    const {ctx,page}=await fresh();
    try {
      await page.locator('[data-action="preview-example"][data-id="onbit"]').last().click();
      await dialog(page).locator('[data-action="start-record"][data-side="1"]').click();
      const right=page.frameLocator('[data-preview-frame="1"]');
      await right.locator('[data-action="start"]').click();await right.locator('[data-action="stop"]').click();
      await dialog(page).getByText(/버튼 누르기 2개/).waitFor();
      await dialog(page).locator('[data-action="start-record"][data-side="1"]').click();
      await dialog(page).locator('[name="guide-label-3"]').fill('시작하기');
      await dialog(page).getByRole('button',{name:'동작 저장'}).click();await dialog(page).waitFor({state:'hidden'});
      await page.locator('[data-action="preview-example"][data-id="onbit"]').click();
      await dialog(page).locator('[data-action="observe-example"]').click();
      await dialog(page).locator('[name="result"]').selectOption('fail');await dialog(page).locator('[name="note"]').fill('그만하기 뒤 게임 화면이 남음');
      await dialog(page).getByRole('button',{name:'직접 확인 저장'}).click();await dialog(page).waitFor({state:'hidden'});
      await page.getByRole('heading',{name:'직접 확인한 기록'}).waitFor();
      await page.getByText(/그만하기 뒤 게임 화면이 남음/).waitFor();
    } finally {await ctx.close();}
  });
  await check('H · 폴더·개별 파일·공개 저장소 입력과 접근성',async()=>{
    const {ctx,page}=await fresh();
    try {
      await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
      const audit=await page.evaluate(()=>globalThis.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
      await fs.writeFile(path.join(out,'axe-home.json'),JSON.stringify(audit.violations,null,2));
      assert.equal(audit.violations.filter(x=>['critical','serious'].includes(x.impact)).length,0,JSON.stringify(audit.violations.map(x=>[x.id,x.impact])));
      const folder=path.join(scratch,'folder');await fs.mkdir(folder);await fs.writeFile(path.join(folder,'index.html'),'<button>시작</button>');
      await action(page,'new-project').click();await dialog(page).locator('[name="name"]').fill('입력 방식');
      await dialog(page).locator('[name="method-before"]').selectOption('folder');
      await dialog(page).locator('[data-pair-file="before"]').setInputFiles(folder);
      await dialog(page).locator('[data-pair-status="before"]').getByText(/개 파일/).waitFor();
      await dialog(page).locator('[name="method-after"]').selectOption('files');
      await dialog(page).locator('[data-pair-file="after"]').setInputFiles({name:'index.html',mimeType:'text/html',buffer:Buffer.from('<button>수정</button>')});
      await dialog(page).locator('[data-pair-status="after"]').getByText(/개 파일/).waitFor();
      await dialog(page).locator('[name="method-after"]').selectOption('github');
      const content='<button>공개 파일</button>',data=Buffer.from(content);
      const sha=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
      await page.route('https://api.github.com/**',route=>{
        const u=new URL(route.request().url()),p=u.pathname;
        let body=p.endsWith('/commits')?[]:p.endsWith('/tags')?[]:p.includes('/commits/')?{sha:'abc123',commit:{tree:{sha:'tree123'}}}:
          p.includes('/git/trees/')?{truncated:false,tree:[{type:'blob',path:'index.html',size:data.length,sha}]}:{private:false,default_branch:'main'};
        return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
      });
      await page.route('https://raw.githubusercontent.com/**',route=>route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},body:content}));
      await dialog(page).locator('[name="repo-after"]').fill('https://github.com/example/site');
      await dialog(page).locator('[data-action="pair-github-load"]').click();
      await dialog(page).locator('[data-pair-status="after"]').getByText(/개 파일/).waitFor();
      await dialog(page).getByRole('button',{name:'변경된 부분 확인하기'}).click();
      await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor();
      await nav(page,'code');await page.getByText('index.html',{exact:true}).waitFor();
    } finally {await ctx.close();}
  });
} finally {
  await fs.writeFile(path.join(out,'ui-results.json'),JSON.stringify({at:new Date().toISOString(),origin,checks},null,2));
  if(bridge)await bridge.close();await browser.close();await server.close();await fs.rm(scratch,{recursive:true,force:true});
}
