import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { runProject, staticServer } from '../runner/cli.mjs';
import { compareRuns } from '../src/core/results.ts';
import { chromium } from 'playwright';
const catalog=JSON.parse(await fs.readFile('public/examples/catalog.json','utf8'));
const out='evidence/verification';
await fs.mkdir(out,{recursive:true});
const browserPath=process.env.PATCHSCOPE_BROWSER;
const summary={at:new Date().toISOString(),platform:process.platform,node:process.version,projects:[],sdk:{}};
for(const item of catalog) {
  const runs=[];
  for(const ver of item.versions) {
    const root=path.resolve('public/examples',item.id,ver);
    console.log('실행 중 · '+item.id+'/'+ver);
    const result=await runProject({root,scenarios:item.scenarios,versionId:ver,browserPath});
    runs.push(result);
    // Keep one shared screenshot per project for visual review. Every case retains its logs.
    const imageId=item.id==='quiz'?'q-mobile':item.id==='tasks'?'t-clear':'c-zero';
    for(const c of result.cases) if(c.id!==imageId) delete c.screenshot;
    await fs.writeFile('public/examples/'+item.id+'/'+ver+'-result.json',JSON.stringify(result));
    await fs.writeFile(out+'/'+item.id+'-'+ver+'.json',JSON.stringify(result,null,2));
    await fs.writeFile(out+'/'+item.id+'-scenarios.json',JSON.stringify({schema:1,scenarios:item.scenarios},null,2));
  }
  const verdicts=compareRuns(runs[0],runs[1]), detected=verdicts.filter(c=>c.verdict==='regression').map(c=>c.id);
  const expected=new Set(item.seeded), got=new Set(detected);
  const truePositive=detected.filter(x=>expected.has(x)).length, falsePositive=detected.filter(x=>!expected.has(x)).length;
  const falseNegative=[...expected].filter(x=>!got.has(x)).length;
  const entry={id:item.id,scenarios:item.scenarios.length,expected:[...expected],detected, truePositive,falsePositive,falseNegative,
    baselineFailures:runs[0].cases.filter(c=>c.status!=='pass').map(c=>c.id),
    updateFailures:runs[1].cases.filter(c=>c.status!=='pass').map(c=>c.id),
    durationMs:runs.map(r=>Math.round(r.durationMs))};
  summary.projects.push(entry); console.log(JSON.stringify(entry));
}
// Exercise the SDK in the real quiz copy through browser interactions.
const server=await staticServer(path.resolve('public/examples/quiz/after'));
let browser;
try {
  browser=await chromium.launch({headless:true,chromiumSandbox:true,...(browserPath?{executablePath:browserPath}:{})});
  const page=await browser.newPage();
  await page.goto(server.origin+'/?trace=automated');
  await page.locator('[data-action="start"]').click();
  await page.locator('[data-action="bottle"][data-index="0"]').click();
  await page.locator('[data-action="stop"]').click();
  const trace=await page.evaluate(()=>JSON.parse(globalThis.PatchScope.exportJSON()));
  summary.sdk={events:trace.events.length,source:trace.events[0]?.source,types:trace.events.map(e=>e.event)};
  await fs.writeFile(out+'/quiz-sdk-trace.json',JSON.stringify(trace,null,2));
} finally {if(browser) await browser.close();await server.close();}
const tp=summary.projects.reduce((a,p)=>a+p.truePositive,0),fp=summary.projects.reduce((a,p)=>a+p.falsePositive,0),fn=summary.projects.reduce((a,p)=>a+p.falseNegative,0);
const normal=summary.projects.reduce((a,p)=>a+p.scenarios-p.expected.length,0);
summary.totals={scenarios:summary.projects.reduce((a,p)=>a+p.scenarios,0),truePositive:tp,falsePositive:fp,falseNegative:fn,
  detectionRate:tp+fn?tp/(tp+fn):null,falsePositiveRate:normal?fp/normal:null,normalCases:normal};
await fs.writeFile(out+'/summary.json',JSON.stringify(summary,null,2));
console.log('합계 '+JSON.stringify(summary.totals));
