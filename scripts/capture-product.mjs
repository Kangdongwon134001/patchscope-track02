import {navigate,routeLink} from '../tests/helpers/navigate.mjs';
import {preview} from 'vite';
import {chromium} from 'playwright';
import {zipSync,strToU8} from 'fflate';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4189},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port;
const out=path.resolve(process.env.PATCHSCOPE_EVIDENCE??'evidence/product');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
const errors=[],shots=[];
page.on('pageerror',e=>errors.push(e.message));
const act=n=>page.locator('[data-action="'+n+'"]').first();
const nav=n=>routeLink(page,n);
const dlg=()=>page.locator('dialog[open]');
const shot=async name=>{await page.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});shots.push(name);};
try{
  await page.goto(url,{waitUntil:'networkidle'});await shot('01-home');
  await act('new-project').click();await shot('02-register');
  await dlg().locator('[data-pair-file="before"]').setInputFiles({name:'invalid.zip',mimeType:'application/zip',buffer:Buffer.from('broken')});
  await dlg().getByText(/불러오지 못했습니다/).waitFor();await shot('03-invalid-file');
  await dlg().locator('[data-action="close-modal"]').first().click();
  await act('examples-home').click();await shot('04-examples');
  await dlg().locator('[data-action="preview-example"][data-id="onbit"]').click();
  for(const side of ['0','1']){
    const frame=page.frameLocator('[data-preview-frame="'+side+'"]');
    await frame.locator('[data-action="start"]').click();await frame.locator('[data-action="stop"]').click();
  }
  await shot('05-memora-comparison');
  await dlg().locator('[data-action="load-experience"]').click();await dlg().waitFor({state:'hidden'});
  await page.locator('.progress-text').waitFor({state:'hidden',timeout:60000});
  await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor();await shot('06-overview');
  for(const [n,label] of [['code','07-changes'],['tests','08-tests'],['issues','09-issues']]){
    await nav(n).click();await shot(label);
  }
  await page.locator('[data-action="open-issue"][data-key="test:q-stop"]').click();await shot('10-issue-detail');
  await dlg().locator('[data-action="issue-code"]').click();await shot('11-related-code');
  await dlg().locator('[data-action="close-modal"]').first().click();
  await nav('plan').click();await shot('12-repair-conditions');
  await page.locator('[data-feature-row]:visible select').first().selectOption('keep');await shot('13-conditions-summary');
  await page.getByRole('button',{name:'수정 조건 저장'}).click();
  await nav('issues').click();await page.locator('[data-action="request-issue"][data-key="test:q-stop"]').click();
  await shot('14-request');
  await dlg().locator('[data-action="close-modal"]').first().click();
  for(const [n,label] of [['ai','15-ai-question'],['recheck','16-recheck'],['report','17-report'],['settings','18-settings']]){
    await nav(n).click();
    if(n==='recheck')await page.getByRole('heading',{name:'A·B·C 코드 근거 비교'}).waitFor({timeout:60000});
    await shot(label);
  }
  await act('help').click();await shot('19-help');await dlg().locator('[data-action="close-modal"]').first().click();
  await act('theme').click();await shot('20-dark');
  await page.setViewportSize({width:390,height:844});await shot('21-mobile');
  await page.locator('.mobile-menu').click();await shot('22-mobile-menu');
  const blank=await browser.newPage({viewport:{width:1440,height:900}});
  try{
    // Hold the worker download so the real loading and cancellation states can be inspected reliably.
    await blank.route('**/assets/worker-*.js',async route=>{
      await new Promise(resolve=>setTimeout(resolve,5000));
      try{await route.continue();}catch{/* The worker can be cancelled before the download completes. */}
    });
    const ba=n=>blank.locator('[data-action="'+n+'"]').first(),bd=()=>blank.locator('dialog[open]');
    await blank.goto(url,{waitUntil:'networkidle'});await ba('toggle-mode').click();
    await ba('new-project').click();await bd().locator('[name="name"]').fill('빈 프로젝트 화면 확인');
    await bd().getByRole('button',{name:'프로젝트 생성'}).click();
    await bd().locator('[data-action="close-modal"]').first().click();
    await blank.screenshot({path:path.join(out,'25-empty-project.png'),animations:'disabled'});shots.push('25-empty-project');
    await ba('toggle-mode').click();await ba('go-home').click();await ba('new-project').click();
    await bd().locator('[name="name"]').fill('분석 진행 확인');
    for(const [side,n] of [['before',1],['after',2]]){
      const files={};for(let i=0;i<600;i++)files['src/module'+i+'.js']=strToU8('export function calculateItem'+i+'(x){return x + '+n+';}');
      await bd().locator('[data-pair-file="'+side+'"]').setInputFiles({name:side+'.zip',mimeType:'application/zip',buffer:Buffer.from(zipSync(files))});
    }
    await bd().getByRole('button',{name:'변경된 부분 확인하기'}).click();
    await blank.locator('.progress-text').waitFor({timeout:30000});
    await blank.screenshot({path:path.join(out,'26-analysis-progress.png'),animations:'disabled'});shots.push('26-analysis-progress');
    if(await blank.locator('[data-action="cancel-analysis"]').isVisible()){
      await ba('cancel-analysis').click();await blank.getByText(/분석을 취소했습니다/).waitFor();
      await blank.locator('.progress-text').waitFor({state:'hidden'});
    }
  }finally{await blank.close();}
  if(errors.length)throw Error(errors.join('\n'));
}finally{
  await writeFile(path.join(out,'capture.json'),JSON.stringify({url,at:new Date().toISOString(),shots,errors},null,2));
  await browser.close();if(server)await new Promise(r=>server.httpServer.close(r));
}
