import {chromium} from 'playwright';
import {zipSync,strToU8} from 'fflate';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {preview} from 'vite';
import {navigate} from '../tests/helpers/navigate.mjs';

const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4194},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port;
const out=path.resolve(process.env.PATCHSCOPE_CAPTURE??'evidence/final-capture');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const checks=[],ctx=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1});
const page=await ctx.newPage(),dlg=()=>page.locator('dialog[open]'),act=n=>page.locator('[data-action="'+n+'"]').first();
const shot=async(name,loc)=>{await page.waitForFunction(()=>!document.querySelector('#toast')?.textContent?.trim(),null,{timeout:10000});
  if(loc)await loc.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});else await page.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});};
const idle=()=>page.locator('.progress-text').waitFor({state:'hidden',timeout:60000});
const close=()=>dlg().locator('[data-action="close-modal"]').first().click();
try{
  await page.goto(url,{waitUntil:'networkidle'});await shot('home');
  await page.locator('[data-action="preview-example"][data-id="onbit"]').last().click();await dlg().waitFor();
  const frame=i=>page.frameLocator('[data-preview-frame="'+i+'"]');
  for(const i of [0,1]){
    const f=frame(i);await f.locator('[data-action="mode"][data-mode="water"]').click();await f.locator('[data-action="start"]').click();
    await f.locator('[data-action="stop"]').click();assert.equal(await f.locator('[data-action="start"]').isVisible(),i===0);
  }
  checks.push({test:'Memora A/B 그만하기',A:true,B:false});
  for(const [version,undo] of [['partial',false],['fixed',true]]){
    await page.locator('[data-preview-version="1"]').selectOption(version);
    const f=frame(1);await f.locator('[data-action="mode"][data-mode="water"]').click();await f.locator('[data-action="start"]').click();
    await f.locator('[data-action="bottle"][data-index="0"]').click();await f.locator('[data-action="bottle"][data-index="2"]').click();
    assert.match(await f.locator('[data-action="move-count"]').innerText(),/1회/);
    assert.equal(await f.locator('[data-action="undo"]').isVisible(),undo);
    if(undo){await f.locator('[data-action="undo"]').click();assert.match(await f.locator('[data-action="move-count"]').innerText(),/0회/);}
    await f.locator('[data-action="stop"]').click();assert.equal(await f.locator('[data-action="start"]').isVisible(),true);
    checks.push({test:'Memora '+version,stop:true,count:true,undo});
  }
  await dlg().locator('[data-action="load-experience"]').click();await dlg().waitFor({state:'hidden'});await idle();
  await navigate(page,'plan');await page.locator('[data-feature-row]').first().waitFor();await shot('memora-conditions');
  await navigate(page,'issues');await page.locator('[data-action="request-issue"][data-key="test:q-stop"]').click();
  await dlg().locator('[data-change="request-code"]').check();
  await dlg().locator('[data-action="regenerate-request"]').click();
  const memoraRequest=await dlg().locator('[name="request-text"]').inputValue();
  await writeFile(path.join(out,'memora-request.txt'),memoraRequest);await shot('memora-request',dlg());
  await dlg().locator('[name="request-text"]').evaluate(el=>{el.scrollTop=240;});await shot('memora-request-detail',dlg());
  await close();await navigate(page,'recheck');
  const fixed=page.locator('[name="fixed"]');
  const labels=await fixed.locator('option').allTextContents();
  await fixed.selectOption({label:'C-1 · 일부 기능이 누락된 수정본'});await idle();
  await page.getByText('수정 후 새 문제',{exact:true}).first().waitFor({timeout:60000});await shot('memora-c1');
  await fixed.selectOption({label:'C-2 · 정상적으로 수정한 시험본'});await idle();
  await page.getByText('추가 기능 유지',{exact:true}).first().waitFor({timeout:60000});await shot('memora-c2');
  checks.push({test:'Memora 저장된 C-1/C-2 결과',labels,partial:'새 문제',fixed:'추가 기능 유지'});
  await act('go-home').click();await act('new-project').click();await dlg().locator('[name="name"]').fill('자전거 대여료 시험');
  for(const [side,v] of [['before','A'],['after','B']]){
    const text=await readFile('tests/acceptance-projects/bike-rental/'+v+'/rental.py','utf8');
    const zip=Buffer.from(zipSync({'rental.py':strToU8(text)}));
    await dlg().locator('[data-pair-file="'+side+'"]').setInputFiles({name:'rental-'+v+'.zip',mimeType:'application/zip',buffer:zip});
  }
  await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).click();await dlg().waitFor({state:'hidden'});await idle();
  await page.getByRole('heading',{name:'프로젝트 구조 분석'}).waitFor({timeout:60000});
  await navigate(page,'plan');await page.locator('[data-feature-row]').first().waitFor();
  for(const name of ['자전거 대여료 계산','영수증 출력','회원 할인 적용']){
    const row=page.locator('[data-feature-row]').filter({has:page.locator('strong',{hasText:name})});
    assert.equal(await row.count(),1,name);
    await row.evaluate(e=>{for(let p=e.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;});
    await shot('bike-'+['자전거 대여료 계산','영수증 출력','회원 할인 적용'].indexOf(name),row.locator('.feature-row-main'));
    if(name!=='자전거 대여료 계산')await row.locator('select').selectOption('keep');
  }
  await shot('bike-context',page.locator('.project-context'));
  await page.getByRole('button',{name:'수정 조건 저장'}).click();await act('manual-issue').click();
  await dlg().locator('[name="feature"]').fill('자전거 대여료 계산');
  await dlg().locator('[name="part"]').fill('대여료 계산');
  await dlg().locator('[name="expected"]').fill('2시간 대여 시 2,400원이 계산됩니다.');
  await dlg().locator('[name="actual"]').fill('2시간 대여 시 1,202원이 계산됩니다.');
  await dlg().locator('[name="steps"]').fill('대여 시간을 2시간으로 입력합니다.\n영수증을 출력합니다.\n계산된 대여료를 확인합니다.');
  await dlg().getByRole('button',{name:'관련 변경 코드 찾기'}).click();await dlg().waitFor({state:'hidden'});
  const manual=page.locator('[data-action="open-issue"][data-key^="manual:"]').first();await manual.click();
  await dlg().getByText(/같은 두 값에 적용하는 연산이/).first().waitFor();await shot('bike-evidence',dlg());
  await dlg().locator('[data-action="request-issue"]').click();
  const req=dlg().locator('[name="request-text"]');
  await dlg().locator('[data-change="request-code"]').check();await dlg().locator('[data-action="regenerate-request"]').click();
  const prompt=await req.inputValue();assert.match(prompt,/rental.py:2/);assert.match(prompt,/return hours \+ 1200/);assert.match(prompt,/회원 할인 적용/);
  await writeFile(path.join(out,'bike-request.txt'),prompt);await shot('bike-request',dlg());
  checks.push({test:'새 Python 프로젝트',file:'rental.py:2',features:['자전거 대여료 계산','영수증 출력','회원 할인 적용'],request:true});
  await writeFile(path.join(out,'checks.json'),JSON.stringify({url,at:new Date().toISOString(),checks},null,2));console.log(checks);
}finally{await ctx.close();await browser.close();if(server)await server.close();}
