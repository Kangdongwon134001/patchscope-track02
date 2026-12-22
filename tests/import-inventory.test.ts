import {test,expect} from 'vitest';
import {importFiles,importZip} from '../src/core/import.ts';
import {zipSync,strToU8} from 'fflate';
test('서로 다른 폴더 이름을 제거하고 제외 사유를 보존한다',async()=>{
  const make=(root:string)=>{
    const paths=['src/main.py','node_modules/lib.js','.env','assets/photo.png'];
    return paths.map(p=>{const f=new File([p],p.split('/').at(-1)!);
      Object.defineProperty(f,'webkitRelativePath',{value:root+'/'+p});return f;});
  };
  let audit:unknown;
  const a=await importFiles(make('old'),false,()=>{},[],v=>{audit=v;});
  const b=await importFiles(make('new'),false);
  expect(a.map(f=>f.path)).toEqual(['src/main.py']);expect(b.map(f=>f.path)).toEqual(['src/main.py']);
  expect(audit).toMatchObject({total:4,excluded:[{path:'node_modules/lib.js'},{path:'.env'},{path:'assets/photo.png'}]});
});
test('실행 파일만 있는 ZIP은 코드 분석을 제공하지 않는다',async()=>{
  const zip=zipSync({'app/app.exe':strToU8('binary')});
  await expect(importZip(new File([new Uint8Array(zip)],'app.zip'))).rejects.toThrow('EXE');
});
