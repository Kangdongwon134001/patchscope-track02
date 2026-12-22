import {readFile,readdir,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {Language} from 'web-tree-sitter';
import {initSyntax} from '../src/core/syntax.ts';
import {analyzeUniversal} from '../src/core/universal.ts';
import {analyze} from '../src/core/compare.ts';
import {newBundle} from '../src/core/contracts.ts';
import {structuralWarnings} from '../src/core/review-plan.ts';
import {manualCandidates} from '../src/core/code-evidence.ts';
import {makeFixRequest} from '../src/core/requests.ts';
const require=createRequire(import.meta.url), grammars=new Map();
const provider=async g=>{await initSyntax();if(!grammars.has(g))grammars.set(g,
  readFile(require.resolve('tree-sitter-wasms/out/tree-sitter-'+g+'.wasm')).then(b=>Language.load(new Uint8Array(b))));return grammars.get(g);};
const oracle=JSON.parse(await readFile('tests/acceptance-oracle.json','utf8'));
const versions=['A','B','C1','C2'], root=await mkdtemp(path.join(tmpdir(),'patchscope-acceptance-'));
const run=(exe,args)=>{const r=spawnSync(exe,args,{encoding:'utf8',timeout:120000,windowsHide:true});
  if(r.error||r.status!==0)throw Error(exe+': '+(r.error?.message??r.stderr??r.status));return r.stdout.trim();};
const data=[];
try {
  for(const app of oracle.projects) {
    const dirs=Object.fromEntries(versions.map(v=>[v,path.resolve('tests/acceptance-projects',app.id,v)]));
    const loaded={};
    for(const v of versions) {
      const files=[];for(const name of await readdir(dirs[v])) {
        const text=await readFile(path.join(dirs[v],name),'utf8');files.push({path:name,text,bytes:Buffer.byteLength(text),
          hash:createHash('sha256').update(text).digest('hex')});
      }
      loaded[v]={id:v,label:v,createdAt:'',origin:'독립 시험',files};
    }
    const runtime={};
    for(const v of versions) {
      const file=path.join(dirs[v],app.file), out=path.join(root,app.id,v);await mkdir(out,{recursive:true});
      if(app.language==='Java')run(process.env.PATCHSCOPE_JAVAC??'javac',['-d',out,file]);
      const binary=path.join(out,process.platform==='win32'?'inventory.exe':'inventory');
      if(app.language==='C') {
        const cc=process.env.PATCHSCOPE_CC??(process.platform==='win32'?'gcc':'cc');
        run(cc,[...(process.env.PATCHSCOPE_CC_MODE==='zig'?['cc']:[]),file,'-o',binary]);
      }
      const values=[];
      for(const [name,args] of app.cases) {
        let value;
        if(app.language==='JavaScript') {
          const src=loaded[v].files.find(f=>f.path===app.file).text;
          value=vm.runInNewContext(src+'\n;typeof '+name+' === "function" ? '+name+'('+args.join(',')+') : null',Object.create(null),{timeout:1000});
        } else if(app.language==='Python') {
          const code='import runpy,sys,json; d=runpy.run_path(sys.argv[1]); f=d.get(sys.argv[2]); print(json.dumps(f(*map(int,sys.argv[3:])) if f else None))';
          value=JSON.parse(run(process.env.PATCHSCOPE_PYTHON??(process.platform==='win32'?'py':'python3'),['-c',code,file,name,...args.map(String)]));
        } else if(app.language==='Java')value=JSON.parse(run(process.env.PATCHSCOPE_JAVA??'java',['-cp',out,path.parse(app.file).name,name,...args.map(String)]));
        else value=JSON.parse(run(binary,[name,...args.map(String)]));
        values.push(value);
      }
      runtime[v]=values;
    }
    for(const [i,[name,,expected]] of app.cases.entries())assert.deepEqual(versions.map(v=>runtime[v][i]),expected,app.id+' '+name+' 실행값');
    // Only source versions enter the analyzer. The oracle is used exclusively by this test.
    const ab=await analyzeUniversal(loaded.A,loaded.B,provider),bad=await analyzeUniversal(loaded.B,loaded.C1,provider),good=await analyzeUniversal(loaded.B,loaded.C2,provider);
    assert.ok(ab.after.languages.includes(app.language),app.id+' 언어');
    const names=new Set(ab.features.flatMap(f=>[...f.before,...f.after].map(l=>l.symbol).filter(Boolean)));
    for(const [name] of app.cases)assert.ok(names.has(name),app.id+' 기능 근거 '+name);
    const added=app.cases[2][0], lost=structuralWarnings(newBundle(app.id),'A','B',ab,bad), kept=structuralWarnings(newBundle(app.id),'A','B',ab,good);
    const addedFeature=ab.features.find(f=>f.present.after&&f.after.some(l=>l.symbol===added));
    assert.ok(addedFeature,app.id+' 추가 기능');
    assert.ok(lost.some(w=>w.name===addedFeature.name),app.id+' C1 기능 근거 손실');
    assert.ok(!kept.some(w=>w.name===addedFeature.name),app.id+' C2 유지');
    const bundle=newBundle(app.id);bundle.versions=versions.map(v=>loaded[v]);
    const analysis=analyze(loaded.A,loaded.B);analysis.universal=ab;
    const issue={id:'manual',before:'A',after:'B',feature:app.cases[0][0],expected:'정상 값으로 돌아갑니다.',
      actual:'업데이트 이후 잘못된 값이 반환됩니다.',steps:['입력 후 실행'],at:new Date().toISOString()};
    const candidates=manualCandidates(issue,analysis,loaded.B,loaded.A);
    assert.ok(candidates.some(c=>c.path===app.file),app.id+' 문제 코드 후보');
    const prompt=makeFixRequest(bundle,'A','B',[{key:'manual:manual',title:issue.feature,kind:'manual',priority:'medium',
      file:candidates[0].path,line:candidates[0].line,state:'new',evidence:'직접 입력',manual:issue,candidates}],true,analysis);
    assert.ok(prompt.includes(app.id)&&prompt.includes(issue.feature)&&prompt.includes(app.file),app.id+' 요청서 근거');
    const expectedNames=app.cases.map(c=>c[0]);
    const rootNames=[...new Set(ab.features.map(f=>f.after[0]?.symbol).filter(Boolean))];
    data.push({id:app.id,language:app.language,registered:true,executed:true,files:loaded.B.files.length,runtime,
      featureCount:ab.features.length,extracted:[...names],missingCodeEvidence:lost,goodWarnings:kept,
      expectedFeatures:expectedNames,missingFeatures:expectedNames.filter(n=>!names.has(n)),
      otherCandidates:rootNames.filter(n=>!expectedNames.includes(n)),
      expectedLocation:app.file,recommendedLocation:candidates[0]?candidates[0].path+':'+candidates[0].line:null,
      request:prompt,retentionMentioned:prompt.includes(added)||ab.features.some(f=>f.name&&prompt.includes(f.name)),
      candidates:candidates.slice(0,3).map(({path,line,reason})=>({path,line,reason}))});
    console.log('통과 · '+app.id+' · '+app.language);
  }
  await mkdir('evidence',{recursive:true});await writeFile('evidence/acceptance-projects.json',JSON.stringify({
    at:new Date().toISOString(),method:'실제 언어 실행과 별도 정답 비교, 코드 근거 비교',projects:data},null,2));
} finally {
  if(path.dirname(root)!==tmpdir()||!path.basename(root).startsWith('patchscope-acceptance-'))throw Error('임시 경로 확인 실패');
  await rm(root,{recursive:true,force:true});
}
