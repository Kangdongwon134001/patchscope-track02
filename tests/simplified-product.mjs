import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {preview} from 'vite';
const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4193},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port+'/';
const out=path.resolve(process.env.PATCHSCOPE_EVIDENCE??'evidence/simplified');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const results=[],errors=[];
const test=async(name,fn)=>{try{await fn();results.push({name,pass:true});console.log('PASS',name);}catch(e){results.push({name,pass:false,error:String(e)});console.error('FAIL',name,e.message);throw e;}};
const act=(p,a)=>p.locator('[data-action="'+a+'"]').first();
try{
 const context=await browser.newContext({viewport:{width:1440,height:900}}),p=await context.newPage();
 p.on('pageerror',e=>errors.push(String(e)));
 await test('첫 화면과 대표 체험 한 번에 시작',async()=>{
  await p.goto(url,{waitUntil:'networkidle'});await p.getByRole('heading',{name:/프로그램을 수정한 뒤/}).waitFor();
  assert.equal(await p.locator('.experience-card').count(),0);
  assert.equal(await p.locator('.hero-actions .btn').count(),2);
  await p.screenshot({path:path.join(out,'01-home.png'),fullPage:true});
  await act(p,'guided-experience').click();await p.locator('.guided-modal[open]').waitFor();
  assert.equal(await p.locator('.guide-pane iframe').count(),2);
  await Promise.all([0,1].map(i=>p.frameLocator('[data-preview-frame="'+i+'"]').locator('[data-action="start"]').waitFor()));
  await p.screenshot({path:path.join(out,'02-guide.png'),fullPage:true});
 });
 await test('두 버전 실제 조작과 진행 안내',async()=>{
  const frames=[0,1].map(i=>p.frameLocator('[data-preview-frame="'+i+'"]'));
  for(const f of frames)await f.locator('[data-action="start"]').click({timeout:30000});
  for(const f of frames)await f.locator('[data-action="stop"]').click();
  await p.waitForFunction(()=>!document.querySelector('[data-action="guide-next"]').disabled);
  assert.equal(await frames[0].locator('[data-action="start"]').count(),1);
  assert.equal(await frames[1].locator('[data-action="stop"]').count(),1);
  await act(p,'guide-next').click();await p.locator('dialog[open] [data-form="manual-issue"]').waitFor({timeout:60000});
  assert.equal(await p.locator('dialog [name="feature"]').inputValue(),'물병 정렬');
  await p.locator('dialog button[type="submit"]').click();
  await p.getByRole('heading',{name:'문제 확인',exact:true}).waitFor();
  await p.screenshot({path:path.join(out,'03-problem.png'),fullPage:true});
 });
 await test('수정 요청 생성과 결과 확인',async()=>{
  await p.locator('.product-next [data-page="plan"]').click();
  await p.getByRole('heading',{name:'수정 요청',exact:true}).waitFor();
  await p.screenshot({path:path.join(out,'04-plan.png'),fullPage:true});
  await p.getByRole('button',{name:'AI 수정 요청서 만들기'}).click();
  const d=p.locator('dialog[open]');await d.locator('[name="request-text"]').waitFor();
  const value=await d.locator('[name="request-text"]').inputValue();assert.match(value,/물병 정렬|그만하기/);
  assert.match(value,/유지할|추가한/);
  await p.screenshot({path:path.join(out,'05-request.png'),fullPage:true});
  await d.locator('[data-action="close-modal"]').first().click();
  await p.locator('[data-primary-page="recheck"]').click();
  await p.getByRole('heading',{name:'결과 확인',exact:true}).waitFor();
  await p.locator('[data-action="recheck-preset"][data-id="partial"]').click();
  await p.locator('.recheck-summary').getByText(/사라졌|문제|추가 확인/).first().waitFor();
  await p.waitForFunction(()=>!document.querySelector('.analysis-progress'),{timeout:60000});
  await p.screenshot({path:path.join(out,'06-result-c1.png'),fullPage:true});
  await p.locator('[data-action="recheck-preset"][data-id="fixed"]').click();
  await p.waitForFunction(()=>!document.querySelector('.analysis-progress'),{timeout:60000});
  await p.screenshot({path:path.join(out,'07-result-c2.png'),fullPage:true});
 });
 await test('직접 등록한 Python 비교와 별도 요청',async()=>{
  await act(p,'go-home').first().click();await act(p,'new-project').click();
  const d=p.locator('dialog[open]');await d.locator('[name="name"]').fill('전시관 정원');
  for(const [side,op] of [['before','-'],['after','+']]){
   await d.locator('[data-pair-method="'+side+'"]').selectOption('files');
   await d.locator('[data-pair-file="'+side+'"]').setInputFiles({name:'gallery.py',mimeType:'text/plain',buffer:Buffer.from('def remaining_capacity(limit, visitors):\n    return limit '+op+' visitors\n')});
  }
  await d.getByRole('button',{name:'변경된 부분 확인하기'}).click();
  await p.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await p.locator('[data-action="content-tab"][data-id="files"]').click();
  await p.getByText('gallery.py',{exact:true}).first().waitFor();
  await p.locator('[data-action="content-tab"][data-id="code"]').click();await act(p,'simple-file').click();
  await p.locator('dialog[open]').waitFor();await p.locator('dialog [data-action="close-modal"]').first().click();
  await p.locator('[data-primary-page="issues"]').click();await act(p,'manual-issue').click();
  const m=p.locator('dialog[open]');await m.locator('[name="feature"]').fill('남은 자리 계산');
  await m.locator('[name="part"]').fill('정원 계산');await m.locator('[name="expected"]').fill('13명');
  await m.locator('[name="actual"]').fill('27명');await m.locator('button[type="submit"]').click();
  await p.getByRole('heading',{name:'문제 확인',exact:true}).waitFor();
  assert.equal(await p.locator('.product-main').getByText('Memora',{exact:false}).count(),0);
 });
 await test('화면 크기와 다크 모드',async()=>{
  for(const [w,h] of [[1920,1080],[1536,864],[1440,900],[1366,768],[1280,720],[768,1024],[390,844],[360,800]]){
   await p.setViewportSize({width:w,height:h});await act(p,'go-home').first().click();
   await p.getByRole('heading',{name:/프로그램을 수정한 뒤/}).waitFor();
   if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)){
    console.log('OVERFLOW',w,await p.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,cls:e.className?.baseVal??e.className,right:Math.round(e.getBoundingClientRect().right),width:Math.round(e.getBoundingClientRect().width)})).filter(x=>x.right>innerWidth+1).slice(0,20)));
    await p.screenshot({path:path.join(out,'overflow-'+w+'.png'),fullPage:true});
   }
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'home overflow '+w);
   if(w===390||w===1366)await p.screenshot({path:path.join(out,'home-'+w+'.png'),fullPage:true});
   await p.locator('[data-action="theme"]').click();
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'dark overflow '+w);
   await p.locator('[data-action="theme"]').click();
  }
 });
 assert.deepEqual(errors,[]);
}finally{await writeFile(path.join(out,'results.json'),JSON.stringify({url,results,errors},null,2));await browser.close();if(server)await new Promise(r=>server.httpServer.close(r));}
