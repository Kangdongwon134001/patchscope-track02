import { describe, it, expect, vi, afterEach } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import { aiSuggestionSchema, reviewPrompt } from '../src/core/ai-review.ts';
import { safePath, newBundle, bundleSchema, scenarioSignature, type Version, type Scenario, type RunResult } from '../src/core/contracts.ts';
import { analyze, lineDiff, projectInfo } from '../src/core/compare.ts';
import { makeFile, importZip, importFiles, parseRepo, githubRefs, excluded, parseExcludes } from '../src/core/import.ts';
import { compareRuns, metrics, metricDelta, defaultThresholds, importTrace, csvRows, toCsv, makeDemoEvents, relatedCandidates, wilson95 } from '../src/core/results.ts';
import { makeReport } from '../src/core/report.ts';
import { compareElements } from '../src/core/visual.ts';
const file=async (p:string,t:string) => makeFile(p,new TextEncoder().encode(t));
const version=async (id:string,files:Record<string,string>):Promise<Version> => ({id,label:id,createdAt:'2026-01-01T00:00:00Z',origin:'test',files:await Promise.all(Object.entries(files).map(([p,t])=>file(p,t)))});
const sc:Scenario={id:'test',name:'시험',viewport:{width:1366,height:768},steps:[{id:'s',action:'goto',target:'/',value:'',timeoutMs:1000}]};
const run=(status:'pass'|'fail'|'blocked', signature=scenarioSignature(sc)):RunResult=>({schema:1,kind:'patchscope-run',versionId:'v',createdAt:'2026-01-01',
  environment:'test',durationMs:1,cases:[{id:'test',name:'시험',signature,status,durationMs:1,steps:[],incidents:[]}]});
