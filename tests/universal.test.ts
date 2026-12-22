import {describe,test,expect} from 'vitest';
import {Language} from 'web-tree-sitter';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {initSyntax, inspectSyntax, type Grammar} from '../src/core/syntax.ts';
import {analyzeUniversal} from '../src/core/universal.ts';
import {fixtureFiles,fixtures,type Variant} from './universal-fixtures.ts';
import type {Version} from '../src/core/contracts.ts';
const require=createRequire(import.meta.url);
const cache=new Map<Grammar,Promise<Language>>();
const provider=async(g:Grammar)=>{
  await initSyntax();
  let p=cache.get(g);if(!p){p=readFile(require.resolve('tree-sitter-wasms/out/tree-sitter-'+g+'.wasm')).then(b=>Language.load(new Uint8Array(b)));cache.set(g,p);}
  return p;
};
const version=(f:typeof fixtures[number],v:Variant,rename=false):Version=>({id:v,label:v,createdAt:'',origin:'test',
  files:Object.entries(fixtureFiles(f,v,rename)).map(([path,text])=>({path,text,bytes:text.length,hash:createHash('sha256').update(text).digest('hex')}))});
describe('임의 프로젝트 구문 분석',()=>{
  for(const f of fixtures)test(f.id+' A/B/C와 잘못된 수정 후보',async()=>{
    const a=version(f,'A'),b=version(f,'B'),c=version(f,'C');
    const ab=await analyzeUniversal(a,b,provider);
    expect(ab.before.languages).toContain(f.language);
    expect(ab.before.analyzed).toBeGreaterThan(0);
    expect(ab.features.some(x=>x.category==='changed'&&x.before.some(l=>l.symbol===f.names[0]||l.kind==='화면'))).toBe(true);
    expect(ab.features.some(x=>x.category==='added'&&x.after.some(l=>l.symbol===f.names[2]||l.kind==='화면'))).toBe(true);
    const bc=await analyzeUniversal(b,c,provider);
    expect(bc.features.some(x=>x.category==='changed')).toBe(true);
    const lost=await analyzeUniversal(b,version(f,'lost'),provider);
    expect(lost.features.some(x=>x.category==='removed')).toBe(true);
    const unfixed=await analyzeUniversal(b,version(f,'unfixed'),provider);
    expect(unfixed.features.some(x=>x.category==='changed')).toBe(false);
    const unrelated=await analyzeUniversal(c,version(f,'unrelated'),provider);
    expect(unrelated.features.some(x=>x.category==='added'||x.category==='removed')).toBe(false);
  });
  test('화면 문구가 같은 함수·파일 이름 변경을 연결한다',async()=>{
    const f=fixtures[0], r=await analyzeUniversal(version(f,'A'),version(f,'B',true),provider);
    expect(r.features.some(x=>x.name===f.labels[0]&&x.present.before&&x.present.after)).toBe(true);
    expect(r.features.filter(x=>x.present.before&&x.present.after)).toHaveLength(2);
  });
  test.each([
    ['ui.tsx','export function Shop(){return <button onClick={saveItem}><span>상품 저장</span></button>}', '상품 저장'],
    ['ui.vue','<template><button @click="saveEntry">거래 저장</button></template><script setup>function saveEntry(){ return 1 }</script>', '거래 저장'],
    ['index.html','<button id="save"><span>저장</span></button>', '저장'],
    ['App.cs','public class Store { public int SaveEntry(int x) { return x + 1; } }','SaveEntry'],
    ['main.c','int save_entry(int x) { return x + 1; }','save_entry'],
    ['main.cpp','class Store { public: int saveEntry(int x) { return x + 1; } };','saveEntry'],
    ['App.java','public class App { public int saveEntry(int x) { return x + 1; } }','saveEntry'],
    ['app.ts','export const saveEntry = (x:number) => x + 1;','saveEntry'],
    ['app.py','@app.route("/save")\ndef save_entry():\n    return 1\n','save_entry'],
    ['style.css','.save { color: red; }','']
  ])('%s 구문 분석',async(path,text,expected)=>{
    const f=await inspectSyntax({path,text,bytes:text.length,hash:'test'},provider);
    expect(f.method).toBe('구문 분석');
    if(expected)expect([...f.functions.map(x=>x.name),...f.controls.map(x=>x.label)]).toContain(expected);
  });
  test('HTML 버튼과 별도 JS 이벤트 연결',async()=>{
    const version=(id:string):Version=>({id,label:id,createdAt:'',origin:'시험',files:[
      {path:'index.html',text:'<button id="save">저장</button>',bytes:1,hash:'h'},
      {path:'app.js',text:'function saveEntry(){ return '+(id==='A'?'1':'2')+'; } document.querySelector("#save").addEventListener("click",saveEntry);',bytes:1,hash:id}
    ]});
    const r=await analyzeUniversal(version('A'),version('B'),provider);
    const f=r.features.find(x=>x.name==='저장');
    expect(f?.confidence).toBe('연결 근거');expect(f?.category).toBe('changed');
    expect(f?.after.some(x=>x.symbol==='saveEntry')).toBe(true);
  });
});
