import {Language} from 'web-tree-sitter';
import {initSyntax} from '../src/core/syntax.ts';
import {analyzeUniversal} from '../src/core/universal.ts';
import {exclusionReason,isText} from '../src/core/import.ts';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import assert from 'node:assert/strict';
const req=createRequire(import.meta.url),cache=new Map();
const provider=async g=>{await initSyntax();if(!cache.has(g))cache.set(g,readFile(req.resolve('tree-sitter-wasms/out/tree-sitter-'+g+'.wasm')).then(b=>Language.load(new Uint8Array(b))));return cache.get(g);};
const git=(repo,args)=>{const r=spawnSync('git',['-C',repo,...args],{encoding:'utf8',maxBuffer:12*1024*1024,timeout:60000});
  if(r.status!==0)throw Error(r.stderr||r.error?.message||'git 실패');return r.stdout;};
async function snapshot(repo,ref,prefix) {
  const commit=git(repo,['rev-parse',ref]).trim();
  const paths=git(repo,['ls-tree','-r','--name-only',commit,'--',prefix]).trim().split(/\r?\n/);
  const files=[],excluded=[];
  for(const p of paths) {
    const reason=exclusionReason(p)||(!isText(p)?'텍스트 형식 아님':'');
    if(reason||files.length>=150){excluded.push({path:p,reason:reason||'시험 파일 수 제한'});continue;}
    const text=git(repo,['show',commit+':'+p]);const bytes=Buffer.byteLength(text);
    if(bytes>2*1024*1024){excluded.push({path:p,reason:'크기 제한'});continue;}
    files.push({path:p,text,bytes,hash:createHash('sha256').update(text).digest('hex')});
  }
  return {id:commit,label:commit.slice(0,12),createdAt:'',origin:'공개 저장소 스냅샷',files,
    inventory:{total:paths.length,excluded}};
}
const specs=[
  ['click','https://github.com/pallets/click','src/click'],
  ['ky','https://github.com/sindresorhus/ky','source']
];
const root=process.env.PATCHSCOPE_PUBLIC_ROOT;if(!root)throw Error('PATCHSCOPE_PUBLIC_ROOT가 필요합니다.');
const results=[];
for(const [name,url,prefix] of specs) {
  const repo=path.join(root,'external-'+name);
  const a=await snapshot(repo,'HEAD~1',prefix),b=await snapshot(repo,'HEAD',prefix);
  const analysis=await analyzeUniversal(a,b,provider);
  assert.ok(analysis.before.analyzed>0&&analysis.after.analyzed>0);
  assert.ok(analysis.features.length>0);
  results.push({name,url,scope:prefix,commits:[a.id,b.id],files:[a.files.length,b.files.length],
    languages:analysis.after.languages,analyzed:analysis.after.analyzed,
    candidateCount:analysis.features.length,categories:Object.fromEntries(['existing','changed','added','removed','moved','review'].map(k=>
      [k,analysis.features.filter(f=>f.category===k).length])),sample:analysis.features.slice(0,8).map(f=>({name:f.name,category:f.category})),
    execution:'외부 코드는 실행하지 않았으며 기능 정상 여부는 확인하지 않음'});
  console.log('통과 · '+name+' · 구문 분석 '+analysis.after.analyzed+'개 · 후보 '+analysis.features.length+'개');
}
const out=process.env.PATCHSCOPE_PUBLIC_RESULT||'evidence/public-source-results.json';
await mkdir(path.dirname(path.resolve(out)),{recursive:true});
await writeFile(out,JSON.stringify({at:new Date().toISOString(),results},null,2));
