import {openPreview} from './helpers/preview.mjs';
import {navigate,routeLink} from './helpers/navigate.mjs';
import {chromium} from 'playwright';
import {createServer} from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';

const temp=await fs.mkdtemp(path.join(os.tmpdir(),'patchscope-final-'));
const out=process.env.PATCHSCOPE_EVIDENCE||temp;
await fs.mkdir(out,{recursive:true});
let server;
let origin=process.env.PATCHSCOPE_URL;
if(!origin) {
  server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
  await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;
}
const browser=await chromium.launch({headless:true,chromiumSandbox:true,
  ...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const checks=[];
const act=(p,a)=>p.locator('[data-action="'+a+'"]');
const dlg=p=>p.locator('dialog[open]');
const nav=(p,n)=>navigate(p,n);
const shot=async(p,n)=>{if(process.env.PATCHSCOPE_EVIDENCE)await p.screenshot({path:path.join(out,n+'.png'),animations:'disabled'});};
async function fresh() {
  const ctx=await browser.newContext({viewport:{width:1440,height:960},acceptDownloads:true});
  const page=await ctx.newPage();await page.goto(origin,{waitUntil:'networkidle'});
  await page.getByRole('heading',{name:/프로그램을 수정한 뒤/}).waitFor();return {ctx,page};
}
async function preview(p) {
  await openPreview(p);
  await dlg(p).waitFor();return [p.frameLocator('[data-preview-frame="0"]'),p.frameLocator('[data-preview-frame="1"]')];
}
async function load(p) {
  await preview(p);await dlg(p).locator('[data-action="load-experience"]').click();
  await p.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
}
async function check(name,fn) {
  try{await fn();checks.push({name,status:'pass'});console.log('통과',name);}
  catch(e){checks.push({name,status:'fail',error:e.message});console.error('실패',name,e.message);process.exitCode=1;}
}
async function dbRows(p,change=false) {
  return p.evaluate(async change=>{
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('patchscope-workspace-v2');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    const read=()=>new Promise((resolve,reject)=>{const r=db.transaction('projects').objectStore('projects').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    let rows=await read();
    if(change) {
      const current=rows.find(b=>b.project.exampleId==='onbit'&&b.project.exampleRevision);
      if(!current)throw Error('현재 예시가 없습니다.');
      const old=structuredClone(current);old.project.id='legacy-test';old.project.name='이전 이름';delete old.project.exampleRevision;delete old.project.exampleBaseline;
      current.project.name='사용자가 수정한 예시';
      await new Promise((resolve,reject)=>{const tx=db.transaction('projects','readwrite');tx.objectStore('projects').put(old);tx.objectStore('projects').put(current);tx.oncomplete=resolve;tx.onerror=()=> reject(tx.error);});
      rows=await read();
    }
    db.close();return rows.map(b=>({id:b.project.id,name:b.project.name,revision:b.project.exampleRevision}));
  },change);
}
try {
  await check('1·5 공개 첫 방문과 Memora A·B·C 직접 체험, 코드, 요청서, 저장',async()=>{
    const {ctx,page:p}=await fresh();
    try {
      await shot(p,'01-home');
      const [a,b]=await preview(p);await shot(p,'02-preview');
      for(const frame of [a,b]) {
        await frame.locator('[data-action="start"]').click();await frame.locator('[data-action="stop"]').click();
      }
      await a.locator('[data-action="start"]').waitFor();await b.locator('[data-action="stop"]').waitFor();
      await shot(p,'03-difference');
      await dlg(p).locator('[data-preview-version="1"]').selectOption('fixed');
      await b.locator('[data-action="start"]').click();await b.locator('[data-action="stop"]').click();await b.locator('[data-action="start"]').waitFor();
      await dlg(p).locator('[data-action="load-experience"]').click();
      await p.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
      await p.waitForFunction(()=>document.querySelector('[data-change="after"] option:checked')?.textContent?.includes('C-2'));
      await preview(p);await dlg(p).locator('[data-action="load-example-default"]').click();
      await p.waitForFunction(()=>document.querySelector('[data-change="after"] option:checked')?.textContent?.includes('B ·'));
      await nav(p,'issues');await shot(p,'04a-issues');
      await p.locator('[data-action="open-issue"][data-key="test:q-stop"]').click();
      assert.match(await dlg(p).innerText(),/그만하기/);await shot(p,'04-issue');
      await dlg(p).locator('summary').click();assert.match(await dlg(p).innerText(),/test-fault.js:2/);
      await dlg(p).locator('[data-action="issue-code"]').click();
      assert.match(await dlg(p).innerText(),/stopImmediatePropagation/);await shot(p,'05-code');
      await dlg(p).locator('[data-action="close-modal"]').first().click();
      await p.locator('[data-action="request-issue"][data-key="test:q-stop"]').click();
      const input=dlg(p).locator('[name="request-text"]'),text=await input.inputValue();
      assert.match(text,/Memora/);assert.match(text,/물병 정렬 선택하기/);assert.match(text,/그만하기 버튼 누르기/);
      assert.match(text,/test-fault.js:2/);assert.match(text,/\[수정 후 확인 사항\]/);
      if(process.env.PATCHSCOPE_EVIDENCE)await fs.writeFile(path.join(out,'generated-request.txt'),text);
      await shot(p,'06-request');
      await input.evaluate(el=>{el.scrollTop=450;});await shot(p,'06b-request-details');
      await input.fill(text+'\n직접 검토했습니다.');
      const save=dlg(p).locator('[data-action="save-request-txt"]');
      if(!await save.isVisible())await save.locator('xpath=ancestor::details[1]').locator('summary').click();
      const [download]=await Promise.all([p.waitForEvent('download'),save.click()]);
      assert.match(await fs.readFile(await download.path(),'utf8'),/직접 검토했습니다/);
      await dlg(p).locator('[data-action="close-modal"]').first().click();await nav(p,'recheck');
      await p.getByText('기존 문제 해결',{exact:true}).first().waitFor();await shot(p,'07-recheck');
      await nav(p,'report');const [report]=await Promise.all([p.waitForEvent('download'),act(p,'save-report').click()]);
      assert.match(await fs.readFile(await report.path(),'utf8'),/Memora/);
    } finally {await ctx.close();}
  });
  await check('2·3 예시 다운로드 후 직접 등록, 직접 입력과 코드 후보, 요청서',async()=>{
    const {ctx,page:p}=await fresh();
    try {
      await act(p,'go-home').first().click();await act(p,'guided-experience').click();
      await dlg(p).getByText('Memora 시험용 파일',{exact:true}).click();
      const zip=[];
      for(const name of ['before','fault']) {
        const [d]=await Promise.all([p.waitForEvent('download'),dlg(p).locator('a[href*="/'+name+'.zip"]').click()]);
        const file=path.join(temp,name+'.zip');await d.saveAs(file);zip.push(file);
      }
      await dlg(p).locator('[data-action="close-modal"]').first().click();await act(p,'new-project').click();
      await dlg(p).locator('[name="name"]').fill('직접 등록한 시험');
      for(const [i,side] of ['before','after'].entries()) {
        await dlg(p).locator('[data-pair-file="'+side+'"]').setInputFiles(zip[i]);
        await dlg(p).locator('[data-pair-status="'+side+'"]').getByText(/개 파일/).waitFor();
      }
      await dlg(p).getByRole('button',{name:'변경된 부분 확인하기'}).click();
      await p.getByRole('heading',{name:'변경 내용',exact:true}).waitFor();await nav(p,'issues');
      await act(p,'manual-issue').click();
      for(const [name,value] of Object.entries({feature:'물병 정렬',part:'그만하기 버튼',expected:'시작 화면으로 돌아갑니다.',actual:'눌러도 게임 화면에 남습니다.'}))
        await dlg(p).locator('[name="'+name+'"]').fill(value);
      await dlg(p).getByText('추가로 적을 내용',{exact:true}).click();
      await dlg(p).locator('[name="steps"]').fill('물병 정렬 선택\n시작하기 버튼 누르기\n그만하기 버튼 누르기');
      await dlg(p).getByRole('button',{name:'관련 변경 코드 찾기'}).click();
      await p.locator('.issue-product-row').filter({hasText:'눌러도 게임 화면에 남습니다.'}).waitFor();
      await p.locator('[data-action="open-issue"][data-key^="manual:"]').click();await dlg(p).locator('summary').click();
      assert.match(await dlg(p).innerText(),/test-fault.js/);
      await dlg(p).locator('[data-action="request-issue"]').click();
      if(await dlg(p).locator('[data-action="confirm-no-keep"]').isVisible())await dlg(p).locator('[data-action="confirm-no-keep"]').click();
      const text=await dlg(p).locator('[name="request-text"]').inputValue();
      assert.match(text,/확인한 현상: 눌러도 게임 화면에 남습니다/);assert.match(text,/test-fault.js/);
      await p.reload({waitUntil:'networkidle'});assert.ok((await dbRows(p)).some(r=>r.name==='직접 등록한 시험'));
    } finally {await ctx.close();}
  });
  await check('4 이전 예시와 사용자가 편집한 예시 보존, 최신 예시 재생성',async()=>{
    const {ctx,page:p}=await fresh();
    try {
      await load(p);await dbRows(p,true);await p.reload({waitUntil:'networkidle'});
      await act(p,'go-home').first().click();await load(p);
      const rows=await dbRows(p);assert.ok(rows.some(r=>r.name==='이전 이름'));
      assert.ok(rows.some(r=>r.name==='사용자가 수정한 예시'));assert.ok(rows.some(r=>r.name==='Memora'));
      await nav(p,'issues');await p.locator('[data-action="request-issue"][data-key="test:q-stop"]').click();
      const text=await dlg(p).locator('[name="request-text"]').inputValue();assert.match(text,/Memora/);assert.doesNotMatch(text,/온빛퀴즈/);
    } finally {await ctx.close();}
  });
} finally {
  await fs.writeFile(path.join(out,'final-workflow.json'),JSON.stringify({origin,at:new Date().toISOString(),checks},null,2));
  await browser.close();if(server)await server.close();
  if(out!==temp)await fs.rm(temp,{recursive:true,force:true});
}
