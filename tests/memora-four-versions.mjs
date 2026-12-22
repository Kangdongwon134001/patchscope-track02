import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {unzipSync,strFromU8,strToU8} from 'fflate';
import {runProject} from '../runner/cli.mjs';
import {newBundle} from '../src/core/contracts.ts';
import {reviewRows} from '../src/core/review-plan.ts';

// The faulty C1 is a test mutation. It keeps the stop fix and removes only the undo control.
const tmp=await mkdtemp(path.join(os.tmpdir(),'patchscope-four-'));
const base=path.resolve(os.tmpdir())+path.sep;
assert.ok(path.resolve(tmp).startsWith(base)&&path.basename(tmp).startsWith('patchscope-four-'));
try {
  const raw=JSON.parse(await readFile('public/experience/onbit/scenarios.json','utf8'));
  const scenarios=raw.scenarios.filter(s=>['q-stop','q-move-count'].includes(s.id)).map(s=>({...s,
    introducedIn:s.introducedIn==='fault'?'B':undefined,steps:s.steps.map(t=>({...t,timeoutMs:1200}))}));
  assert.equal(scenarios.length,2);
  const bundle=newBundle('Memora 네 버전 검사');bundle.scenarios=scenarios;
  const result=[];
  for(const [id,archive] of [['A','before'],['B','fault'],['C1','fixed'],['C2','fixed']]) {
    const files=unzipSync(new Uint8Array(await readFile('public/experience/onbit/'+archive+'.zip')));
    if(id==='C1') {
      const js=strFromU8(files['app.js']);
      const control="${mode==='water'?btn('한 수 되돌리기','undo',game.history.length?'':'disabled'):''}";
      assert.ok(js.includes(control),'되돌리기 버튼 위치를 확인하세요.');
      files['app.js']=strToU8(js.replace(control,''));
    }
    const root=path.join(tmp,id);await mkdir(root);
    for(const [name,bytes] of Object.entries(files)) {
      const dest=path.resolve(root,name);assert.ok(dest.startsWith(root+path.sep));
      await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,bytes);
    }
    const run=await runProject({root,scenarios,versionId:id,browserPath:process.env.PATCHSCOPE_BROWSER});
    bundle.runs.push(run);
    result.push({version:id,cases:run.cases.map(({id,status,steps})=>({id,status,
      failedStep:steps.find(s=>s.status==='fail')?.id??null,
      steps:steps.map(s=>({id:s.id,status:s.status}))}))});
  }
  const status=(v,id)=>result.find(r=>r.version===v).cases.find(c=>c.id===id).status;
  assert.deepEqual(['A','B','C1','C2'].map(v=>status(v,'q-stop')),['pass','fail','pass','pass']);
  assert.deepEqual(['A','B','C1','C2'].map(v=>status(v,'q-move-count')),['fail','pass','fail','pass']);
  const c1=result.find(r=>r.version==='C1').cases.find(c=>c.id==='q-move-count');
  assert.equal(c1.steps.find(s=>s.id==='q-move-7').status,'pass');
  assert.equal(c1.failedStep,'q-move-8');
  const bad=reviewRows(bundle,'A','B','C1'),good=reviewRows(bundle,'A','B','C2');
  assert.equal(bad.find(r=>r.id==='q-stop').result,'기존 문제 해결');
  assert.equal(bad.find(r=>r.id==='q-move-count').tone,'danger');
  assert.equal(good.find(r=>r.id==='q-stop').result,'기존 문제 해결');
  assert.equal(good.find(r=>r.id==='q-move-count').result,'추가 기능 유지');
  const evidence={at:new Date().toISOString(),method:'실제 Chromium 실행, C1에서 되돌리기 버튼을 의도적으로 제거',
    results:result,review:{C1:bad,C2:good}};
  await mkdir('evidence',{recursive:true});await writeFile('evidence/memora-four-versions.json',JSON.stringify(evidence,null,2));
  console.log('통과 · A/B/C1/C2 실제 동작 및 추가 기능 손실 경고 확인');
} finally {await rm(tmp,{recursive:true,force:true});}
