import {chromium} from 'playwright';
import {preview} from 'vite';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {zipSync,strToU8} from 'fflate';
import path from 'node:path';
const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4193},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port+'/';
const out=path.resolve(process.env.PATCHSCOPE_EVIDENCE??'evidence/simplified-capture');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
const act=n=>p.locator('[data-action="'+n+'"]').first(),dialog=()=>p.locator('dialog[open]');
const shot=async(name,loc)=>{if(loc){for(let i=0;i<5;i++){try{await loc.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});return;}
  catch(e){if(i===4)throw e;await p.waitForTimeout(400);}}}else await p.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});};
try{
  await p.goto(url,{waitUntil:'networkidle'});await shot('home');
  await act('guided-experience').click();
  const frames=[0,1].map(i=>p.frameLocator('[data-preview-frame="'+i+'"]'));
  for(const f of frames)await f.locator('[data-action="start"]').waitFor();
  await shot('guide');
  for(const f of frames){await f.locator('[data-action="start"]').click();await f.locator('[data-action="stop"]').click();}
  await act('guide-next').click();await dialog().locator('button[type="submit"]').click();
  await p.getByRole('heading',{name:'문제 확인',exact:true}).waitFor({timeout:60000});
  await p.locator('.toast').waitFor({state:'hidden'});await shot('problem');
  await p.locator('.product-next [data-page="plan"]').click();await p.getByRole('heading',{name:'수정 요청',exact:true}).waitFor();
  await shot('plan');await p.getByRole('button',{name:'AI 수정 요청서 만들기'}).click();
  await dialog().locator('[name="request-text"]').waitFor();await shot('request',dialog());
  const area=dialog().locator('[name="request-text"]');
  await area.evaluate(el=>{el.scrollTop=190;});await shot('request-detail',area);
  const details=dialog().getByText('요청서 미리보기',{exact:true});if(await details.isVisible())await details.click();
  const pre=dialog().locator('[data-request-preview]');if(await pre.isVisible()){
    await pre.evaluate(el=>{const n=el.firstChild,i=n?.textContent?.indexOf('[확인된 변경 사항]')??-1;if(i<0)return;
      const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+1);el.scrollTop+=r.getBoundingClientRect().top-el.getBoundingClientRect().top-8;});
    await shot('request-evidence',pre);
  }
  await dialog().locator('[data-action="close-modal"]').first().click();await p.setViewportSize({width:1024,height:900});
  await act('go-home').click();await act('new-project').click();
  await dialog().locator('[name="name"]').fill('자전거 대여료');
  for(const [side,version] of [['before','A'],['after','B']]){
    const bytes=await readFile('tests/acceptance-projects/bike-rental/'+version+'/rental.py');
    await dialog().locator('[data-pair-file="'+side+'"]').setInputFiles({name:version+'.zip',mimeType:'application/zip',
      buffer:Buffer.from(zipSync({'rental.py':new Uint8Array(bytes)}))});
  }
  await dialog().getByRole('button',{name:'변경된 부분 확인하기'}).click();
  await p.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await p.locator('[data-action="content-tab"]').first().waitFor({timeout:60000});
  await p.locator('.progress-text').waitFor({state:'hidden',timeout:60000});await p.locator('.toast').waitFor({state:'hidden'});
  await shot('bike-features',p.locator('.product-panel').first());
  await p.locator('[data-action="content-tab"][data-id="code"]').click();await shot('bike-code',p.locator('.product-panel').first());
  await writeFile(path.join(out,'capture.json'),JSON.stringify({url,at:new Date().toISOString(),source:'Playwright, actual UI'},null,2));
}finally{await browser.close();if(server)await new Promise(r=>server.httpServer.close(r));}
