import {chromium} from 'playwright';
import {unzipSync} from 'fflate';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

const url=process.env.PATCHSCOPE_URL;assert.ok(url,'공개 사이트 주소가 필요합니다.');
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const context=await browser.newContext({acceptDownloads:true,permissions:['clipboard-read','clipboard-write'],viewport:{width:1440,height:1000}});
const page=await context.newPage(),checks=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
const act=n=>page.locator('[data-action="'+n+'"]'),dlg=()=>page.locator('dialog[open]');
const check=async(name,fn)=>{await fn();checks.push(name);console.log('통과 · '+name);};
try {
  await check('로그인 없는 첫 화면과 키 없는 체험',async()=>{
    const r=await page.goto(url,{waitUntil:'networkidle'});assert.equal(r.status(),200);
    if(process.env.PATCHSCOPE_EXPECT_VERSION)assert.equal(await page.locator('meta[name="patchscope-version"]').getAttribute('content'),process.env.PATCHSCOPE_EXPECT_VERSION);
    await page.getByRole('heading',{name:/하나를 고쳤더니 다른 기능이/}).waitFor();
    assert.equal(await page.locator('.experience-card').count(),3);
    await page.locator('.cover-button img').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode())));
  });
  await check('예시 파일 실제 다운로드와 ZIP 내용 확인',async()=>{
    await act('download-example').first().click();
    await dlg().getByRole('button',{name:'Memora'}).click();
    const link=dlg().locator('a[href*="/before.zip"]');await link.waitFor();
    const [download]=await Promise.all([page.waitForEvent('download'),link.click()]);
    const stream=await download.createReadStream(),chunks=[];for await(const c of stream)chunks.push(c);
    const files=unzipSync(new Uint8Array(Buffer.concat(chunks)));assert.ok(files['index.html']);assert.ok(files['app.js']);
    await dlg().locator('[data-action="close-modal"]').first().click();
  });
  await check('Memora 수정 전후 직접 조작과 저장된 검사 결과',async()=>{
    await page.locator('[data-action="preview-example"][data-id="onbit"]').last().click();
    const left=page.frameLocator('[data-preview-frame="0"]'),right=page.frameLocator('[data-preview-frame="1"]');
    await left.locator('[data-action="start"]').click();await left.locator('[data-action="stop"]').click();await left.locator('[data-action="start"]').waitFor();
    await right.locator('[data-action="start"]').click();await right.locator('[data-action="stop"]').click();await right.locator('[data-action="stop"]').waitFor();
    await dlg().locator('[data-preview-version="1"]').selectOption('fixed');
    await right.locator('[data-action="start"]').click();await right.locator('[data-action="stop"]').click();await right.locator('[data-action="start"]').waitFor();
    await dlg().locator('[data-action="load-experience"]').click();
    await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor({timeout:60000});
  });
  await check('수정 요청서 편집과 복사',async()=>{
    await page.locator('[data-action="navigate"][data-page="issues"]').first().click();
    await page.locator('[data-action="request-issue"][data-key="test:q-stop"]').click();
    const text=dlg().locator('[name="request-text"]');assert.match(await text.inputValue(),/그만하기/);
    await text.fill((await text.inputValue())+'\n직접 검토한 요청');await dlg().locator('[data-action="copy-request"]').click();
    assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/직접 검토한 요청/);
  });
  assert.deepEqual(errors,[]);
  if(process.env.PATCHSCOPE_AUDIT_OUT){const out=process.env.PATCHSCOPE_AUDIT_OUT;await mkdir(path.dirname(out),{recursive:true});
    await writeFile(out,JSON.stringify({url,at:new Date().toISOString(),checks,errors},null,2));}
} finally {await browser.close();}
