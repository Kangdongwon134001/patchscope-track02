import {describe, expect, test} from 'vitest';
import {analyze} from '../src/core/compare.ts';
import type {Version} from '../src/core/contracts.ts';

describe('파일 참조 비교',()=>{
  test('제외된 실제 자산은 누락으로 표시하지 않고 없는 자산은 확인한다',()=>{
    const version:Version={id:'a',label:'수정 전',createdAt:'',origin:'시험',files:[],
      inventory:{total:2,excluded:[{path:'fonts/site.woff2',reason:'미디어 또는 실행·문서 파일'}]}};
    const html:Version={...version,files:[{path:'index.html',bytes:90,hash:'html',
      text:'<html><body><img src="./fonts/site.woff2"><img src="./fonts/missing.woff2"></body></html>'}]};
    const refs=analyze(html,{...html,id:'b'}).findings;
    const messages=[...refs.existing,...refs.new].map(f=>f.message);
    expect(messages.some(m=>m.includes('site.woff2'))).toBe(false);
    expect(messages.some(m=>m.includes('missing.woff2'))).toBe(true);
  });
});
