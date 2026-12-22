import {chromium} from 'playwright';
import {unzipSync} from 'fflate';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const url=process.env.PATCHSCOPE_URL;assert.ok(url,'공개 사이트 주소가 필요합니다.');
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const ctx=await browser.newContext({acceptDownloads:true,permissions:['clipboard-read','clipboard-write'],viewport:{width:1440,height:900}});
const p=await ctx.newPage(),checks=[],errors=[];p.on('pageerror',e=>errors.push(e.message));
const act=n=>p.locator('[data-action="'+n+'"]').first(),dialog=()=>p.locator('dialog[open]');
const check=async(name,fn)=>{await fn();checks.push(name);console.log('통과 · '+name);};
try{
 await check('공개 첫 화면과 버전',async()=>{
   const r=await p.goto(url,{waitUntil:'networkidle'});assert.equal(r.status(),200);
   if(process.env.PATCHSCOPE_EXPECT_VERSION)assert.equal(await p.locator('meta[name="patchscope-version"]').getAttribute('content'),process.env.PATCHSCOPE_EXPECT_VERSION);
   await p.getByRole('heading',{name:/프로그램을 수정한 뒤/}).waitFor();assert.equal(await p.locator('.experience-card').count(),0);
 });
 await check('Memora 시험 파일과 기대 결과 다운로드',async()=>{
   await act('guided-experience').click();await dialog().getByText('Memora 시험용 파일',{exact:true}).click();
   for(const file of ['before','fault','partial','fixed']){
     const [d]=await Promise.all([p.waitForEvent('download'),dialog().locator('a[href*="/'+file+'.zip"]').click()]);
     const chunks=[];for await(const chunk of await d.createReadStream())chunks.push(chunk);
     const files=unzipSync(new Uint8Array(Buffer.concat(chunks)));assert.ok(files['index.html']&&files['app.js']);
   }
   const [d]=await Promise.all([p.waitForEvent('download'),dialog().locator('a[href*="/expected.json"]').click()]);
   const chunks=[];for await(const chunk of await d.createReadStream())chunks.push(chunk);assert.ok(JSON.parse(Buffer.concat(chunks).toString()).versions);
 });
 await check('실제 A·B 조작과 문제 저장',async()=>{
   for(const i of [0,1]){const f=p.frameLocator('[data-preview-frame="'+i+'"]');
     await f.locator('[data-action="start"]').click();await f.locator('[data-action="stop"]').click();}
   await act('guide-next').click();await dialog().locator('button[type="submit"]').click();
   await p.getByRole('heading',{name:'문제 확인',exact:true}).waitFor({timeout:60000});
   assert.ok(await p.getByText('그만하기를 눌러도 게임 화면에 그대로 남습니다.',{exact:true}).isVisible());
 });
 await check('수정 요청서와 C-1·C-2 확인',async()=>{
   await p.locator('.product-next [data-page="plan"]').click();
   const keep=p.locator('[name="scenario-check"]').first();await keep.waitFor();await keep.check();
   await p.getByRole('button',{name:'AI 수정 요청서 만들기'}).click();
   const value=await dialog().locator('[name="request-text"]').inputValue();assert.match(value,/그만하기를 눌러도/);assert.match(value,/유지할/);
   await dialog().locator('[data-action="copy-request"]').click();
   assert.equal((await p.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n'),value.replace(/\r\n/g,'\n'));
   await dialog().locator('[data-action="close-modal"]').first().click();await p.locator('[data-primary-page="recheck"]').click();
   await p.locator('[data-action="recheck-preset"][data-id="partial"]').click();
   await p.waitForFunction(()=>document.querySelector('[data-change="recheck-fixed"] option:checked')?.textContent?.includes('C-1'),{},{timeout:60000});
   const row=p.locator('#recheck-results tr').filter({hasText:'한 수 되돌리기'});await row.getByText(/누락|오류/).first().waitFor({timeout:60000});assert.match(await row.innerText(),/누락|오류/);
   await p.locator('[data-action="recheck-preset"][data-id="fixed"]').click();
   await p.getByText('검사한 기능이 모두 정상적으로 작동했습니다.',{exact:true}).waitFor({timeout:60000});
   await p.locator('.sidebar-tools summary').click();await p.locator('[data-primary-page="report"]').click();
   const [download]=await Promise.all([p.waitForEvent('download'),p.locator('[data-action="save-report"]').click()]);
   assert.ok(download.suggestedFilename().endsWith('.html'));
 });
 await check('새 프로그램 직접 등록과 변경 내용 확인',async()=>{
   await act('go-home').click();await act('new-project').click();await dialog().locator('[name="name"]').fill('전시관 정원');
   for(const [side,op] of [['before','-'],['after','+']]){
     await dialog().locator('[data-pair-method="'+side+'"]').selectOption('files');
     await dialog().locator('[data-pair-file="'+side+'"]').setInputFiles({name:'gallery.py',mimeType:'text/plain',buffer:Buffer.from('def remaining_capacity(limit, visitors):\n    return limit '+op+' visitors\n')});
   }
   await dialog().getByRole('button',{name:'변경된 부분 확인하기'}).click();
   await p.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
   await p.locator('[data-action="content-tab"][data-id="files"]').click();await p.getByText('gallery.py',{exact:true}).first().waitFor();
 });
 assert.deepEqual(errors,[]);
 if(process.env.PATCHSCOPE_EVIDENCE){const dir=path.resolve(process.env.PATCHSCOPE_EVIDENCE);await mkdir(dir,{recursive:true});
   await writeFile(path.join(dir,'public-site.json'),JSON.stringify({url,checks,errors},null,2));}
}finally{await browser.close();}
