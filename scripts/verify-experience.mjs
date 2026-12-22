import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {unzipSync} from 'fflate';
import {chromium} from 'playwright';
import {runProject, staticServer} from '../runner/cli.mjs';

// Run only the bundled, reviewed examples. Uploaded user files are never executed here.
const base=path.resolve('public/experience'), catalog=JSON.parse(await fs.readFile(path.join(base,'catalog.json'),'utf8'));
const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'patchscope-examples-'));
const executablePath=process.env.PATCHSCOPE_BROWSER;
try {
  for(const item of catalog.filter(x=>!process.argv[2]||x.id===process.argv[2])) {
    const folder=path.join(base,item.id), {scenarios}=JSON.parse(await fs.readFile(path.join(folder,'scenarios.json'),'utf8'));
    const expected=JSON.parse(await fs.readFile(path.join(folder,'expected.json'),'utf8')).versions;
    for(const version of (item.id==='onbit'?['before','fault','fixed','partial']:['before','fault','fixed'])) {
      const root=path.join(scratch,item.id,version);await fs.mkdir(root,{recursive:true});
      const files=unzipSync(new Uint8Array(await fs.readFile(path.join(folder,version+'.zip'))));
      for(const [name,bytes] of Object.entries(files)) {
        const target=path.resolve(root,name);if(!target.startsWith(root+path.sep))throw Error('잘못된 예시 경로');
        await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);
      }
      const applicable=scenarios.filter(s=>!(s.introducedIn==='fault'&&version==='before'));
      const result=await runProject({root,scenarios:applicable,versionId:version,browserPath:executablePath});
      for(const c of result.cases)delete c.screenshot;
      await fs.writeFile(path.join(folder,version+'-result.json'),JSON.stringify(result));
      for(const c of result.cases)if(c.status!==expected[version]?.[c.id])throw Error(item.id+'/'+version+'/'+c.id+' 기대와 실제 결과가 다릅니다.');
      for(const s of scenarios.filter(s=>!applicable.includes(s)))if(expected[version]?.[s.id]!=='not-applicable')
        throw Error(item.id+'/'+version+'/'+s.id+' 추가 전 조건이 다릅니다.');
      console.log(item.id,version,result.cases.map(c=>c.id+':'+c.status).join(' '));
      if(version==='before') {
        const server=await staticServer(root), browser=await chromium.launch({headless:true,chromiumSandbox:true,...(executablePath?{executablePath}:{})});
        try {
          const page=await browser.newPage({viewport:{width:1000,height:600},deviceScaleFactor:1});
          await page.goto(server.origin,{waitUntil:'networkidle'});await page.screenshot({path:path.join(folder,'cover.png'),animations:'disabled'});
        } finally {await browser.close();await server.close();}
      }
    }
  }
} finally {await fs.rm(scratch,{recursive:true,force:true});}
