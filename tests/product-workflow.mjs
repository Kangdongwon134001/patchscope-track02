import {openPreview} from './helpers/preview.mjs';
import {navigate,routeLink} from './helpers/navigate.mjs';
import {preview} from 'vite';
import {chromium} from 'playwright';
import {zipSync,strToU8} from 'fflate';
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

// Tests the same public UI used by a person. No fixture names are passed to the analyzer.
const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4188},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true,permissions:['clipboard-read','clipboard-write']});
const page=await ctx.newPage(), results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const dlg=()=>page.locator('dialog[open]');
const act=n=>page.locator('[data-action="'+n+'"]').first();
const nav=n=>routeLink(page,n);
const idle=async()=>{await page.locator('.progress-text').waitFor({state:'hidden',timeout:60000});};
const check=async(id,name,fn)=>{
  const start=Date.now();
  try{await fn();results.push({id,name,status:'pass',ms:Date.now()-start});console.log(id+' 통과 · '+name);}
  catch(e){results.push({id,name,status:'fail',error:e.message});throw e;}
};
const close=async()=>dlg().locator('[data-action="close-modal"]').first().click();
const fixture=path.resolve('tests/acceptance-projects/water-delivery');
async function zip(version){
  const dir=path.join(fixture,version), entries={};
  for(const name of await readdir(dir,{recursive:true})){
    const file=path.join(dir,String(name));
    try{entries['project/'+String(name).replaceAll('\\','/')]=strToU8(await readFile(file,'utf8'));}
    catch(e){if(e.code!=='EISDIR'&&e.code!=='EPERM')throw e;}
  }
  return Buffer.from(zipSync(entries));
}
const upload=async(side,version)=>dlg().locator('[data-pair-file="'+side+'"]').setInputFiles({
  name:version+'.zip',mimeType:'application/zip',buffer:await zip(version)
});
async function addVersion(version){
  await nav('recheck').click();await act('add-version').click();
  await dlg().locator('[name="label"]').fill(version);
  await dlg().locator('[name="method"]').selectOption('zip');
  await dlg().locator('[data-input="source"]').setInputFiles({name:version+'.zip',mimeType:'application/zip',buffer:await zip(version)});
  await dlg().getByRole('button',{name:'버전 저장'}).click();await dlg().waitFor({state:'hidden'});await idle();
}
async function newPair(name,method){
  await act('new-project').click();await dlg().locator('[name="name"]').fill(name);
  for(const [side,v] of [['before','A'],['after','B']]){
    if(method!=='zip')await dlg().locator('[name="method-'+side+'"]').selectOption(method);
    if(method==='zip')await upload(side,v);
    else await dlg().locator('[data-pair-file="'+side+'"]').setInputFiles(
      path.join(fixture,v,...(method==='files'?['app.js']:[])));
  }
  await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).click();
  await dlg().waitFor({state:'hidden'});await idle();
  await page.getByRole('heading',{name:'변경 내용',exact:true}).waitFor();
  await page.getByText('프로젝트 구조 상세 보기',{exact:true}).click();
  await page.getByRole('heading',{name:'프로젝트 구조 분석'}).waitFor();
}
async function selectProject(name){
  await act('projects').click();await dlg().locator('[data-action="select-project"]').filter({hasText:name}).click();
  await dlg().waitFor({state:'hidden'});
  await page.getByRole('heading',{name:'프로젝트',exact:true}).waitFor({timeout:60000});
  await navigate(page,'overview');await idle();
  await page.getByRole('heading',{name:'변경 내용',exact:true}).waitFor();
  await page.getByText('프로젝트 구조 상세 보기',{exact:true}).click();
  await page.getByRole('heading',{name:'프로젝트 구조 분석'}).waitFor();
}
async function evidenceShot(name){
  if(process.env.PATCHSCOPE_EVIDENCE)await page.screenshot({path:path.join(process.env.PATCHSCOPE_EVIDENCE,name+'.png'),animations:'disabled'});
}
try{
  await check('01','첫 화면과 시작 방법',async()=>{
    await page.goto(url,{waitUntil:'networkidle'});
    await page.getByRole('heading',{name:/프로그램을 수정한 뒤/}).waitFor();
    assert.equal(await act('new-project').isVisible(),true);
  });
  await check('02','Memora 예시 선택',async()=>{
    await openPreview(page);
    await dlg().waitFor();
  });
  await check('03','두 예시 화면 조작',async()=>{
    for(const side of ['0','1']){
      const frame=page.frameLocator('[data-preview-frame="'+side+'"]');
      await frame.locator('[data-action="start"]').click();await frame.locator('[data-action="stop"]').click();
    }
  });
  await check('04','기존 및 수정 후 오류 기록 확인',async()=>{
    await dlg().locator('[data-action="load-experience"]').click();await dlg().waitFor({state:'hidden'});await idle();
    await nav('issues').click();assert.match(await page.locator('.issue-product-row').first().innerText(),/그만하기/);
  });
  await check('05','문제 직접 입력',async()=>{
    await act('manual-issue').click();
    for(const [n,v] of Object.entries({feature:'물병 정렬',part:'그만하기 버튼',expected:'시작 화면으로 이동',actual:'게임 화면에 남음',steps:'시작 후 그만하기'}))
      await dlg().locator('[name="'+n+'"]').fill(v);
    await dlg().getByRole('button',{name:'관련 변경 코드 찾기'}).click();await dlg().waitFor({state:'hidden'});
    assert.match(await page.locator('.issue-product-row').last().innerText(),/게임 화면에 남음/);
  });
  await check('06','관련 변경 코드 확인',async()=>{
    await page.locator('[data-action="open-issue"][data-key="test:q-stop"]').click();
    await dlg().locator('[data-action="issue-code"]').click();assert.match(await dlg().innerText(),/stopImmediatePropagation/);await close();
  });
  await check('07','유지 조건 선택과 저장',async()=>{
    await nav('plan').click();const row=page.locator('[data-feature-row]:visible').first();
    const name=await row.getAttribute('data-feature-name');await row.locator('select').selectOption('keep');
    assert.match(await page.locator('[data-plan-summary]').innerText(),new RegExp(name));
    await page.getByRole('button',{name:'수정 조건 저장'}).click();
  });
  await check('08','수정 요청서 생성',async()=>{
    await nav('issues').click();await page.locator('[data-action="request-issue"][data-key="test:q-stop"]').click();
    assert.match(await dlg().locator('[name="request-text"]').inputValue(),/그만하기/);
    assert.match(await dlg().locator('[name="request-text"]').inputValue(),/\[유지할 기존 기능\]/);
  });
  await check('09','요청서 복사',async()=>{
    const value=await dlg().locator('[name="request-text"]').inputValue();
    await dlg().locator('[data-action="copy-request"]').click();
    const clipboard=await page.evaluate(()=>navigator.clipboard.readText());
    assert.equal(clipboard.replace(/\r\n/g,'\n'),value.replace(/\r\n/g,'\n'));
  });
  await check('10','요청서 TXT와 Markdown 저장',async()=>{
    const save=dlg().locator('[data-action="save-request-txt"]');
    if(!await save.isVisible())await save.locator('xpath=ancestor::details[1]').locator('summary').click();
    for(const [action,ext] of [['save-request-txt','.txt'],['save-request-md','.md']]){
      const [download]=await Promise.all([page.waitForEvent('download'),dlg().locator('[data-action="'+action+'"]').click()]);
      assert.ok(download.suggestedFilename().endsWith(ext));
    }
    await dlg().locator('[data-action="store-request"]').click();await close();
  });
  await check('14','새 프로젝트와 외부 ZIP 등록',async()=>{await act('go-home').click();await newPair('생수 배송 검증','zip');});
  await check('15','ZIP의 언어와 기능 분석',async()=>{
    assert.match(await page.locator('.project-profile').innerText(),/JavaScript/);
    await nav('plan').click();assert.ok(await page.locator('[data-feature-row]').count()>=3);
    await page.locator('[data-feature-row]:visible').first().locator('select').selectOption('keep');
    await page.getByRole('button',{name:'수정 조건 저장'}).click();
  });
  await check('11','잘못 수정한 C1 등록',async()=>{await addVersion('C1');});
  await check('12','C1에서 사라진 추가 기능 경고',async()=>{
    await page.getByText('개발자용 상세 분석',{exact:true}).click();
    await page.getByRole('heading',{name:'수정본에서 사라진 코드 근거'}).waitFor({timeout:60000});
    assert.match(await page.locator('main').innerText(),/유지 기능 점검 필요/);
    assert.match(await page.locator('main').innerText(),/deliveryFee|배송 요금|요금 배송/);
    await page.getByRole('heading',{name:'수정본에서 사라진 코드 근거'}).scrollIntoViewIfNeeded();await evidenceShot('23-c1-missing-feature');
  });
  await check('13','정상 C2는 누락 경고 없음',async()=>{
    await addVersion('C2');await page.locator('[name="fixed"]').selectOption({label:'C2'});
    await page.getByText('개발자용 상세 분석',{exact:true}).waitFor({timeout:60000});
    assert.equal(await page.getByRole('heading',{name:'수정본에서 사라진 코드 근거'}).count(),0);
    await evidenceShot('24-c2-review');
  });
  await check('16','폴더 등록',async()=>{await act('go-home').first().click();await newPair('폴더 등록 시험','folder');});
  await check('17','개별 파일 등록',async()=>{await act('go-home').first().click();await newPair('개별 파일 시험','files');});
  await check('18','프로젝트 전환',async()=>{await selectProject('생수 배송 검증');});
  await check('19','새로고침 후 프로젝트 복원',async()=>{
    await page.reload({waitUntil:'networkidle'});await idle();assert.match(await page.locator('.context-project').innerText(),/생수 배송 검증/);
  });
  await check('20','프로젝트 이름 변경',async()=>{
    await act('projects').click();const row=dlg().locator('[data-action="rename-project"]').first();
    const id=await row.getAttribute('data-id');await row.click();await dlg().locator('[name="name"]').fill('이름 변경 시험');
    await dlg().getByRole('button',{name:'저장',exact:true}).click();
    await dlg().getByText('이름 변경 시험',{exact:true}).waitFor();await close();await selectProject('이름 변경 시험');
  });
  await check('21','기능 추가·수정·제외·복원',async()=>{
    await nav('plan').click();await act('add-feature').click();await dlg().locator('[name="name"]').fill('배송 메모');
    await dlg().getByRole('button',{name:'저장'}).click();await dlg().waitFor({state:'hidden'});
    await page.locator('[data-feature-search]').fill('배송 메모');
    const row=page.locator('[data-feature-row]').filter({hasText:'배송 메모'});
    await row.locator('[data-action="edit-feature"]').click();await dlg().locator('[name="name"]').fill('배송 특이사항');
    await dlg().getByRole('button',{name:'저장'}).click();await dlg().waitFor({state:'hidden'});
    await page.locator('[data-feature-search]').fill('배송 특이사항');
    await page.locator('[data-feature-row]').filter({hasText:'배송 특이사항'}).locator('[data-action="exclude-feature"]').click();
    await page.getByText(/제외한 후보 1개/).click();await act('restore-feature').click();
    await page.locator('[data-feature-name="배송 특이사항"]').waitFor({state:'attached'});
  });
  await check('22','AI 설정과 전송 동의 안내',async()=>{
    await nav('ai').click();await page.getByRole('heading',{name:'AI 연결 설정'}).waitFor();
    assert.equal(await page.locator('[data-ai-action="send"]').count(),0);
  });
  await check('25','검사 보고서 내보내기',async()=>{
    await nav('report').click();const [d]=await Promise.all([page.waitForEvent('download'),act('save-report').click()]);
    assert.match(await readFile(await d.path(),'utf8'),/이름 변경 시험/);
  });
  await check('26','손상 ZIP 거부',async()=>{
    await act('go-home').click();await act('new-project').click();await dlg().locator('[name="name"]').fill('손상 파일 시험');
    await dlg().locator('[data-pair-file="before"]').setInputFiles({name:'bad.zip',mimeType:'application/zip',buffer:Buffer.from('broken')});
    await dlg().getByText(/불러오지 못했습니다/).waitFor();
    assert.equal(await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).isDisabled(),true);await close();
  });
  await check('27','한글 파일명 등록',async()=>{
    await act('new-project').click();await dlg().locator('[name="name"]').fill('한글 파일 시험');
    for(const side of ['before','after']){
      await dlg().locator('[name="method-'+side+'"]').selectOption('files');
      await dlg().locator('[data-pair-file="'+side+'"]').setInputFiles({name:'배송.js',mimeType:'text/javascript',
        buffer:Buffer.from('function cancelDelivery(x){return x '+(side==='before'?'-':'+')+' 1;}')});
    }
    await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).click();await dlg().waitFor({state:'hidden'});await idle();
    await nav('code').click();assert.match(await page.locator('main').innerText(),/배송.js/);
  });
  await check('28','처음 등록한 별도 TypeScript 프로젝트',async()=>{
    await act('go-home').click();await act('new-project').click();await dlg().locator('[name="name"]').fill('대기열 시험');
    for(const side of ['before','after']){
      await dlg().locator('[name="method-'+side+'"]').selectOption('paste');
      await dlg().locator('[name="paste-path-'+side+'"]').fill('src/waiting.ts');
      await dlg().locator('[name="paste-text-'+side+'"]').fill('export function countWaiting(x:number){return x '+(side==='before'?'+':'-')+' 1;}');
      await dlg().locator('[data-action="pair-paste-load"][data-side="'+side+'"]').click();
    }
    await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).click();await dlg().waitFor({state:'hidden'});await idle();
    await nav('plan').click();assert.match(await page.locator('[data-form="repair-plan"]').innerText(),/count|대기|수량/);
  });
  await check('29','다크 모드와 저장',async()=>{
    await act('theme').click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
    await page.reload({waitUntil:'networkidle'});await idle();
    await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
    await act('theme').click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
  });
  await check('30','모바일 메뉴와 수정 조건',async()=>{
    await page.setViewportSize({width:390,height:844});
    await page.locator('.mobile-menu').click();await nav('plan').click();
    assert.equal(await page.locator('[data-form="repair-plan"]').isVisible(),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.setViewportSize({width:1440,height:900});
  });
  await check('31','프로젝트 데이터 분리',async()=>{
    await selectProject('이름 변경 시험');assert.doesNotMatch(await page.locator('main').innerText(),/대기열 시험/);
    await nav('plan').click();await page.locator('[data-feature-name="배송 특이사항"]').waitFor({state:'attached',timeout:60000});
    assert.doesNotMatch(await page.locator('[data-form="repair-plan"]').textContent(),/대기열 시험/);
  });
  assert.deepEqual(errors,[]);
}finally{
  if(process.env.PATCHSCOPE_EVIDENCE){await mkdir(process.env.PATCHSCOPE_EVIDENCE,{recursive:true});
    await writeFile(path.join(process.env.PATCHSCOPE_EVIDENCE,'product-workflow.json'),JSON.stringify({url,at:new Date().toISOString(),results,errors},null,2));}
  await ctx.close();await browser.close();if(server)await new Promise(r=>server.httpServer.close(r));
}
