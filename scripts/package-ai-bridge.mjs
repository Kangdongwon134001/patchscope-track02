import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {zipSync} from 'fflate';
const entries={};
for(const name of ['AI연결시작.cmd','안내.md'])
  entries[name]=new Uint8Array(await readFile('packaging/ai-bridge/'+name));
entries['ai-bridge.mjs']=new Uint8Array(await readFile('runner/ai-bridge.mjs'));
await mkdir('public/runner',{recursive:true});
await writeFile('public/runner/patchscope-ai-bridge.zip',zipSync(entries,{level:9}));
