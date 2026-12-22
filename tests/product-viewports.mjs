import {navigate,routeLink} from './helpers/navigate.mjs';
import {preview} from 'vite';
import {chromium} from 'playwright';
import axe from 'axe-core';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4190},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const page=await browser.newPage(),results=[];
const sizes=[[1920,1080],[1536,864],[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,800]];
const noOverflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'페이지 가로 넘침');
const nav=async name=>{
  const menu=page.locator('.mobile-menu');
  if(await menu.isVisible())await menu.click();
  await navigate(page,name);
};
async function accessibility(){
  await page.addScriptTag({content:axe.source});
  return await page.evaluate(async()=>{const r=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}});
    return r.violations.map(({id,impact,nodes})=>({id,impact,targets:nodes.map(n=>n.target)}));});
}
try{
  await page.setViewportSize({width:1440,height:900});await page.goto(url,{waitUntil:'networkidle'});
  await page.locator('[data-action="preview-example"][data-id="onbit"]').last().click();
  await page.locator('dialog[open] [data-action="load-experience"]').click();
  await page.locator('.progress-text').waitFor({state:'hidden',timeout:60000});
  await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor();
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});await nav('plan');
    await page.getByRole('heading',{name:/어떤 부분을 고치고 무엇을 유지/}).waitFor();
    await noOverflow();
    const save=page.getByRole('button',{name:'수정 조건 저장'});await save.scrollIntoViewIfNeeded();assert.equal(await save.isVisible(),true);
    await page.locator('[data-action="manual-issue"]').first().click();
    assert.equal(await page.locator('dialog[open]').isVisible(),true);await noOverflow();
    await page.locator('dialog[open] [data-action="close-modal"]').first().click();
    const violations=(width===1440||width===390)?await accessibility():[];
    results.push({width,height,overflow:false,violations});
    console.log(width+'×'+height+' 통과'+(violations.length?' · 접근성 항목 '+violations.length+'개':''));
    assert.equal(violations.filter(v=>v.impact==='critical'||v.impact==='serious').length,0,JSON.stringify(violations));
  }
  // Navigation history must restore the visible page after back and forward.
  await page.setViewportSize({width:1440,height:900});await nav('code');await nav('issues');
  await page.goBack();await page.getByRole('heading',{name:'변경된 내용'}).waitFor();
  await page.goForward();await page.getByRole('heading',{name:'발견된 문제'}).waitFor();
}finally{
  if(process.env.PATCHSCOPE_EVIDENCE){await mkdir(process.env.PATCHSCOPE_EVIDENCE,{recursive:true});
    await writeFile(path.join(process.env.PATCHSCOPE_EVIDENCE,'viewports.json'),JSON.stringify({url,at:new Date().toISOString(),results},null,2));}
  await browser.close();if(server)await new Promise(r=>server.httpServer.close(r));
}
