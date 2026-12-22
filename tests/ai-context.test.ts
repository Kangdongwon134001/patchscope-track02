import {describe,it,expect} from 'vitest';
import {newBundle,type Version} from '../src/core/contracts.ts';
import {makeFile} from '../src/core/import.ts';
import {analyze} from '../src/core/compare.ts';
import {buildAiPreview,parseAiAnswer,estimateCost,cleanAiText,type AiContextInput} from '../src/core/ai-context.ts';

async function setup() {
  const version=async(id:string,operator:string):Promise<Version>=>({
    id,label:id,createdAt:'2026-12-22',origin:'test',
    files:await Promise.all(Object.entries({
      'src/calc.js':'function calculate(x) {\n  return x '+operator+' 1;\n}\n',
      'src/other.js':'function other() { return 9; }\n',
      '.env':'API_KEY=not-for-transmission',
      'src/config.js':'const password = "not-for-transmission";\nconst value = 2;'
    }).map(([p,t])=>makeFile(p,new TextEncoder().encode(t))))});
  const a=await version('A','+'),b=await version('B','-'),bundle=newBundle('계산기');
  bundle.versions=[a,b];
  const input:AiContextInput={bundle,before:'A',after:'B',version:'B',analysis:analyze(a,b),
    scope:'selected',files:['src/calc.js','.env','src/config.js'],currentFile:'src/calc.js',
    question:'계산 결과가 다른 이유를 설명해 주세요.',history:[]};
  return input;
}
describe('선택형 AI 분석 범위',()=>{
  it('선택한 파일의 두 버전만 포함하고 인증정보를 제외한다',async()=>{
    const p=buildAiPreview(await setup());
    expect(p.sources.map(s=>s.path)).not.toContain('src/other.js');
    expect(p.sources.map(s=>s.path)).not.toContain('.env');
    expect(p.prompt).not.toContain('not-for-transmission');
    expect(p.sources.filter(s=>s.path==='src/calc.js').map(s=>s.version)).toEqual(['B','A']);
    expect(p.omitted.some(x=>x.path==='.env')).toBe(true);
    expect(p.tokens).toBeGreaterThan(0);
  });
  it('이전 분석 결과만 선택하면 코드를 보내지 않는다',async()=>{
    const x=await setup();x.scope='previous';x.history=[{role:'assistant',text:'이전 답변'}];
    const p=buildAiPreview(x);expect(p.sources).toEqual([]);expect(p.prompt).toContain('이전 답변');
    expect(p.prompt).not.toContain('return x');
  });
  it('변경된 파일과 현재 파일을 지정한 범위 안에서만 선택한다',async()=>{
    const x=await setup();x.scope='changed';
    expect([...new Set(buildAiPreview(x).sources.map(s=>s.path))]).toEqual(['src/calc.js']);
    x.scope='current';x.currentFile='src/other.js';
    expect([...new Set(buildAiPreview(x).sources.map(s=>s.path))]).toEqual(['src/other.js']);
    x.version='missing';expect(()=>buildAiPreview(x)).toThrow();
  });
  it('근거와 수정 제안은 전송한 실제 파일과 줄 범위에서만 받는다',async()=>{
    const x=await setup(),p=buildAiPreview(x);
    const r=parseAiAnswer(JSON.stringify({answer:'검토 필요',facts:['연산자 변경'],hypotheses:[],checks:['계산 확인'],
      references:[{path:'src/calc.js',line:2,reason:'연산자'},{path:'fake.js',line:1},{path:'src/calc.js',line:999}],
      edits:[{path:'src/calc.js',content:'function calculate(x) { return x + 1; }',reason:'연산 수정'},
        {path:'src/other.js',content:'bad'},{path:'src/config.js',content:'bad'}],request:'수정 요청'}),
      p,x.bundle.versions);
    expect(r.references).toEqual([{path:'src/calc.js',version:'B',line:2,reason:'연산자'}]);
    expect(r.edits).toHaveLength(1);expect(r.edits[0].version).toBe('B');
    expect(x.bundle.versions[1].files[0].text).toContain('x - 1');
  });
  it('일부만 전송한 파일의 전체 수정본은 거부한다',async()=>{
    const x=await setup();x.bundle.versions[1].files[0].text='a'.repeat(13000);
    const p=buildAiPreview(x);
    expect(p.sources.find(s=>s.path==='src/calc.js'&&s.version==='B')?.complete).toBe(false);
    expect(parseAiAnswer('{"edits":[{"path":"src/calc.js","content":"new"}]}',p,x.bundle.versions).edits).toEqual([]);
  });
  it('비밀값을 가리고 알려진 모델에만 비용을 계산한다',()=>{
    expect(cleanAiText('password="example"\nconst x=1')).not.toContain('example');
    expect(estimateCost('openai','gpt-4.1-mini-2025-04-14',1000)?.usd).toBeCloseTo(0.0036768);
    expect(estimateCost('compatible','unknown',1000)).toBeUndefined();
  });
});
