import {preview} from 'vite';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const server=await preview({preview:{host:'127.0.0.1',port:4185},logLevel:'error'});
const url='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const context=await browser.newContext(),page=await context.newPage();
try {
  await page.route('**/build-info.json?*',route=>route.fulfill({json:{version:'next',build:'next-build'}}));
  await page.goto(url,{waitUntil:'networkidle'});
  const banner=page.locator('#deployment-update');await banner.waitFor();
  assert.match(await banner.innerText(),/작업 내용을 저장/);
  const act=n=>page.locator('[data-action="'+n+'"]').first(),dlg=()=>page.locator('dialog[open]');
  await act('new-project').click();await dlg().locator('[name="name"]').fill('갱신 보존 시험');
  for(const side of ['before','after']) {
    await dlg().locator('[name="method-'+side+'"]').selectOption('paste');
    await dlg().locator('[name="paste-path-'+side+'"]').fill('src/calc.js');
    await dlg().locator('[name="paste-text-'+side+'"]').fill('function calculate(x) { return x '+(side==='before'?'+':'-')+' 1; }');
    await dlg().locator('[data-action="pair-paste-load"][data-side="'+side+'"]').click();
  }
  await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).click();
  await page.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await page.locator('.progress-text').waitFor({state:'hidden'});
  assert.equal(new URL(page.url()).search,'');
  await page.unroute('**/build-info.json?*');
  await Promise.all([page.waitForNavigation({waitUntil:'networkidle'}),banner.getByRole('button',{name:'새 버전 열기'}).click()]);
  // Reload can restore the current workspace route directly or show the home resume action.
  const restored=page.locator('.context-project,.resume-bar,.product-hero').first();await restored.waitFor();
  assert.match(await restored.innerText(),/갱신 보존 시험/);
  const resume=page.getByRole('button',{name:'작업 계속하기'});
  if(await resume.isVisible())await resume.click();
  await page.locator('.context-project').waitFor();
  assert.equal(new URL(page.url()).search,'');
  assert.match(await page.locator('body').innerText(),/갱신 보존 시험/);
  await banner.waitFor({state:'hidden'});
  console.log('통과 · 새 버전 안내, 명시적 갱신 및 프로젝트 보존');
} finally {await browser.close();await new Promise(r=>server.httpServer.close(r));}
