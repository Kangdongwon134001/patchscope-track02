import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {unzipSync} from 'fflate';
import {chromium} from 'playwright';
import {staticServer} from '../runner/cli.mjs';

const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'patchscope-memora-cache-'));
const site=path.join(tmp,'site');
async function install(version){
  const archive=await fs.readFile('public/experience/onbit/'+version+'.zip');
  for(const [name,bytes] of Object.entries(unzipSync(new Uint8Array(archive)))){
    const p=path.resolve(site,name);if(!p.startsWith(site+path.sep))throw Error('경로 오류');
    await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,bytes);
  }
}
let browser,server;
try {
  await install('fault');
  server=await staticServer(site);
  browser=await chromium.launch({headless:true,chromiumSandbox:true,
    ...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
  const ctx=await browser.newContext(),p=await ctx.newPage();
  await p.goto(server.origin,{waitUntil:'networkidle'});
  await p.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const before=await p.evaluate(()=>caches.keys());
  const stop=async()=>{
    await p.locator('[data-action="mode"][data-mode="water"]').click();
    await p.locator('[data-action="start"]').click();await p.locator('[data-action="stop"]').click();
    return p.locator('[data-action="start"]').isVisible();
  };
  assert.equal(await stop(),false);
  await install('fixed');
  await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
  await p.waitForFunction(async()=> {
    const keys=await caches.keys(),r=await navigator.serviceWorker.getRegistration();
    return keys.some(k=>k.endsWith('v7'))&&!keys.some(k=>k.endsWith('v6'))&&r?.active?.state==='activated';
  },null,{timeout:15000});
  await p.waitForTimeout(500);
  await p.reload({waitUntil:'networkidle'});
  assert.equal(await stop(),true);
  await p.locator('[data-action="mode"][data-mode="water"]').click();await p.locator('[data-action="start"]').click();
  await p.locator('[data-action="bottle"][data-index="0"]').click();await p.locator('[data-action="bottle"][data-index="2"]').click();
  assert.match(await p.locator('[data-action="move-count"]').innerText(),/1회/);
  await p.locator('[data-action="undo"]').click();
  assert.match(await p.locator('[data-action="move-count"]').innerText(),/0회/);
  const result={status:'pass',beforeCaches:before,afterCaches:await p.evaluate(()=>caches.keys()),stop:true,moveCountAndUndo:true};
  if(process.env.PATCHSCOPE_EVIDENCE)await fs.writeFile(path.join(process.env.PATCHSCOPE_EVIDENCE,'memora-cache-update.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));await ctx.close();
} finally {if(browser)await browser.close();if(server)await server.close();await fs.rm(tmp,{recursive:true,force:true});}
