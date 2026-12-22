import {chromium} from 'playwright';
import {createServer} from 'vite';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

let server, origin=process.env.PATCHSCOPE_URL;
if(!origin){
  server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
  await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;
}
const browser=await chromium.launch({headless:true,chromiumSandbox:true,
  ...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const checks=[];
try {
  for(const id of ['tasks','calculator']){
    const ctx=await browser.newContext(),page=await ctx.newPage();
    try {
      await page.goto(origin,{waitUntil:'networkidle'});
      await page.locator('[data-action="preview-example"][data-id="'+id+'"]').last().click();
      const dialog=page.locator('dialog[open]'),frame=i=>page.frameLocator('[data-preview-frame="'+i+'"]');
      await dialog.waitFor();
      for(const i of [0,1]){
        const sandbox=await dialog.locator('[data-preview-frame="'+i+'"]').getAttribute('sandbox');
        assert.match(sandbox,/allow-forms/);assert.doesNotMatch(sandbox,/allow-same-origin|allow-top-navigation/);
        await frame(i).locator('main').waitFor({timeout:15000});
        const policy=await frame(i).locator('html').evaluate(el=>el.querySelector('meta[http-equiv]')?.getAttribute('content'));
        assert.match(policy,/form-action 'none'/);
      }
      async function operate(f){
        if(id==='tasks'){await f.locator('#clear').click();return f.locator('#count').innerText();}
        await f.locator('#a').fill('8');await f.locator('#op').selectOption('/');await f.locator('#b').fill('0');
        await f.locator('#calc button').click();return f.locator('#result').innerText();
      }
      const before=await operate(frame(0)),fault=await operate(frame(1));assert.notEqual(before,fault);
      const right=await (await page.locator('[data-preview-frame="1"]').elementHandle()).contentFrame();
      await Promise.all([
        page.waitForEvent('framenavigated',{predicate:f=>f===right}),
        dialog.locator('[data-preview-version="1"]').selectOption('fixed')
      ]);
      await frame(1).locator('main').waitFor();
      const fixed=await operate(frame(1));assert.equal(fixed,before);
      checks.push({id,status:'pass',before,fault,fixed});
    } finally {await ctx.close();}
  }
  if(process.env.PATCHSCOPE_EVIDENCE){
    await fs.mkdir(process.env.PATCHSCOPE_EVIDENCE,{recursive:true});
    await fs.writeFile(process.env.PATCHSCOPE_EVIDENCE+'/preview-forms.json',JSON.stringify({origin,checks},null,2));
  }
  console.log('예시 입력 폼의 A·B·C 동작과 격리 조건 통과');
} finally {await browser.close();if(server)await server.close();}
