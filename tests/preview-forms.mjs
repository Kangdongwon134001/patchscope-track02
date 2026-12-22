import {chromium} from 'playwright';
import {skipGuide} from './helpers/preview.mjs';
import {navigate} from './helpers/navigate.mjs';
import {preview} from 'vite';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4191},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port+'/';
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const p=await browser.newPage({viewport:{width:1440,height:900}}),checks=[];
const frame=i=>p.frameLocator('[data-preview-frame="'+i+'"]');
try{
  await p.goto(url,{waitUntil:'networkidle'});await p.locator('[data-action="guided-experience"]').click();
  for(const i of [0,1]){
    const sandbox=await p.locator('[data-preview-frame="'+i+'"]').getAttribute('sandbox');
    assert.match(sandbox,/allow-forms/);assert.doesNotMatch(sandbox,/allow-same-origin|allow-top-navigation/);
    const policy=await frame(i).locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.match(policy,/form-action 'none'/);await frame(i).locator('[data-action="start"]').click();
    await frame(i).locator('[data-action="stop"]').click();
  }
  await frame(0).locator('[data-action="start"]').waitFor();await frame(1).locator('[data-action="stop"]').waitFor();
  checks.push('A에서 종료, B에서 종료 차이 확인');
  await skipGuide(p);
  await navigate(p,'project');
  const previewSection=p.getByText('Memora 버전 직접 체험',{exact:true});await previewSection.click();
  const oldTheme=await p.locator('html').getAttribute('data-theme');
  await p.locator('[data-action="theme"]').first().click();
  await p.waitForFunction(theme=>document.documentElement.dataset.theme!==theme,oldTheme);
  assert.equal(await previewSection.locator('xpath=..').evaluate(el=>el.open),true);
  await p.locator('[data-action="preview-example"]').click();
  for(const [version,undo] of [['partial',false],['fixed',true]]){
    const right=frame(1);await p.locator('dialog [data-preview-version="1"]').selectOption(version);
    await right.locator('[data-action="start"]').click();await right.locator('[data-action="stop"]').click();
    await right.locator('[data-action="start"]').click();
    assert.equal(await right.locator('[data-action="undo"]').count()>0,undo);
    checks.push(version+' 종료 및 되돌리기 '+(undo?'유지':'누락'));
  }
  if(process.env.PATCHSCOPE_EVIDENCE){const dir=path.resolve(process.env.PATCHSCOPE_EVIDENCE);await mkdir(dir,{recursive:true});
    await writeFile(path.join(dir,'preview-forms.json'),JSON.stringify({url,checks},null,2));}
  console.log(checks.join('\n'));
}finally{await browser.close();if(server)await new Promise(r=>server.httpServer.close(r));}
