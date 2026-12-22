import fs from 'node:fs/promises';
import path from 'node:path';
import {zipSync} from 'fflate';

const base='packaging/local-runner';
const paths=['runner/bridge.mjs','runner/cli.mjs','runner/record.mjs','src/core/contracts.ts'];
const entries={};
for(const name of paths)entries[name]=new Uint8Array(await fs.readFile(name));
for(const name of ['package.json','package-lock.json','README.md'])
  entries[name]=new Uint8Array(await fs.readFile(path.join(base,name)));
await fs.mkdir('public/runner',{recursive:true});
await fs.writeFile('public/runner/patchscope-local-runner.zip',zipSync(entries,{level:9}));
