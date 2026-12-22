import {chromium} from 'playwright';
import {preview} from 'vite';
import {zipSync,strToU8} from 'fflate';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {navigate} from '../tests/helpers/navigate.mjs';
const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4193},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port;
const out=path.resolve(process.env.PATCHSCOPE_EVIDENCE??'evidence/report-capture');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const p=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
const act=n=>p.locator('[data-action="'+n+'"]').first(),dlg=()=>p.locator('dialog[open]'),idle=()=>p.locator('.progress-text').waitFor({state:'hidden',timeout:60000});
try{
  await p.goto(url,{waitUntil:'networkidle'});await act('new-project').click();
  await dlg().locator('[name="name"]').fill('자전거 대여료 시험');
  for(const [side,v] of [['before','A'],['after','B']]){
    const text=await readFile('tests/acceptance-projects/bike-rental/'+v+'/rental.py','utf8');
    await dlg().locator('[data-pair-file="'+side+'"]').setInputFiles({name:v+'.zip',mimeType:'application/zip',
      buffer:Buffer.from(zipSync({'rental.py':strToU8(text)}))});
  }
  await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).click();await idle();await navigate(p,'plan');
  for(const [name,file] of [['자전거 대여료 계산','changed'],['영수증 출력','affected'],['회원 할인 적용','added']]){
    const row=p.locator('[data-feature-row][data-feature-name="'+name+'"]');
    await row.evaluate(el=>{for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;});
    if(file==='added')await row.locator('select').selectOption('keep');
    await row.screenshot({path:path.join(out,'bike-'+file+'.png'),animations:'disabled'});
  }
  await act('go-home').click();await p.locator('[data-action="preview-example"][data-id="onbit"]').last().click();
  await dlg().locator('[data-action="load-example-default"]').click();await idle();await navigate(p,'issues');
  await p.locator('[data-action="request-issue"][data-key="test:q-stop"]').first().click();
  if(await dlg().getByText('유지할 기능을 확인하시겠어요?').isVisible())await dlg().locator('[data-action="confirm-no-keep"]').click();
  await dlg().locator('[data-change="request-code"]').check();await dlg().locator('[data-action="regenerate-request"]').click();
  await dlg().getByText('요청서 미리보기',{exact:true}).click();
  const pre=dlg().locator('[data-request-preview]');
  for(const [needle,file] of [['[확인된 변경 사항]','request-code'],['[새롭게 추가한 기능]','request-keep']]){
    await pre.evaluate((el,needle)=>{
      const node=el.firstChild,index=node.textContent.indexOf(needle);if(index<0)throw Error('요청서 부분 없음');
      const range=document.createRange();range.setStart(node,index);range.setEnd(node,index+needle.length);
      el.scrollTop+=range.getBoundingClientRect().top-el.getBoundingClientRect().top-10;
    },needle);
    await pre.screenshot({path:path.join(out,file+'.png'),animations:'disabled'});
  }
  await writeFile(path.join(out,'capture.json'),JSON.stringify({url,at:new Date().toISOString(),source:'실제 브라우저 화면 일부'},null,2));
}finally{await browser.close();if(server)await new Promise(r=>server.httpServer.close(r));}
