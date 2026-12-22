import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { zipSync } from 'fflate';
import { makeFile, importFiles, importZip } from '../src/core/import.ts';
import { analyze } from '../src/core/compare.ts';
const t=performance.now(),enc=new TextEncoder(), versions=[];
for(const version of ['before','after']) {
  const files=[];
  for(let i=0;i<1000;i++)files.push(await makeFile('src/file-'+i+'.js',enc.encode('export function f(){return '+(version==='before'?1:2)+';}')));
  files.push(await makeFile('notes.txt',enc.encode((version==='before'?'a':'b').repeat(1_500_000))));
  versions.push({id:version,label:version,origin:'scale',createdAt:new Date().toISOString(),files});
}
const preparationMs=Math.round(performance.now()-t), start=performance.now(), progress=[];
const result=analyze(versions[0],versions[1],n=>progress.push(n));
const analysisMs=Math.round(performance.now()-start);
assert.equal(result.changes.length,1001);assert.equal(result.changes.find(x=>x.path==='notes.txt').limited,true);
await assert.rejects(()=>importFiles(Array.from({length:2501},(_,i)=>new File(['x'],'f'+i+'.txt'))),/제한/);
const oversized=zipSync({'large.txt':new Uint8Array(31*1024*1024)});
await assert.rejects(()=>importZip(new File([oversized],'oversized.zip')),/크기 제한|ZIP을 읽지/);
const data={at:new Date().toISOString(),filesPerVersion:1001,textBytes:1500000,changes:result.changes.length,
  limitedDiff:'notes.txt',preparationMs,analysisMs,progressFinal:progress.at(-1),oversizedArchiveRejected:true,fileCountRejected:true};
await fs.writeFile('evidence/verification/scale.json',JSON.stringify(data,null,2));console.log(data);
