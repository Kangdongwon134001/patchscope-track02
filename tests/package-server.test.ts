import {test, expect} from 'vitest';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, mkdir, copyFile, writeFile, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('실행 패키지는 사용 중인 포트를 피하고 실제 주소를 표시한다', async () => {
  const root=await mkdtemp(path.join(os.tmpdir(),'patchscope-package-'));
  const occupied=createServer();
  let child: ReturnType<typeof spawn> | undefined;
  try {
    await mkdir(path.join(root,'dist'));
    await copyFile('packaging/serve.mjs',path.join(root,'serve.mjs'));
    await writeFile(path.join(root,'dist','index.html'),'<h1>PatchScope</h1>');
    occupied.listen(0,'127.0.0.1');await once(occupied,'listening');
    const address=occupied.address();
    if(!address||typeof address==='string')throw Error('포트를 할당하지 못했습니다.');
    child=spawn(process.execPath,['serve.mjs'],{cwd:root,
      env:{...process.env,PATCHSCOPE_PORT:String(address.port)},stdio:['ignore','pipe','pipe']});
    const output=await new Promise<string>((resolve,reject)=>{
      child!.stdout!.on('data',chunk=>{const text=String(chunk);if(text.includes('http://'))resolve(text);});
      child!.once('error',reject);child!.once('exit',code=>reject(Error('실행 종료 '+code)));
    });
    const url=output.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
    expect(url).toBeTruthy();
    expect(new URL(url!).port).not.toBe(String(address.port));
    expect(await (await fetch(url!)).text()).toContain('PatchScope');
  } finally {
    if(child&&child.exitCode===null){child.kill();await once(child,'exit');}
    await new Promise<void>(resolve=>occupied.close(()=>resolve()));
    await rm(root,{recursive:true,force:true});
  }
},15000);
