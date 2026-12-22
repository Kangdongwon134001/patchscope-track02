import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {runProject,staticServer} from '../runner/cli.mjs';

// Evaluate reviewed AI patches on separate copies of the same test program.
const root=path.resolve(process.argv[2]), out=path.resolve(process.argv[3]);
const scenarios=JSON.parse(await fs.readFile('public/experience/onbit/scenarios.json','utf8')).scenarios;
const browserPath=process.env.PATCHSCOPE_BROWSER;
const results={};
for(const name of ['plain','structured']){
  const source=path.join(root,'versions',name);
  const run=await runProject({root:source,scenarios,versionId:name,browserPath:process.env.PATCHSCOPE_BROWSER});
  for(const c of run.cases)delete c.screenshot;
  const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'patchscope-warm-'));
  const live=path.join(scratch,'site');await fs.cp('public/experience/onbit/fault.zip',path.join(scratch,'B.zip'));
  // Extract B without running an unreviewed program outside this local test.
  const {unzipSync}=await import('fflate');
  const files=unzipSync(new Uint8Array(await fs.readFile(path.join(scratch,'B.zip'))));
  for(const [n,bytes] of Object.entries(files)){
    const p=path.resolve(live,n);if(!p.startsWith(live+path.sep))throw Error('경로 오류');
    await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,bytes);
  }
  const server=await staticServer(live);
  const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(browserPath?{executablePath:browserPath}:{})});
  let warm;
  try {
    const ctx=await browser.newContext(),page=await ctx.newPage();
    await page.goto(server.origin,{waitUntil:'networkidle'});
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{timeout:10000});
    const beforeCaches=await page.evaluate(()=>caches.keys());
    // Replace the same origin's files with the reviewed AI output.
    await fs.cp(source,live,{recursive:true,force:true});
    await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
    await page.waitForTimeout(1500);
    await page.reload({waitUntil:'networkidle'});
    await page.locator('[data-action="mode"][data-mode="water"]').click();
    await page.locator('[data-action="start"]').click();await page.locator('[data-action="stop"]').click();
    const returned=await page.locator('[data-action="start"]').isVisible();
    warm={returnedToStart:returned,beforeCaches,afterCaches:await page.evaluate(()=>caches.keys())};
    await ctx.close();
  } finally {await browser.close();await server.close();await fs.rm(scratch,{recursive:true,force:true});}
  results[name]={cases:run.cases.map(c=>({id:c.id,status:c.status})),warm};
  await fs.writeFile(path.join(out,name+'-fresh-result.json'),JSON.stringify(run,null,2));
}
await fs.writeFile(path.join(out,'evaluation.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify(results,null,2));
