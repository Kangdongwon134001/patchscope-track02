import {navigate,routeLink} from './helpers/navigate.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {startTestApp} from './helpers/app-server.mjs';
import {waitForGuide} from './helpers/preview.mjs';
import {unzipSync} from 'fflate';
import {staticServer} from '../runner/cli.mjs';
import {createBridge} from '../runner/bridge.mjs';

// Compare actions needed to run the same six checks on two versions and view failures.
// Installation, fixture extraction, reading results and human analysis time are excluded.
const base=path.resolve('public/experience/onbit'), temp=await fs.mkdtemp(path.join(os.tmpdir(),'patchscope-flow-'));
const scenarios=JSON.parse(await fs.readFile(path.join(base,'scenarios.json'),'utf8')).scenarios;
const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const result={at:new Date().toISOString(),scope:'Memora 시험용 기능 × 수정 전·오류 포함 버전의 실행과 실패 확인',
  definition:'페이지 이동, 클릭, 입력, 선택 각각 1회. 준비·설치·결과 읽기·코드 검토·사람의 작업 시간은 제외.',
  manual:{actions:0,cases:[]},patchscope:{actions:0}};
let vite,bridge;
try {
  const roots={};
  for(const version of ['before','fault']) {
    const root=path.join(temp,version);roots[version]=root;await fs.mkdir(root);
    const files=unzipSync(new Uint8Array(await fs.readFile(path.join(base,version+'.zip'))));
    for(const [name,data] of Object.entries(files)){const dest=path.resolve(root,name);assert.ok(dest.startsWith(root+path.sep));await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,data);}
    const server=await staticServer(root);
    try {
      for(const sc of scenarios) {
        const context=await browser.newContext({viewport:sc.viewport,serviceWorkers:'block'}), page=await context.newPage(),snapshots=new Map();let status='pass';
        try {
          for(const step of sc.steps) {
            const loc=page.locator(step.target||'body'),timeout=step.timeoutMs;
            if(step.action==='goto'){result.manual.actions++;await page.goto(new URL(step.target||'/',server.origin).href,{timeout});}
            else if(step.action==='click'){result.manual.actions++;await loc.click({timeout});}
            else if(step.action==='fill'){result.manual.actions++;await loc.fill(step.value,{timeout});}
            else if(step.action==='select'){result.manual.actions++;await loc.selectOption(step.value,{timeout});}
            else if(step.action==='visible')await loc.waitFor({state:'visible',timeout});
            else if(step.action==='text'){await loc.waitFor({state:'visible',timeout});assert.ok((await loc.innerText()).includes(step.value));}
            else if(step.action==='enabled'){await loc.waitFor({state:'visible',timeout});assert.ok(await loc.isEnabled());}
            else if(['snapshot','changed','same'].includes(step.action)){
              await loc.first().waitFor({state:'visible',timeout});const read=()=>loc.evaluateAll(els=>JSON.stringify(els.map(e=>e.outerHTML)));
              if(step.action==='snapshot')snapshots.set(step.value,await read());
              else {assert.ok(snapshots.has(step.value));const end=Date.now()+timeout;let same;
                do{same=(await read())===snapshots.get(step.value);if(same===(step.action==='same'))break;await page.waitForTimeout(50);}while(Date.now()<end);
                assert.equal(same,step.action==='same');}
            }
            else throw Error('지원하지 않는 시험 단계');
          }
        } catch {status='fail';}
        result.manual.cases.push({version,id:sc.id,status});await context.close();
      }
    } finally {await server.close();}
  }
  for(const version of ['before','fault']){
    const expected=JSON.parse(await fs.readFile(path.join(base,'expected.json'),'utf8')).versions[version];
    for(const c of result.manual.cases.filter(c=>c.version===version))if(['pass','fail'].includes(expected[c.id]))assert.equal(c.status,expected[c.id],version+' · '+c.id);
  }
  vite=await startTestApp();
  const origin='http://127.0.0.1:'+vite.httpServer.address().port;
  const context=await browser.newContext(),page=await context.newPage();
  const act=a=>page.locator('[data-action="'+a+'"]'),dlg=()=>page.locator('dialog[open]');
  const click=async l=>{result.patchscope.actions++;await l.click();};
  const fill=async(l,v)=>{result.patchscope.actions++;await l.fill(v);};
  result.patchscope.actions++;await page.goto(origin);
  await click(act('guided-experience'));
  await click(dlg().locator('[data-action="guide-skip"]'));
  await waitForGuide(page);
  await page.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await page.locator('[data-change="after"]').waitFor({timeout:60000});
  const beforeId=await page.locator('[data-change="before"]').inputValue(),afterId=await page.locator('[data-change="after"]').inputValue();
  bridge=await createBridge({beforeRoot:roots.before,afterRoot:roots.fault,beforeId,afterId,origin,port:0,browserPath:process.env.PATCHSCOPE_BROWSER});
  result.patchscope.actions+=await navigate(page,"tests");await click(act('connect-bridge'));
  await fill(dlg().locator('[name="port"]'),String(bridge.port));await fill(dlg().locator('[name="token"]'),bridge.token);
  await click(dlg().getByRole('button',{name:'연결 확인'}));await dlg().waitFor({state:'hidden'});
  await click(act('run-bridge'));await page.getByText('두 버전의 테스트 결과를 저장했습니다.').waitFor({timeout:90000});
  result.patchscope.actions+=await navigate(page,"issues");
  await page.locator('[data-action="request-issue"][data-key="test:q-stop"]').first().waitFor();
  result.patchscope.completed=true;result.reductionPct=100*(result.manual.actions-result.patchscope.actions)/result.manual.actions;
  await context.close();
  await fs.mkdir('evidence/experience',{recursive:true});
  await fs.writeFile('evidence/experience/efficiency.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
} finally {if(bridge)await bridge.close();if(vite)await vite.close();await browser.close();await fs.rm(temp,{recursive:true,force:true});}
