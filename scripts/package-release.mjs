import {zipSync} from 'fflate';
import {readdir,readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const out=path.resolve(process.env.PATCHSCOPE_PACKAGE||'artifacts/PatchScope.zip'),entries={};
async function add(source,dest) {
  const info=await readdir(source,{withFileTypes:true});
  for(const e of info) {
    if(['node_modules','.git','dist','artifacts','screens'].includes(e.name)||e.name.endsWith('.log')||e.name.endsWith('.map'))continue;
    const from=path.join(source,e.name),to=dest+'/'+e.name;
    if(e.isDirectory())await add(from,to);else if(e.isFile())entries[to]=new Uint8Array(await readFile(from));
  }
}
async function file(from,to){entries[to]=new Uint8Array(await readFile(from));}
// The production build is served without installing dependencies.
async function dist(dir,prefix){for(const e of await readdir(dir,{withFileTypes:true})){
  if(e.name.endsWith('.map'))continue;const f=path.join(dir,e.name),d=prefix+'/'+e.name;
  if(e.isDirectory())await dist(f,d);else if(e.isFile())await file(f,d);
}}
await dist('dist','dist');
for(const dir of ['src','public','runner','tests','scripts','packaging'])await add(dir,'source/'+dir);
for(const name of ['package.json','package-lock.json','tsconfig.json','vite.config.ts','index.html','README.md','LIMITATIONS.md','THIRD_PARTY_LICENSES.md'])
  await file(name,'source/'+name);
for(const name of ['serve.mjs','실행하기.cmd','로컬검사준비.cmd','패키지안내.md'])await file('packaging/'+name,name);
await mkdir(path.dirname(out),{recursive:true});await writeFile(out,zipSync(entries,{level:6}));
console.log('패키지 · '+out+' · '+Object.keys(entries).length+'개 파일');
