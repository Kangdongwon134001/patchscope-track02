import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { startRecorder } from '../runner/record.mjs';
import { runProject } from '../runner/cli.mjs';

const browserPath=process.env.PATCHSCOPE_BROWSER;
const root='public/examples/tasks/before';
const recorder=await startRecorder({root,browserPath,headless:true,name:'기록기 재현 검사'});
let scenario;
try {
  await recorder.page.locator('#task').fill('저장하면 안 되는 입력');
  await recorder.page.locator('form button').click();
  await recorder.page.waitForFunction(()=>document.querySelector('#tasks')?.textContent?.includes('저장하면 안 되는 입력'));
  await new Promise(resolve=>setTimeout(resolve,150));
  scenario=recorder.scenario();
  assert(scenario.steps.some(s=>s.action==='fill'&&s.target==='#task'&&s.value===''));
  assert(scenario.steps.some(s=>s.action==='click'));
  assert(!JSON.stringify(scenario).includes('저장하면 안 되는 입력'));
} finally {await recorder.close();}
for(const s of scenario.steps)if(s.action==='fill'&&s.target==='#task')s.value='재현 테스트';
scenario.steps.push({id:'assert-text',action:'text',target:'#tasks',value:'재현 테스트',timeoutMs:3000});
const result=await runProject({root,scenarios:[scenario],versionId:'before',browserPath});
assert.equal(result.cases[0].status,'pass',JSON.stringify(result.cases[0].steps));
await fs.mkdir('evidence/verification',{recursive:true});
await fs.writeFile('evidence/verification/recorder.json',JSON.stringify({at:new Date().toISOString(),recordedActions:scenario.steps.map(s=>s.action),valuesOmittedByDefault:true,manuallyAddedAssertion:true,replay:result.cases[0].status},null,2));
console.log('통과 · 입력값 기본 제외 · 기록 단계 재생 · 수동 기대값 검증');
