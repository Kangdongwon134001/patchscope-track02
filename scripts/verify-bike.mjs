import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {Language} from 'web-tree-sitter';
import {initSyntax} from '../src/core/syntax.ts';
import {analyzeUniversal} from '../src/core/universal.ts';
import {analyze} from '../src/core/compare.ts';
import {manualCandidates} from '../src/core/code-evidence.ts';
import {makeFixRequest} from '../src/core/requests.ts';
import {newBundle} from '../src/core/contracts.ts';
import {structuralWarnings} from '../src/core/review-plan.ts';
import assert from 'node:assert/strict';

const require=createRequire(import.meta.url),cache=new Map();
const provider=async g=>{await initSyntax();if(!cache.has(g))cache.set(g,readFile(require.resolve('tree-sitter-wasms/out/tree-sitter-'+g+'.wasm')).then(b=>Language.load(new Uint8Array(b))));return cache.get(g);};
const versions={},runtime={};
const python=process.env.PATCHSCOPE_PYTHON??(process.platform==='win32'?'py':'python3');
for(const v of ['A','B','C1','C2']){
  const file='tests/acceptance-projects/bike-rental/'+v+'/rental.py',text=await readFile(file,'utf8');
  versions[v]={id:v,label:v,createdAt:'',origin:'독립 시험',files:[{path:'rental.py',text,bytes:Buffer.byteLength(text),hash:createHash('sha256').update(text).digest('hex')}]};
  const code='import runpy,sys,json,io,contextlib; d=runpy.run_path(sys.argv[1]); s=io.StringIO();\nwith contextlib.redirect_stdout(s): d["print_receipt"](2)\nprint(json.dumps({"fee":d["calculate_bike_fee"](2),"receipt":s.getvalue().strip(),"discount":d["apply_member_discount"](2400) if "apply_member_discount" in d else None}))';
  const r=spawnSync(python,['-c',code,file],{encoding:'utf8',timeout:10000,windowsHide:true});
  if(r.error||r.status!==0)throw Error(r.error?.message??r.stderr);runtime[v]=JSON.parse(r.stdout);
}
assert.deepEqual(Object.values(runtime).map(r=>r.fee),[2400,1202,2400,2400]);
assert.deepEqual(Object.values(runtime).map(r=>r.discount),[null,2160,null,2160]);
const ab=await analyzeUniversal(versions.A,versions.B,provider,'자전거 대여료 시험'),
  bad=await analyzeUniversal(versions.B,versions.C1,provider),good=await analyzeUniversal(versions.B,versions.C2,provider);
const feature=(symbol)=>ab.features.find(f=>f.after.some(l=>l.symbol===symbol)&&f.after[0]?.symbol===symbol);
assert.equal(feature('calculate_bike_fee')?.category,'changed');assert.equal(feature('calculate_bike_fee')?.name,'자전거 대여료 계산');
assert.equal(feature('print_receipt')?.category,'affected');assert.equal(feature('print_receipt')?.name,'영수증 출력');
assert.equal(feature('apply_member_discount')?.category,'added');assert.equal(feature('apply_member_discount')?.name,'회원 할인 적용');
const bundle=newBundle('자전거 대여료 시험');bundle.versions=Object.values(versions);
const warnings=structuralWarnings(bundle,'A','B',ab,bad),clean=structuralWarnings(bundle,'A','B',ab,good);
assert.ok(warnings.some(w=>w.name==='회원 할인 적용'&&w.required));assert.equal(clean.length,0);
const analysis=analyze(versions.A,versions.B);analysis.universal=ab;
const issue={id:'bike',before:'A',after:'B',feature:'자전거 대여료 계산',expected:'2시간 대여 시 2,400원',actual:'2시간 대여 시 1,202원',
  steps:['대여 시간을 2시간으로 입력합니다.','영수증을 출력합니다.','계산된 대여료를 확인합니다.'],at:''};
const candidates=manualCandidates(issue,analysis,versions.B,versions.A);
assert.equal(candidates[0]?.path,'rental.py');assert.equal(candidates[0]?.line,2);assert.match(candidates[0]?.reason??'',/곱셈.*덧셈/);assert.match(candidates[0]?.reason??'',/변경 전 2,400, 변경 후 1,202/);
bundle.featureReviews['A|B']=ab.features.filter(f=>['영수증 출력','회원 할인 적용'].includes(f.name)).map(f=>({...f,role:'keep',confirmed:true,excluded:false,manual:false}));
const prompt=makeFixRequest(bundle,'A','B',[{key:'manual:bike',title:issue.feature,kind:'manual',priority:'medium',file:candidates[0].path,line:2,
  state:'new',evidence:'사용자 입력',manual:issue,candidates}],true,analysis);
assert.match(prompt,/return hours \* 1200/);assert.match(prompt,/return hours \+ 1200/);assert.match(prompt,/회원 할인 적용/);
assert.deepEqual([...prompt.matchAll(/^\[([^\]]+)\]$/gm)].map(m=>m[1]),['작업 목적','프로그램 정보','발생한 문제','확인된 변경 사항','수정 요청','유지할 기존 기능','새롭게 추가한 기능','수정 후 확인 사항','결과 반환 방법']);
await mkdir('evidence',{recursive:true});await writeFile('evidence/bike-verification.json',JSON.stringify({at:new Date().toISOString(),runtime,
  features:ab.features.map(({name,category,description})=>({name,category,description})),candidates,warnings,clean,prompt},null,2));
console.log('통과 · Python 실행, 기능 직접·간접 변경, 코드 근거, C-1 누락 및 C-2 유지');
