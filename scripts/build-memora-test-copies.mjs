import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate';
import {runProject} from '../runner/cli.mjs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';

// These are independent teaching fixtures, not a reconstruction of Memora's development history.
const folder='public/experience/onbit';
const source={before:'tests/fixtures/memora/original-before.zip',partial:folder+'/fixed.zip'};
const scenarios=JSON.parse(await readFile(folder+'/scenarios.json','utf8')).scenarios;
const root=await mkdtemp(path.join(os.tmpdir(),'patchscope-fixture-'));
try{
  for(const [version,archive] of Object.entries(source)){
    const entries=unzipSync(new Uint8Array(await readFile(archive))),js=strFromU8(entries['app.js']);
    const control="${mode==='water'?btn('한 수 되돌리기','undo',game.history.length?'':'disabled'):''}";
    assert.ok(js.includes(control));
    let changed=js.replace(control,'').replace(/  if\(action==='undo' && mode==='water' && game\.history\.length\)\{[\s\S]*?\n  \}\r?\n/,'')
      .replace('game.history.push(b.bottles.map(x=>x.slice()));if(game.history.length>500)game.history.shift();','');
    assert.notEqual(changed,js);assert.ok(!changed.includes("data-action=\"undo\""));
    entries['app.js']=strToU8(changed);
    await writeFile(folder+'/'+version+'.zip',zipSync(entries,{level:6,mtime:new Date('2026-12-23T00:00:00Z')}));
    const dest=path.join(root,version);await mkdir(dest);
    for(const [name,bytes] of Object.entries(entries)){
      const file=path.resolve(dest,name);if(!file.startsWith(dest+path.sep))throw Error('경로 오류');
      await mkdir(path.dirname(file),{recursive:true});await writeFile(file,bytes);
    }
    const applicable=scenarios.filter(s=>!(s.introducedIn==='fault'&&version==='before'));
    const result=await runProject({root:dest,scenarios:applicable,versionId:version,browserPath:process.env.PATCHSCOPE_BROWSER});
    for(const c of result.cases)delete c.screenshot;
    await writeFile(folder+'/'+version+'-result.json',JSON.stringify(result));
    console.log(version,result.cases.map(c=>c.id+':'+c.status).join(' '));
  }
}finally{if(path.dirname(root)===os.tmpdir()&&path.basename(root).startsWith('patchscope-fixture-'))await rm(root,{recursive:true,force:true});}
