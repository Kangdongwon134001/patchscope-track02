import fs from 'node:fs/promises';
import path from 'node:path';
import { runProject } from '../runner/cli.mjs';
const catalog=JSON.parse(await fs.readFile('public/examples/catalog.json','utf8'));
const summary=[];
for(const c of catalog) for(const v of c.versions) {
  const r=await runProject({root:path.resolve('public/examples',c.id,v),scenarios:c.scenarios,versionId:v,
    browserPath:process.env.PATCHSCOPE_BROWSER,repetitions:2});
  const n=c.scenarios.length, mismatches=[];
  for(let i=0;i<n;i++)if(r.cases[i].status!==r.cases[i+n].status)mismatches.push(c.scenarios[i].id);
  summary.push({project:c.id,version:v,scenarios:n,repeat:2,mismatches,durationMs:Math.round(r.durationMs)});
  console.log(c.id+'/'+v+' · 불일치 '+mismatches.length+'개');
}
await fs.writeFile('evidence/verification/repeat.json',JSON.stringify(summary,null,2));
