import {Language} from 'web-tree-sitter';
import {initSyntax} from '../src/core/syntax.ts';
import {analyzeUniversal} from '../src/core/universal.ts';
import {fixtureFiles,fixtures} from '../tests/universal-fixtures.ts';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile,mkdtemp} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url), cache=new Map();
const provider=async g=>{await initSyntax();if(!cache.has(g))cache.set(g,readFile(require.resolve('tree-sitter-wasms/out/tree-sitter-'+g+'.wasm')).then(b=>Language.load(new Uint8Array(b))));return cache.get(g);};
const variants=['A','B','C','lost','unfixed','unrelated'];
const expectedRuntime={A:[5,8,null,7],B:[3,8,3,7],C:[5,8,3,7],lost:[5,8,null,7],unfixed:[3,8,3,7],unrelated:[5,8,3,99]};
const root=process.env.PATCHSCOPE_FIXTURE_DIR?path.resolve(process.env.PATCHSCOPE_FIXTURE_DIR):await mkdtemp(path.join(tmpdir(),'patchscope-universal-'));
await mkdir(root,{recursive:true});
const run=(cmd,args,opts={})=>{const r=spawnSync(cmd,args,{encoding:'utf8',timeout:300000,...opts});
  if(r.error||r.status!==0)throw Error(cmd+' '+(r.error?.message??r.stderr??r.status));return r.stdout.trim();};