afterEach(()=>vi.unstubAllGlobals());
describe('파일 및 입력 검증',()=>{
  it.each(['../a','/a','a/../b','C:/a','a\\b','a//b','a/\0b','./a',''])('거부 경로 %s',p=>expect(safePath(p)).toBe(false));
  it('한글과 특수문자 경로 허용',()=>expect(safePath('자료/가 [1]#.js')).toBe(true));
  it('생성 파일 기본 제외',()=>{expect(excluded('src/node_modules/a.js')).toBe(true);expect(excluded('dist/a.js',true)).toBe(false);});
  it('사용자 제외 패턴과 상대 경로 검증',()=>{
    const patterns=parseExcludes('tests/fixtures/**\n*.snap');
    expect(excluded('tests/fixtures/a.json',false,patterns)).toBe(true);
    expect(excluded('src/a.snap',false,patterns)).toBe(true);
    expect(excluded('src/a.js',false,patterns)).toBe(false);
    expect(()=>parseExcludes('../secret')).toThrow();
  });
  it('ZIP 최상위 폴더를 제거한 뒤 사용자 패턴 적용',async()=>{
    const zip=zipSync({'project/tests/a.js':strToU8('1'),'project/app.js':strToU8('2')});
    const out=await importZip(new File([zip as BlobPart],'p.zip'),false,()=>{},['tests/**']);
    expect(out.map(f=>f.path)).toEqual(['app.js']);
  });
  it('빈 파일 목록 거부',async()=>{await expect(importFiles([])).rejects.toThrow();});
  it('ZIP 폴더와 한글 복원',async()=>{
    const zip=zipSync({'project/자료.js':strToU8('const a=1;'),'project/a.html':strToU8('<html></html>')});
    const out=await importZip(new File([zip as BlobPart],'project.zip'));
    expect(out.map(f=>f.path).sort()).toEqual(['a.html','자료.js']);expect(out.find(f=>f.path==='자료.js')?.text).toBe('const a=1;');
  });
  it('ZIP 경로 탈출 차단',async()=>{
    const zip=zipSync({'../escape.js':strToU8('x')});
    await expect(importZip(new File([zip as BlobPart],'bad.zip'))).rejects.toThrow();
  });
  it('깨진 ZIP 거부',async()=>{await expect(importZip(new File(['not a zip'],'bad.zip'))).rejects.toThrow();});
  it('중복 경로 거부',async()=>{await expect(importFiles([new File(['a'],'a.js'),new File(['b'],'a.js')])).rejects.toThrow();});
  it('바이너리 내용은 텍스트로 노출하지 않음',async()=>{expect((await makeFile('a.png',new Uint8Array([0,1,2]))).text).toBeUndefined();});
  it('공개 GitHub URL 제한',()=>{expect(parseRepo('https://github.com/a/b.git')).toEqual({owner:'a',repo:'b'});expect(()=>parseRepo('http://localhost/a/b')).toThrow();});
  it('GitHub 요청 제한 안내',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response('',{status:403,headers:{'x-ratelimit-reset':'2000000000'}})));
    await expect(githubRefs('https://github.com/a/b')).rejects.toThrow('요청 제한');
  });
  it('백업 구조 검증',()=>{const b=newBundle('시험');expect(bundleSchema.parse(b).project.name).toBe('시험');expect(bundleSchema.safeParse({...b,schema:9}).success).toBe(false);});
});
describe('변경 및 정적 분석',()=>{
  it('함수와 파일, 설정, UI 문구 변경',async()=>{
    const a=await version('a',{'app.ts':'function f(){ return 1; }','old.txt':'same','package.json':'{"dependencies":{"x":"1"}}','index.html':'<p>이전</p>'});
    const b=await version('b',{'app.ts':'function f(){ return 2; }\nconst g=()=>3;','new.txt':'same','package.json':'{"dependencies":{"x":"2"}}','index.html':'<p>이후</p>'});
    const r=analyze(a,b);
    expect(r.changes.find(c=>c.kind==='renamed')?.oldPath).toBe('old.txt');
    expect(r.changes.find(c=>c.path==='app.ts')?.symbols.map(s=>s.kind)).toEqual(['modified','added']);
    expect(r.changes.find(c=>c.path==='package.json')?.details.join()).toContain('dependencies.x');
    expect(r.changes.find(c=>c.path==='index.html')?.details.join()).toContain('이후');
  });
  it('동일 버전은 변경 없음',async()=>{const a=await version('a',{'a.js':'let x=1;'});expect(analyze(a,a).changes).toHaveLength(0);});
  it('구문 오류는 신규로 분류',async()=>{
    const a=await version('a',{'a.ts':'const x: number = 1;'}),b=await version('b',{'a.ts':'const x: = ;'});
    expect(analyze(a,b).findings.new[0]).toMatchObject({file:'a.ts',kind:'syntax',line:1});
    expect(analyze(b,a).findings.resolved).toHaveLength(1);
  });
  it('누락된 로컬 참조와 외부 링크 구분',async()=>{
    const a=await version('a',{'index.html':'<html><body><img src="./x.png"><script src="app.js"></script></body></html>','app.js':'export const x=1;','x.png':'x'});
    const b=await version('b',{'index.html':'<html><body><img src="./x.png"><script src="app.js"></script></body></html>','app.js':'export const x=1;'});
    expect(analyze(a,b).findings.new[0]).toMatchObject({kind:'resource',file:'index.html'});
  });
  it('JS 상대 경로와 확장자 해결',async()=>{
    const a=await version('a',{'src/a.ts':"import {x} from './b';",'src/b.ts':'export const x=1;'});
    expect(analyze(a,a).findings.existing).toHaveLength(0);
  });
  it('HTML 기본 구조 검사',async()=>{
    const a=await version('a',{}),b=await version('b',{'index.html':'<html><body><div>x'});
    expect(analyze(a,b).findings.new.some(f=>f.kind==='html')).toBe(true);
  });
  it('공백 옵션 및 큰 입력 제한',()=>{
    expect(lineDiff('a  b\n','a b\n',true).added).toBe(0);
    expect(lineDiff('x'.repeat(800000),'').limited).toBe(true);
  });
  it('프로젝트 정보',async()=>{const v=await version('a',{'package.json':'{"dependencies":{"zod":"1"}}','index.html':'<html></html>'});
    expect(projectInfo(v.files)).toMatchObject({dependencies:['zod']});});
});
describe('실행 비교',()=>{
  it.each([['pass','pass','pass'],['pass','fail','regression'],['fail','pass','resolved'],['fail','fail','existing'],['pass','blocked','blocked']] as const)(
    '%s → %s', (a,b,v)=>expect(compareRuns(run(a),run(b))[0].verdict).toBe(v));
  it('조건이 다르면 판정 보류',()=>expect(compareRuns(run('pass'),run('fail','other'))[0].verdict).toBe('incomparable'));
  it('미실행을 통과 처리하지 않음',()=>expect(compareRuns(undefined,run('pass'))[0].verdict).toBe('incomparable'));
  it('시나리오 변경 시 서명 변경',()=>expect(scenarioSignature({...sc,viewport:{width:390,height:844}})).not.toBe(scenarioSignature(sc)));
  it('실행 위치와 변경 파일 연결',async()=>{
    const a=await version('a',{'a.js':'function foo(){return 1;}'}), b=await version('b',{'a.js':'function foo(){return 2;}'});
    const c=run('fail').cases[0];c.incidents=[{type:'exception',message:'x',file:'a.js',line:1}];
    expect(relatedCandidates(c,analyze(a,b))[0]).toMatchObject({path:'a.js',symbol:'foo'});
  });
  it('화면 넘침은 관련된 변경 CSS 규칙을 후보로 제시',async()=>{
    const a=await version('a',{'styles.css':'.bottles { width: 100%; }','bridge.js':'const x = "bottle";'});
    const b=await version('b',{'styles.css':'.bottles { min-width: 780px; }','bridge.js':'const y = "bottle";'});
    const c=run('fail').cases[0];c.incidents=[{type:'layout',message:'가로 화면 밖 · [data-action="bottle"]',file:'',line:0}];
    expect(relatedCandidates(c,analyze(a,b),b,sc,a)[0]).toMatchObject({path:'styles.css',line:1});
  });
});
describe('행동 기록',()=>{
  it('Wilson 구간은 분모가 없거나 잘못된 경우 보류',()=>{
    expect(wilson95(0,0)).toBeNull();expect(wilson95(11,10)).toBeNull();
    const ci=wilson95(5,10)!;expect(ci[0]).toBeCloseTo(23.66,1);expect(ci[1]).toBeCloseTo(76.34,1);
  });
  it('세션 비율과 단계 오류 계산',()=>{
    const e=makeDemoEvents('test','v1',10,3),m=metrics(e);
    expect(m.sessions).toBe(10);expect(m.completionRate).toBe(100);expect(m.errorRate).toBe(30);
    expect(m.stages.find(x=>x.stage==='stage-2')?.errors).toBe(3);
  });
  it('표본 부족, 0 기준, 비율과 상대 변화 구분',()=>{
    expect(metricDelta(0,20,'rate',10,defaultThresholds)).toEqual({absolute:20,relative:null,verdict:'악화 경고'});
    expect(metricDelta(15,35,'rate',3,defaultThresholds).verdict).toBe('판정 보류');
    expect(metricDelta(100,125,'time',10,defaultThresholds)).toEqual({absolute:25,relative:25,verdict:'악화 경고'});
    expect(metricDelta(null,10,'rate',10,defaultThresholds).absolute).toBeNull();
  });
  it('출처 지정, 중복과 오류 분리',()=>{
    const e=makeDemoEvents('test','v1',2,1);
    const r=importTrace(JSON.stringify([...e,{bad:true}]),'json','synthetic',e);
    expect(r.duplicate).toBe(e.length);expect(r.invalid).toBe(1);
    expect(()=>importTrace(JSON.stringify(e),'json','manual',[])).toThrow('출처');
  });
  it('CSV 따옴표와 수식 주입 방지',()=>{
    expect(csvRows('"a,b","c""d"\r\n1,2')).toEqual([['a,b','c"d'],['1','2']]);
    expect(toCsv([['=1+1','@x']])).toContain("'=1+1");
    expect(()=>csvRows('"unterminated')).toThrow();
  });
  it('기존 퀴즈 기록 변환은 단계 시간과 조작당 비율을 추정하지 않음',()=>{
    const doc={schema:2,records:[{id:'r1',releaseId:'v1',mode:'water',level:2,startedAt:'2026-01-01T00:00:00Z',
      activeMs:5000,outcome:'completed',phases:[{id:'select',errors:2}]}]};
    const r=importTrace(JSON.stringify(doc),'json','manual',[]),m=metrics(r.events);
    expect(m.sessions).toBe(1);expect(m.invalid).toBe(2);expect(m.actionErrorRate).toBeNull();expect(m.stages[0].averageMs).toBeNull();
  });
});
describe('SDK와 보고서',()=>{
  it('AI 검토 자료는 명시적으로 제공한 코드만 포함',()=>{
    const issue={key:'test:a',title:'버튼 실패',kind:'test',priority:'high' as const,file:'app.js',line:4,evidence:'이후 실패',state:'new' as const};
    expect(reviewPrompt(issue)).not.toContain('private-code');
    expect(reviewPrompt(issue,'private-code')).toContain('private-code');
  });
  it('AI 검토 응답은 지정된 가설과 재시험만 허용',()=>{
    expect(aiSuggestionSchema.parse({hypothesis:'조건 변경',test:'버튼 재시험'}).test).toBe('버튼 재시험');
    expect(aiSuggestionSchema.safeParse({hypothesis:'조건 변경',test:''}).success).toBe(false);
    expect(aiSuggestionSchema.safeParse({hypothesis:'조건 변경',test:'시험',verified:true}).success).toBe(false);
  });
  it('화면 요소 추가·삭제·이동과 좌표 오차 구분',()=>{
    const e=(key:string,x:number)=>({key,x,y:0,width:10,height:10});
    const d=compareElements([e('old',0),e('move',0),e('same',0)],[e('new',0),e('move',12),e('same',2)]);
    expect(d.added.map(x=>x.key)).toEqual(['new']);expect(d.removed.map(x=>x.key)).toEqual(['old']);
    expect(d.moved.map(x=>x.after.key)).toEqual(['move']);
  });
  it('SDK가 입력 문장을 저장하지 않고 JSON과 CSV를 생성',()=>{
    const ctx:any={crypto:webcrypto,performance,Date,JSON,Math};ctx.globalThis=ctx;
    runInNewContext(readFileSync('public/sdk/patchscope.js','utf8'),ctx);
    ctx.PatchScope.init({project:'quiz',version:'v1',source:'automated'});
    ctx.PatchScope.startSession('water');ctx.PatchScope.track('invalid_action',{reason:'full',text:'secret'});ctx.PatchScope.endSession('completed');
    const doc=JSON.parse(ctx.PatchScope.exportJSON());expect(doc.events).toHaveLength(3);
    expect(ctx.PatchScope.exportJSON()).not.toContain('secret');expect(ctx.PatchScope.exportCSV()).toContain('invalid_action');
    expect(()=>ctx.PatchScope.track('error',{})).toThrow();
  });
  it('보고서 사용자 문자열 이스케이프',()=>{
    const b=newBundle('<script>alert(1)</script>');const h=makeReport(b,'','');
    expect(h).not.toContain('<script>');expect(h).toContain('&lt;script&gt;');
  });
});
