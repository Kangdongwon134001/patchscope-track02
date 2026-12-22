import {navigate,routeLink} from './helpers/navigate.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { staticServer } from '../runner/cli.mjs';
import { createBridge } from '../runner/bridge.mjs';

// A scripted operator simulation. It measures browser actions, not human time.
const catalog=JSON.parse(await fs.readFile('public/examples/catalog.json','utf8'));
const item=catalog.find(x=>x.id==='tasks'), browserPath=process.env.PATCHSCOPE_BROWSER;
const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(browserPath?{executablePath:browserPath}:{})});
const result={at:new Date().toISOString(),project:item.id,scope:'동일한 일정 메모 6개 시나리오를 두 버전에서 실행',
  definition:'탐색·클릭·입력·선택을 각각 1회로 집계. 자동화된 브라우저 조작이며 사람 시간은 측정하지 않음.',
  excluded:'환경 설치, 소스 수동 검토, 결과 해석, 보고서 수동 작성은 조작 횟수에서 제외.',
  manual:{actions:0,cases:[]},tool:{actions:0}};
let app,bridge;
try {
  const t=performance.now();
  for(const ver of item.versions) {
    const server=await staticServer(path.resolve('public/examples',item.id,ver));
    try {
      for(const s of item.scenarios) {
        const ctx=await browser.newContext({viewport:s.viewport,serviceWorkers:'block',reducedMotion:'reduce'});
        const page=await ctx.newPage();let status='pass';const errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        page.on('console',m=>{if(m.type()==='error'&&!m.location().url.endsWith('/favicon.ico'))errors.push(m.text());});
        page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('/favicon.ico'))errors.push('HTTP '+r.status()+' '+r.url());});
        try {
          for(const step of s.steps) {
            const loc=page.locator(step.target||'body'), timeout=step.timeoutMs;
            switch(step.action) {
              case 'goto':result.manual.actions++;await page.goto(new URL(step.target||'/',server.origin).href,{timeout});break;
              case 'click':result.manual.actions++;await loc.click({timeout});break;
              case 'fill':result.manual.actions++;await loc.fill(step.value,{timeout});break;
              case 'select':result.manual.actions++;await loc.selectOption(step.value,{timeout});break;
              case 'visible':await loc.waitFor({state:'visible',timeout});break;
              case 'text':await loc.waitFor({state:'visible',timeout});if(!(await loc.innerText()).includes(step.value))throw Error('문구 불일치');break;
              case 'url':await page.waitForURL(u=>u.pathname+u.search+u.hash===step.target,{timeout});break;
              case 'wait':await page.waitForTimeout(Math.min(Number(step.value)||100,timeout,3000));break;
            }
          }
        } catch {status='fail';}
        if(errors.length)status='fail';
        result.manual.cases.push({version:ver,id:s.id,status,errors});await ctx.close();
      }
    } finally {await server.close();}
  }
  result.manual.scriptMs=Math.round(performance.now()-t);
  app=await createServer({server:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'error'});await app.listen();
  const origin='http://127.0.0.1:'+app.httpServer.address().port;
  const page=await browser.newPage({acceptDownloads:true}), t2=performance.now();
  const click=async l=>{result.tool.actions++;await l.click();};
  const fill=async(l,v)=>{result.tool.actions++;await l.fill(v);};
  const action=a=>page.locator('[data-action="'+a+'"]').first(), dialog=()=>page.locator('dialog[open]');
  result.tool.actions++;await page.goto(origin);
  await click(action('toggle-mode'));
  await click(action('examples'));await click(page.getByRole('button',{name:/일정 메모/}));
  await page.waitForFunction(()=>document.querySelector('.project-switch strong')?.textContent==='일정 메모');
  await page.locator('.progress-text').waitFor({state:'hidden'});
  const beforeId=await page.locator('[data-change="before"]').inputValue(),afterId=await page.locator('[data-change="after"]').inputValue();
  bridge=await createBridge({beforeRoot:path.resolve('public/examples/tasks/before'),afterRoot:path.resolve('public/examples/tasks/after'),
    beforeId,afterId,origin,port:0,browserPath});
  result.tool.actions+=await navigate(page,"tests");await click(action('connect-bridge'));
  await fill(dialog().locator('[name="port"]'),String(bridge.port));await fill(dialog().locator('[name="token"]'),bridge.token);
  await click(dialog().getByRole('button',{name:'연결 확인'}));await dialog().waitFor({state:'hidden'});
  await click(action('run-bridge'));await page.getByText('두 버전의 테스트 결과를 저장했습니다.').waitFor({timeout:90000});
  await page.getByText('수정 후 문제 발견',{exact:true}).first().waitFor();
  result.tool.actions+=await navigate(page,"issues");result.tool.actions+=await navigate(page,"report");
  const download=page.waitForEvent('download');await click(action('save-report'));const file=await download;
  assert.equal(await file.failure(),null);
  result.tool.scriptMs=Math.round(performance.now()-t2);result.tool.reportDownloaded=true;
  result.tool.versionsExecuted=2;result.tool.scenariosPerVersion=item.scenarios.length;
  result.manual.failures=result.manual.cases.filter(c=>c.status==='fail').length;
  for(const ver of item.versions) {
    const reference=JSON.parse(await fs.readFile('public/examples/tasks/'+ver+'-result.json','utf8'));
    for(const c of result.manual.cases.filter(c=>c.version===ver))
      assert.equal(c.status,reference.cases.find(r=>r.id===c.id)?.status,'동일 시험 판정 불일치 · '+ver+'/'+c.id);
  }
  await fs.writeFile('evidence/verification/workflow.json',JSON.stringify(result,null,2));console.log(result);
} finally {if(bridge)await bridge.close();if(app)await app.close();await browser.close();}
