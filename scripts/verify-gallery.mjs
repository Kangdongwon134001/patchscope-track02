import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {Language} from 'web-tree-sitter';
import assert from 'node:assert/strict';
import {initSyntax} from '../src/core/syntax.ts';
import {analyzeUniversal} from '../src/core/universal.ts';
import {analyze} from '../src/core/compare.ts';
import {manualCandidates} from '../src/core/code-evidence.ts';
import {newBundle} from '../src/core/contracts.ts';
import {structuralWarnings} from '../src/core/review-plan.ts';
const require=createRequire(import.meta.url),cache=new Map();
const provider=async g=>{await initSyntax();if(!cache.has(g))cache.set(g,readFile(require.resolve('tree-sitter-wasms/out/tree-sitter-'+g+'.wasm')).then(b=>Language.load(new Uint8Array(b))));return cache.get(g);};
const versions={},runtime={},python=process.env.PATCHSCOPE_PYTHON??(process.platform==='win32'?'py':'python3');
for(const v of ['A','B','C1','C2']) {
  const file='tests/acceptance-projects/gallery-capacity/'+v+'/gallery.py',text=await readFile(file,'utf8');
  versions[v]={id:v,label:v,createdAt:'',origin:'독립 시험',files:[{path:'gallery.py',text,bytes:Buffer.byteLength(text),hash:createHash('sha256').update(text).digest('hex')}]};
  const code='import runpy,sys,json; d=runpy.run_path(sys.argv[1]); print(json.dumps({"remaining":d["remaining_capacity"](20,7),"enter_full":d["can_enter"](20,20),"waitlist":d["needs_waitlist"](20,20) if "needs_waitlist" in d else None}))';
  const r=spawnSync(python,['-c',code,file],{encoding:'utf8',timeout:10000,windowsHide:true});
  if(r.error||r.status!==0)throw Error(r.error?.message??r.stderr);runtime[v]=JSON.parse(r.stdout);
}
assert.deepEqual(Object.values(runtime).map(x=>x.remaining),[13,27,13,13]);
assert.deepEqual(Object.values(runtime).map(x=>x.enter_full),[false,true,false,false]);
assert.deepEqual(Object.values(runtime).map(x=>x.waitlist),[null,true,null,true]);
const ab=await analyzeUniversal(versions.A,versions.B,provider),bc1=await analyzeUniversal(versions.B,versions.C1,provider),bc2=await analyzeUniversal(versions.B,versions.C2,provider);
const feature=s=>ab.features.find(f=>f.after[0]?.symbol===s);
assert.equal(feature('remaining_capacity')?.name,'남은 입장 인원 계산');
assert.equal(feature('can_enter')?.name,'입장 가능 여부 확인');
assert.equal(feature('needs_waitlist')?.name,'대기 명단 필요 여부 확인');
const issue={id:'gallery',before:'A',after:'B',feature:'남은 입장 인원 계산',featureId:feature('remaining_capacity').id,part:'잔여 인원',
  expected:'정원 20명에 7명이 입장하면 13명이 남아야 한다.',actual:'남은 인원이 27명으로 표시된다.',
  steps:['정원 20명 설정','7명 입장','남은 자리 확인'],at:''};
const analysis=analyze(versions.A,versions.B);analysis.universal=ab;
const candidates=manualCandidates(issue,analysis,versions.B,versions.A);
assert.equal(candidates[0]?.path,'gallery.py');assert.equal(candidates[0]?.line,2);
assert.match(candidates[0]?.change?.explanation??'',/변경 전 13, 변경 후 27/);
const ambiguous=manualCandidates({...issue,expected:'정원 20명 또는 정원 30명일 때 확인',steps:[],actual:'확인 필요'},analysis,versions.B,versions.A);
assert.doesNotMatch(ambiguous[0]?.change?.explanation??'',/수식에 대입하면/);
const bundle=newBundle('전시관 입장');bundle.versions=Object.values(versions);
const warnings=structuralWarnings(bundle,'A','B',ab,bc1),clean=structuralWarnings(bundle,'A','B',ab,bc2);
assert.ok(warnings.some(w=>w.name==='대기 명단 필요 여부 확인'));assert.equal(clean.length,0);
await mkdir('evidence',{recursive:true});await writeFile('evidence/gallery-verification.json',JSON.stringify({at:new Date().toISOString(),runtime,
  features:ab.features.map(({name,category})=>({name,category})),candidates,warnings,clean},null,2));
console.log('통과 · 전시관 Python 실행, 코드 근거, 모호한 입력 및 누락 검사');
