import {preview} from 'vite';
import {chromium} from 'playwright';
import axe from 'axe-core';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {navigate} from './helpers/navigate.mjs';
import {skipGuide} from './helpers/preview.mjs';
const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4190},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port+'/';
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const page=await browser.newPage({viewport:{width:1440,height:900}}),results=[];
const sizes=[[1920,1080],[1536,864],[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]];
const action=n=>page.locator('[data-action="'+n+'"]').first();
const overflow=async label=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' 가로 넘침');
async function accessibility(){
  await page.addScriptTag({content:axe.source});
  return await page.evaluate(async()=>{const r=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}});
    return r.violations.map(({id,impact,nodes})=>({id,impact,targets:nodes.map(n=>n.target)}));});
}
try{
  await page.goto(url,{waitUntil:'networkidle'});
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});await overflow('첫 화면 '+width);
    await action('guided-experience').click();await page.locator('.guided-modal[open]').waitFor();
    await overflow('체험 '+width);await page.locator('dialog [data-action="close-modal"]').first().click();
    const violations=width===1440||width===390?await accessibility():[];
    assert.equal(violations.filter(v=>['critical','serious'].includes(v.impact)).length,0,JSON.stringify(violations));
    results.push({width,height,screen:'home/guide',violations});
  }
  await page.setViewportSize({width:1440,height:900});await action('guided-experience').click();
  await skipGuide(page);
  await page.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await page.locator('[data-action="content-tab"]').first().waitFor({timeout:60000});
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});await navigate(page,'plan',{advanced:false});await overflow('수정 요청 '+width);
    await page.getByRole('button',{name:'AI 수정 요청서 만들기'}).scrollIntoViewIfNeeded();
    await action('manual-issue').count();
    await navigate(page,'issues',{advanced:false});await action('manual-issue').click();await overflow('문제 입력 '+width);
    await page.locator('dialog [data-action="close-modal"]').first().click();
    const violations=width===1440||width===390?await accessibility():[];
    assert.equal(violations.filter(v=>['critical','serious'].includes(v.impact)).length,0,JSON.stringify(violations));
    results.push({width,height,screen:'plan/issues',violations});console.log(width+'×'+height+' 통과');
  }
  await page.setViewportSize({width:1440,height:900});await navigate(page,'overview',{advanced:false});
  await navigate(page,'issues',{advanced:false});await page.goBack();await page.getByRole('heading',{name:'변경 내용',exact:true}).waitFor();
  await page.goForward();await page.getByRole('heading',{name:'문제 확인',exact:true}).waitFor();
}finally{
  if(process.env.PATCHSCOPE_EVIDENCE){const dir=path.resolve(process.env.PATCHSCOPE_EVIDENCE);await mkdir(dir,{recursive:true});
    await writeFile(path.join(dir,'viewports.json'),JSON.stringify({url,results},null,2));}
  await browser.close();if(server)await new Promise(r=>server.httpServer.close(r));
}
