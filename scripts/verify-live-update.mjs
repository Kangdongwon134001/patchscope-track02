import {chromium} from 'playwright';
import {writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const url=process.env.PATCHSCOPE_URL??'https://kangdongwon134001.github.io/patchscope-track02/';
const expected=process.env.PATCHSCOPE_EXPECT_BUILD;
if(!expected)throw Error('PATCHSCOPE_EXPECT_BUILD에 배포할 커밋을 지정하세요.');
const out=path.resolve(process.env.PATCHSCOPE_WATCH_DIR??'artifacts/live-update');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const errors=[],failed=[],badResponses=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('requestfailed',r=>failed.push({url:r.url(),error:r.failure()?.errorText}));
page.on('response',r=>{if(r.status()>=400)badResponses.push({url:r.url(),status:r.status()});});
const build=()=>page.evaluate(async()=>{
  const r=await fetch(new URL('build-info.json?t='+Date.now(),document.baseURI),{cache:'no-store'});
  if(!r.ok)throw Error('build-info 응답 '+r.status);return r.json();
});
const write=(name,data)=>writeFile(path.join(out,name),JSON.stringify(data,null,2));
try{
  await page.goto(url,{waitUntil:'networkidle'});
  const before=await build();assert.notEqual(before.build,expected,'이미 새 버전입니다. 이전 버전 탭이 필요합니다.');
  await page.locator('[data-action="preview-example"][data-id="onbit"]').last().click();
  await page.locator('dialog[open] [data-action="load-experience"]').click();
  await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor({timeout:90000});
  await page.locator('.progress-text').waitFor({state:'hidden',timeout:90000});
  const oldProject=page.locator('.project-switch,.work-name').first();
  await oldProject.waitFor();assert.match(await oldProject.innerText(),/Memora/);
  await page.screenshot({path:path.join(out,'before.png'),animations:'disabled'});
  await write('ready.json',{url,before,expected,at:new Date().toISOString()});
  let current=before;
  const deadline=Date.now()+15*60*1000;
  while(current.build!==expected&&Date.now()<deadline){
    await page.waitForTimeout(10000);
    try{current=await build();}catch{/* A transient deployment response can be retried. */}
  }
  assert.equal(current.build,expected,'배포 버전을 제한 시간 안에 확인하지 못했습니다.');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const banner=page.locator('#deployment-update');await banner.waitFor({timeout:60000});
  await Promise.all([page.waitForNavigation({waitUntil:'networkidle',timeout:90000}),banner.getByRole('button',{name:'새 버전 열기'}).click()]);
  const resume=page.getByRole('button',{name:'작업 계속하기'});
  if(await resume.isVisible())await resume.click();
  await page.locator('.project-switch').waitFor({timeout:90000});
  assert.match(await page.locator('.project-switch').innerText(),/Memora/);
  const after=await build();assert.equal(after.build,expected);
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:path.join(out,'after.png'),animations:'disabled'});
  assert.deepEqual(errors,[]);
  await write('result.json',{url,before,after,projectPreserved:true,errors,failed,badResponses,at:new Date().toISOString()});
  console.log('이전 공개 버전에서 새 버전으로 갱신, 프로젝트 보존 확인');
}catch(e){
  await write('result.json',{url,expected,error:e.message,errors,failed,badResponses,at:new Date().toISOString()});throw e;
}finally{await browser.close();}
