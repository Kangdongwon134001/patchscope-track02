import {startTestApp} from './helpers/app-server.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {skipGuide} from './helpers/preview.mjs';

const server=await startTestApp();
const url='http://127.0.0.1:'+server.httpServer.address().port+'/';
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const action=(page,name)=>page.locator('[data-action="'+name+'"]').first();
try {
  const blocked=await browser.newContext({viewport:{width:1280,height:650}});
  await blocked.addInitScript(()=>Object.defineProperty(window,'indexedDB',{
    configurable:true,get(){throw new DOMException('Storage denied','SecurityError');}
  }));
  const page=await blocked.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url,{waitUntil:'networkidle'});
  await page.getByRole('heading',{name:/프로그램을 수정한 뒤/}).waitFor();
  assert.ok(await page.locator('#storage-warning').isVisible());
  assert.equal(await page.locator('#startup-status').count(),0);
  await action(page,'guided-experience').click();
  const frames=[0,1].map(side=>page.frameLocator('[data-preview-frame="'+side+'"]'));
  for(const frame of frames)await frame.locator('[data-action="start"]').click();
  for(const frame of frames)await frame.locator('[data-action="stop"]').click();
  await page.getByText(/아래의 ‘문제 확인하기’를 누르면/).waitFor();
  await action(page,'guide-next').click();
  await page.getByLabel('문제가 발생한 기능').waitFor();
  assert.equal(await page.getByLabel('문제가 발생한 기능').inputValue(),'물병 정렬');
  await page.getByRole('button',{name:'관련 변경 코드 찾기'}).click();
  await page.getByRole('heading',{name:'문제 확인',exact:true}).waitFor({timeout:60000});
  assert.deepEqual(errors,[]);
  await blocked.close();
  console.log('통과 · 저장소 차단 시 임시 작업과 문제 기록');

  const normal=await browser.newContext();
  const tab=await normal.newPage(),normalErrors=[];
  tab.on('pageerror',error=>normalErrors.push(error.message));
  await tab.goto(url,{waitUntil:'networkidle'});
  assert.equal(await tab.locator('#storage-warning').isVisible(),false);
  await action(tab,'guided-experience').click();await skipGuide(tab);
  await tab.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  // Older saved projects may not contain fields added in later releases.
  await tab.evaluate(()=>new Promise((resolve,reject)=>{
    const request=indexedDB.open('patchscope-workspace-v2');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const database=request.result,tx=database.transaction('projects','readwrite'),store=tx.objectStore('projects');
      const all=store.getAll();
      all.onsuccess=()=>{for(const row of all.result){delete row.requestHistory;delete row.featureReviews;delete row.manualIssues;store.put(row);}};
      tx.oncomplete=()=>{database.close();resolve();};tx.onerror=()=>reject(tx.error);
    };
  }));
  await tab.reload({waitUntil:'networkidle'});
  await tab.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await tab.locator('[data-primary-page="project"]').click();
  await tab.getByRole('button',{name:'변경 내용 확인',exact:true}).click();
  await tab.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await tab.locator('[data-action="content-tab"][data-id="code"]').click();
  await tab.getByLabel('비교할 파일').waitFor();
  assert.deepEqual(normalErrors,[]);
  await normal.close();
  console.log('통과 · 이전 형식 프로젝트 복원과 변경 내용 확인');

  const restricted=await browser.newContext();
  await restricted.addInitScript(()=>{
    for(const method of ['pushState','replaceState'])History.prototype[method]=()=>{throw new DOMException('History blocked','SecurityError');};
  });
  const embedded=await restricted.newPage();
  await embedded.goto(url,{waitUntil:'networkidle'});
  await action(embedded,'new-project').click();
  await embedded.locator('dialog[open]').waitFor();
  await embedded.locator('dialog [data-action="close-modal"]').first().click();
  await action(embedded,'guided-experience').click();await skipGuide(embedded);
  await embedded.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await embedded.locator('[data-primary-page="project"]').click();
  await embedded.getByRole('button',{name:'변경 내용 확인',exact:true}).click();
  await embedded.getByRole('heading',{name:'변경 내용',exact:true}).waitFor();
  await restricted.close();
  console.log('통과 · 브라우저 방문 기록 제한 시 내부 이동');

  const unavailable=await browser.newContext(),failed=await unavailable.newPage();
  await failed.route('**/assets/*.js',route=>route.abort());
  await failed.goto(url,{waitUntil:'networkidle'});
  await failed.locator('#startup-help').waitFor({state:'visible'});
  await unavailable.close();
  console.log('통과 · 시작 파일을 받지 못했을 때 새로고침 안내');
} finally {await browser.close();await server.close();}
