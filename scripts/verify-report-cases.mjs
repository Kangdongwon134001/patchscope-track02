import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {Language} from 'web-tree-sitter';
import {initSyntax} from '../src/core/syntax.ts';
import {analyzeUniversal} from '../src/core/universal.ts';
import {analyze} from '../src/core/compare.ts';
import {newBundle} from '../src/core/contracts.ts';
import {importZip} from '../src/core/import.ts';
import {issuesFor} from '../src/core/issues.ts';
import {makeFixRequest} from '../src/core/requests.ts';
import {fixtureFiles,fixtures} from '../tests/universal-fixtures.ts';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),cache=new Map();
const syntax=async g=>{await initSyntax();if(!cache.has(g))cache.set(g,readFile(require.resolve('tree-sitter-wasms/out/tree-sitter-'+g+'.wasm')).then(b=>Language.load(new Uint8Array(b))));return cache.get(g);};
const out=[];
await mkdir('evidence',{recursive:true});
for(const item of [
  {name:'Memora',id:'onbit',problem:'그만하기',source:'example'},
  {name:'일정 메모',id:'tasks',problem:'완료 항목 삭제',source:'example'},
  {name:'쇼핑몰 시험본',fixture:fixtures[0],problem:'결제 금액 계산',source:'independent'},
  {name:'Python 시험본',fixture:fixtures[3],problem:'전체 금액 계산',source:'independent'}
]) {
  const bundle=newBundle(item.name);
  for(const [i,tag] of ['A','B','C'].entries()) {
    let files;
    if(item.source==='example') {
      const v=['before','fault','fixed'][i],bytes=await readFile('public/experience/'+item.id+'/'+v+'.zip');
      files=await importZip(new File([bytes],v+'.zip'));
    } else files=Object.entries(fixtureFiles(item.fixture,tag)).map(([path,text])=>({
      path,text,bytes:Buffer.byteLength(text),hash:createHash('sha256').update(text).digest('hex')}));
    bundle.versions.push({id:tag,label:tag,createdAt:'',origin:'시험 자료',files});
  }
  const [a,b,c]=bundle.versions,analysis=analyze(a,b);
  analysis.universal=await analyzeUniversal(a,b,syntax,item.name);
  bundle.manualIssues.push({id:'issue',before:'A',after:'B',feature:item.problem,
    expected:item.id==='onbit'?'그만하기를 누르면 시작 화면으로 돌아간다.':'기대 동작 유지',
    actual:item.id==='onbit'?'그만하기를 눌러도 시작 화면으로 돌아가지 않는다.':'시험용 오류 현상',
    steps:item.id==='onbit'?['물병 정렬 시작','그만하기 선택']:['기능 실행','결과 확인'],at:''});
  if(item.id==='onbit')bundle.featureReviews['A|B']=[{id:'keep',name:'옮긴 횟수 표시와 되돌리기',
    description:'',category:'added',role:'keep',confirmed:true,excluded:false,manual:true}];
  const issues=issuesFor(bundle,'A','B',analysis).filter(i=>i.kind==='manual');
  assert.equal(issues.length,1);
  if(item.id==='onbit')assert.equal(issues[0].file,'test-fault.js','그만하기 동작을 막는 변경 코드 우선 확인');
  const request=makeFixRequest(bundle,'A','B',issues,false,analysis);
  assert.ok(request.includes(item.name)&&request.includes(item.problem)&&request.includes('[유지해야 하는 기능]'));
  if(item.id==='onbit')await writeFile('evidence/report-request-example.txt',request);
  const bc=await analyzeUniversal(b,c,syntax,item.name);
  out.push({name:item.name,source:item.source,features:analysis.universal.features.map(f=>({name:f.name,category:f.category})),
    changedFiles:analysis.changes.length,codeCandidate:issues[0].file||null,requestGenerated:true,
    recheckChangedFiles:bc.symbols.length});
  console.log('통과 · '+item.name+' · 기능 후보 '+analysis.universal.features.length+'개');
}
await writeFile('evidence/report-cases.json',JSON.stringify({at:new Date().toISOString(),results:out},null,2));