async function materialize(f,v,rename=false) {
  const dir=path.join(root,f.id,v+(rename?'-renamed':'')), files=fixtureFiles(f,v,rename);await mkdir(dir,{recursive:true});
  for(const [name,text] of Object.entries(files)){const p=path.join(dir,name);await mkdir(path.dirname(p),{recursive:true});await writeFile(p,text);}
  const version={id:v,label:v,createdAt:'',origin:'독립 시험 자료',files:Object.entries(files).map(([path,text])=>({path,text,
    bytes:Buffer.byteLength(text),hash:createHash('sha256').update(text).digest('hex')}))};
  return {dir,files,version};
}
function evaluateJs(f,source) {
  const [a,b,c]=f.names, has=source.includes('function '+c+'(');
  return vm.runInNewContext(source+'\n;['+a+'(4),'+b+'(4),'+(has?c+'(4)':'null')+',formatLabel()]',Object.create(null));
}
async function runtime(f,versions) {
  const actual={};
  if(f.language==='JavaScript')for(const v of variants)actual[v]=Array.from(evaluateJs(f,Object.values(versions[v].files).find(s=>s.includes('function '+f.names[0]+'('))));
  if(f.language==='Python') {
    const script='import runpy,sys,json,os\nnames=json.loads(sys.argv[1]); out={}\nfor v,p in zip(json.loads(sys.argv[2]),sys.argv[3:]):\n d=runpy.run_path(p); out[v]=[d[n](4) if n in d else None for n in names]+[d["format_label"]()]\nprint(json.dumps(out))';
    Object.assign(actual,JSON.parse(run(process.env.PATCHSCOPE_PYTHON||(process.platform==='win32'?'py':'python3'),['-c',script,JSON.stringify(f.names),JSON.stringify(variants),...variants.map(v=>path.join(versions[v].dir,'src',f.path))])));
  }
  if(f.language==='Java') {
    const dir=path.join(root,f.id,'compiled');await mkdir(dir,{recursive:true});
    const classes=variants.map(v=>Object.values(versions[v].files).find(s=>s.includes('public class Engine')).replace('public class Engine','class Engine_'+v)).join('\n');
    const calls=variants.map(v=>{const has=Object.values(versions[v].files).some(s=>s.includes(' '+f.names[2]+'('));
      return 'System.out.println("['+f.names[0]+'".replace("'+f.names[0]+'", String.valueOf(Engine_'+v+'.'+f.names[0]+'(4))) + "," + Engine_'+v+'.'+f.names[1]+'(4) + "," + '+(has?'String.valueOf(Engine_'+v+'.'+f.names[2]+'(4))':'"null"')+' + "," + Engine_'+v+'.formatLabel() + "]");';}).join('\n');
    await writeFile(path.join(dir,'Runner.java'),classes+'\npublic class Runner { public static void main(String[] args) {'+calls+'}}');
    run('javac',['-d',dir,path.join(dir,'Runner.java')]);
    const lines=run('java',['-cp',dir,'Runner']).split(/\r?\n/);variants.forEach((v,i)=>actual[v]=JSON.parse(lines[i]));
  }
  if(f.language==='C++') {
    const dir=path.join(root,f.id,'compiled');await mkdir(dir,{recursive:true});
    const classes=variants.map(v=>'namespace n_'+v+' {\n'+Object.values(versions[v].files).find(s=>s.includes('int '+f.names[0]+'('))+'\n}').join('\n');
    const calls=variants.map(v=>{const has=Object.values(versions[v].files).some(s=>s.includes(' '+f.names[2]+'('));
      return 'printf("[%d,%d,", n_'+v+'::'+f.names[0]+'(4), n_'+v+'::'+f.names[1]+'(4)); '+
        (has?'printf("%d",n_'+v+'::'+f.names[2]+'(4));':'printf("null");')+' printf(",%d]\\n",n_'+v+'::formatLabel());';}).join('\n');
    const src=path.join(dir,'runner.cpp'),exe=path.join(dir,'runner.exe');
    await writeFile(src,'extern "C" int printf(const char*, ...);\n'+classes+'\nint main(){'+calls+'\nreturn 0;}\n');
    const compiler=process.env.PATCHSCOPE_CXX||'g++',zig=/zig(?:\.exe)?$/i.test(compiler);
    run(compiler,[...(zig?['c++']:[]),'-O0',src,'-o',exe,...(zig?['-lc']:[])]);
    const lines=run(exe,[]).split(/\r?\n/);variants.forEach((v,i)=>actual[v]=JSON.parse(lines[i]));
  }
  return actual;
}
function featureName(f,x) {
  if(f.screen)return f.labels.includes(x.name)?x.name:undefined;
  return [...x.before,...x.after].find(l=>f.names.includes(l.symbol))?.symbol;
}
const results=[];
for(const f of fixtures) {
  const versions={};for(const v of variants)versions[v]=await materialize(f,v);
  const runtimeResults=await runtime(f,versions);
  for(const v of variants)assert.deepEqual(runtimeResults[v],expectedRuntime[v],f.id+' '+v+' 실행');
  const pair=async(x,y)=>analyzeUniversal(versions[x].version,versions[y].version,provider);
  const ab=await pair('A','B'),bc=await pair('B','C'),lost=await pair('B','lost'),unfixed=await pair('B','unfixed'),unrelated=await pair('C','unrelated');
  const expected=f.screen?f.labels:f.names;
  const found=ab.features.map(x=>featureName(f,x)??x.name),matched=expected.filter(n=>found.includes(n));
  const falsePositive=found.filter(n=>!expected.includes(n)),missing=expected.filter(n=>!found.includes(n));
  const changed=ab.features.filter(x=>x.category==='changed').map(x=>featureName(f,x)??x.name);
  const added=ab.features.filter(x=>x.category==='added').map(x=>featureName(f,x)??x.name);
  const removed=lost.features.filter(x=>x.category==='removed').map(x=>featureName(f,x)??x.name);
  const unrelatedSymbols=unrelated.symbols.filter(s=>s.kind==='changed').map(s=>s.name);
  assert.equal(missing.length,0,f.id+' 누락');assert.equal(falsePositive.length,0,f.id+' 오추천');
  assert.ok(changed.includes(expected[0]),f.id+' 변경');assert.ok(added.includes(expected[2]),f.id+' 추가');
  assert.ok(removed.includes(expected[2]),f.id+' 삭제');assert.equal(unfixed.symbols.filter(s=>s.kind==='changed').length,0);
  assert.ok(unrelatedSymbols.some(s=>/format/i.test(s)),f.id+' 무관 변경');
  const rename=await materialize(f,'B',true),renamed=await analyzeUniversal(versions.A.version,rename.version,provider);
  results.push({id:f.id,language:f.language,files:versions.A.version.files.length,analyzed:ab.after.analyzed,
    expected,found,matched,missing,falsePositive,changed,added,removed,unrelatedSymbols,
    renamed:{moved:renamed.features.filter(x=>x.category==='moved').length,matched:renamed.features.filter(x=>x.present.before&&x.present.after).length},
    runtime:runtimeResults,checks:{fixed:runtimeResults.C[0]===5&&runtimeResults.C[2]===3,
      lostDetected:runtimeResults.lost[2]===null,unfixedDetected:runtimeResults.unfixed[0]!==5,
      unrelatedDetected:runtimeResults.unrelated[3]!==7,staticFixChange:bc.symbols.some(s=>s.kind==='changed')}});
  console.log('통과 · '+f.id+' · '+f.language+' · 후보 '+matched.length+'/'+expected.length);
}
const out=process.env.PATCHSCOPE_RESULT||'evidence/universal-results.json';
await mkdir(path.dirname(path.resolve(out)),{recursive:true});
await writeFile(out,JSON.stringify({at:new Date().toISOString(),source:'독립 제작한 시험 프로젝트, 실제 소스와 실행 결과',results},null,2));
console.log('결과 · '+out);
