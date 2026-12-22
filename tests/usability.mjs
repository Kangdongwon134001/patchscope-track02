import {createServer} from 'vite';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const page=await browser.newPage(),checks=[];const action=n=>page.locator('[data-action="'+n+'"]').first();
try{
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port,{waitUntil:'networkidle'});
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement?.textContent?.trim()),'본문으로 이동');
  await action('new-project').click();const dialog=page.locator('dialog[open]');
  assert.ok(await dialog.getByRole('button',{name:'변경된 부분 확인하기'}).isDisabled());
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});checks.push('키보드 이동 및 빈 입력 안내');
  await action('guided-experience').click();await page.locator('.guided-modal[open]').waitFor();
  assert.ok(await dialog.locator('[data-action="guide-next"]').isDisabled());
  await dialog.locator('[data-action="guide-skip"]').click();await page.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await page.locator('[data-action="content-tab"][data-id="code"]').click();await page.getByLabel('비교할 파일').waitFor();
  checks.push('체험 안내와 코드 비교');
  for(const [width,height] of [[1440,900],[768,1024],[390,844]]){
    await page.setViewportSize({width,height});await page.locator('[data-primary-page="issues"]').click({trial:true,timeout:1000}).catch(async()=>{
      await page.locator('.mobile-menu').click();});
    await page.locator('[data-primary-page="issues"]').click();await action('manual-issue').click();
    assert.ok(await dialog.getByLabel('이전에는 어떻게 작동했나요?').isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});checks.push(width+'px 문제 입력');
  }
  if(process.env.PATCHSCOPE_EVIDENCE){const dir=path.resolve(process.env.PATCHSCOPE_EVIDENCE);await mkdir(dir,{recursive:true});
    await writeFile(path.join(dir,'usability.json'),JSON.stringify({checks},null,2));}
  console.log(checks.join('\n'));
}finally{await browser.close();await server.close();}
