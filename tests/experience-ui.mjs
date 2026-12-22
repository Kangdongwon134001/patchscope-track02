import {createServer} from 'vite';
import {chromium} from 'playwright';
import {createBridge} from '../runner/bridge.mjs';
import {navigate} from './helpers/navigate.mjs';
import {openPreview} from './helpers/preview.mjs';
import {unzipSync} from 'fflate';
import {redact} from '../src/core/requests.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
const origin='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'patchscope-experience-')),checks=[];let bridge;
const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),p=await ctx.newPage();
const act=n=>p.locator('[data-action="'+n+'"]').first(),dlg=()=>p.locator('dialog[open]');
const check=async(name,fn)=>{await fn();checks.push(name);console.log('통과 · '+name);};
try{
 await check('잘못된 ZIP과 결과 파일 거부',async()=>{
   await p.goto(origin,{waitUntil:'networkidle'});await act('new-project').click();await dlg().locator('[name="name"]').fill('입력 확인');
   for(const [name,buffer] of [['bad.zip',Buffer.from('bad')],['empty.zip',Buffer.from([80,75,5,6])]]){
     await dlg().locator('[data-pair-file="before"]').setInputFiles({name,mimeType:'application/zip',buffer});
     await dlg().locator('[data-pair-status="before"]').getByText(/못|없|오류|읽/).waitFor();
     assert.ok(await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).isDisabled());
   }
   await dlg().locator('[data-action="close-modal"]').first().click();
 });
 await check('직접 조작 기록과 저장된 검사 구분',async()=>{
   await openPreview(p);await dlg().locator('[data-action="start-record"][data-side="1"]').click();
   const frame=p.frameLocator('[data-preview-frame="1"]');await frame.locator('[data-action="start"]').click();
   await frame.locator('[data-action="stop"]').click();await dlg().getByText(/버튼 누르기 2개/).waitFor();
   await dlg().locator('[data-action="start-record"][data-side="1"]').click();
   await dlg().locator('[name="guide-label-3"]').fill('시작하기');await dlg().getByRole('button',{name:'동작 저장'}).click();
   await dlg().waitFor({state:'hidden'});
   await openPreview(p);await dlg().locator('[data-action="observe-example"]').click();
   await dlg().locator('[name="result"]').selectOption('fail');await dlg().locator('[name="note"]').fill('그만하기 뒤 게임 화면이 남음');
   await dlg().getByRole('button',{name:'직접 확인 저장'}).click();
   await dlg().waitFor({state:'hidden'});
   const records=await p.evaluate(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('patchscope-workspace-v2');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});
     const rows=await new Promise((r,j)=>{const q=db.transaction('projects').objectStore('projects').getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});db.close();return rows.flatMap(b=>b.observations);});
   assert.ok(records.some(r=>r.result==='fail'&&r.note==='그만하기 뒤 게임 화면이 남음'));
 });
 await check('직접 등록한 수정본의 로컬 자동 검사와 재검사',async()=>{
   await navigate(p,'overview',{advanced:false});const faultId=await p.locator('[data-change="after"]').inputValue();
   const base=path.resolve('public/experience/onbit'),roots={};
   for(const version of ['fault','fixed']){
     const root=path.join(scratch,version);roots[version]=root;await fs.mkdir(root);
     const files=unzipSync(new Uint8Array(await fs.readFile(path.join(base,version+'.zip'))));
     for(const [name,data] of Object.entries(files)){const dest=path.resolve(root,name);assert.ok(dest.startsWith(root+path.sep));
       await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,data);}
   }
   await act('add-version').click();await dlg().locator('[name="label"]').fill('직접 등록한 수정본');
   await dlg().locator('[name="method"]').selectOption('zip');await dlg().locator('[data-input="source"]').setInputFiles(path.join(base,'fixed.zip'));
   await dlg().getByText(/개 파일 준비/).waitFor({timeout:30000});
   await dlg().getByRole('button',{name:'버전 저장'}).click();await dlg().waitFor({state:'hidden'});
   const fixedId=await p.locator('[data-change="after"]').inputValue();await p.locator('[data-change="before"]').selectOption(faultId);
   bridge=await createBridge({beforeRoot:roots.fault,afterRoot:roots.fixed,beforeId:faultId,afterId:fixedId,origin,port:0,browserPath:process.env.PATCHSCOPE_BROWSER});
   await navigate(p,'tests',{advanced:false});await act('connect-bridge').click();
   await dlg().locator('[name="port"]').fill(String(bridge.port));await dlg().locator('[name="token"]').fill(bridge.token);
   await dlg().getByRole('button',{name:'연결 확인'}).click();await dlg().waitFor({state:'hidden'});
   await act('run-bridge').click();await p.getByText('두 버전의 테스트 결과를 저장했습니다.').waitFor({timeout:90000});
   await navigate(p,'recheck',{advanced:false});await p.locator('[data-change="recheck-fixed"]').selectOption(fixedId);
   await p.getByText('기존 문제 해결',{exact:true}).first().waitFor({timeout:60000});
 });
 assert.equal(redact('api_key=abc user@example.com 010-1234-5678').includes('abc'),false);
 if(process.env.PATCHSCOPE_EVIDENCE){await fs.mkdir(process.env.PATCHSCOPE_EVIDENCE,{recursive:true});
   await fs.writeFile(path.join(process.env.PATCHSCOPE_EVIDENCE,'experience-results.json'),JSON.stringify({checks},null,2));}
}finally{if(bridge)await bridge.close();await ctx.close();await browser.close();await server.close();await fs.rm(scratch,{recursive:true,force:true});}
