import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { makeFile } from '../src/core/import.ts';
import { analyze } from '../src/core/compare.ts';
import { metrics, makeDemoEvents } from '../src/core/results.ts';
import { newBundle } from '../src/core/contracts.ts';
import { makeReport } from '../src/core/report.ts';
const catalog=JSON.parse(await fs.readFile('public/examples/catalog.json','utf8'));
function measure(fn,n=5) {
  const ms=[];let value;
  for(let i=0;i<n;i++){const t=performance.now();value=fn();ms.push(+(performance.now()-t).toFixed(2));}
  return {ms,median:[...ms].sort((a,b)=>a-b)[Math.floor(ms.length/2)],value};
}
const result={at:new Date().toISOString(),environment:{node:process.version,platform:os.platform(),cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length,memoryGiB:+(os.totalmem()/2**30).toFixed(1)},projects:[]};
for(const c of catalog) {
  const versions=[];
  for(const label of c.versions) {
    const files=[];
    for(const f of c.files[label]) {
      if(f.bytes>30*1024*1024)continue;
      const data=await fs.readFile(path.join('public/examples',c.id,label,f.path));
      files.push(await makeFile(f.path,data));
    }
    versions.push({id:label,label,origin:'benchmark',createdAt:new Date().toISOString(),files});
  }
  const m=measure(()=>analyze(versions[0],versions[1]));
  const bundle=newBundle(c.name);bundle.versions=versions;bundle.scenarios=c.scenarios;
  bundle.runs=await Promise.all(c.versions.map(async label=>{
    const run=JSON.parse(await fs.readFile(path.join('public/examples',c.id,label+'-result.json'),'utf8'));
    return {...run,versionId:label};
  }));
  const report=measure(()=>makeReport(bundle,versions[0].id,versions[1].id,m.value));
  result.projects.push({id:c.id,files:versions.map(v=>v.files.length),bytes:versions.map(v=>v.files.reduce((n,f)=>n+f.bytes,0)),
    analysisMs:m.ms,analysisMedianMs:m.median,changes:m.value.changes.length,reportMs:report.ms,reportMedianMs:report.median});
}
const events=[...makeDemoEvents('bench','v1',1250,0),...makeDemoEvents('bench','v2',1250,0)];
const timing=measure(()=>[metrics(events.filter(e=>e.version==='v1')),metrics(events.filter(e=>e.version==='v2'))]);
result.events={count:events.length,analysisMs:timing.ms,medianMs:timing.median,sessions:timing.value.map(x=>x.sessions)};
const files=await fs.readdir('dist/assets');
result.buildAssets=await Promise.all(files.filter(f=>!f.endsWith('.map')).map(async name=>({name,bytes:(await fs.stat('dist/assets/'+name)).size})));
result.humanWork='미측정. 수동 측정 기능에 동일 범위의 실측값을 기록할 수 있음.';
await fs.mkdir('evidence/verification',{recursive:true});
await fs.writeFile('evidence/verification/benchmark.json',JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));
