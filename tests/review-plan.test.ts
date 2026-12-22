import {describe,expect,test} from 'vitest';
import {newBundle,repairPlanSchema,scenarioSchema,type RunResult} from '../src/core/contracts.ts';
import {reviewRows,scopeReview,suggestedPlan} from '../src/core/review-plan.ts';
import type {Analysis,FileChange} from '../src/core/compare.ts';

function fixture(){
  const b=newBundle('Memora');
  const scenario=(id:string,introducedIn?:string)=>scenarioSchema.parse({id,name:id,introducedIn,
    viewport:{width:1366,height:768},steps:[{id:'s',action:'visible',target:'#start',value:'',timeoutMs:1000}]});
  b.scenarios=[scenario('stop'),scenario('counter','B'),scenario('untested')];
  const run=(versionId:string,states:Record<string,'pass'|'fail'>,signature='same'):RunResult=>({
    schema:1,kind:'patchscope-run',versionId,createdAt:'2026-12-01',environment:'시험',durationMs:1,
    cases:Object.entries(states).map(([id,status])=>({id,name:id,signature,status,durationMs:1,steps:[],incidents:[]}))});
  b.runs=[run('A',{stop:'pass'}),run('B',{stop:'fail',counter:'pass'}),run('C',{stop:'pass',counter:'pass'})];
  b.repairPlan=suggestedPlan(b,'A','B');
  return {b,run};
}
describe('수정 조건과 재검사',()=>{
  test('기존 문제 해결과 새 기능 유지를 따로 분류한다',()=>{
    const {b}=fixture(),rows=reviewRows(b,'A','B','C');
    expect(rows.find(r=>r.id==='stop')?.result).toBe('기존 문제 해결');
    expect(rows.find(r=>r.id==='counter')?.result).toBe('추가 기능 유지');
    expect(rows.find(r=>r.id==='untested')?.result).toBe('추가 확인 필요');
  });
  test('조건이 바뀌거나 새 기능이 실패하면 성공으로 표시하지 않는다',()=>{
    const {b,run}=fixture();
    b.runs[2]=run('C',{stop:'pass',counter:'fail'},'different');
    expect(reviewRows(b,'A','B','C').find(r=>r.id==='stop')?.result).toBe('추가 확인 필요');
    b.runs[2]=run('C',{stop:'pass',counter:'fail'});
    expect(reviewRows(b,'A','B','C').find(r=>r.id==='counter')?.result).toBe('수정 후 새 문제');
  });
  test('직접 적은 조건은 자동 통과로 표시하지 않는다',()=>{
    const {b}=fixture();
    b.repairPlan!.checks.push({id:'manual',label:'저장 데이터',category:'screen',selected:true});
    expect(reviewRows(b,'A','B','C').find(r=>r.id==='manual')?.result).toBe('직접 확인 필요');
  });
  test('이름이 바뀐 유지 파일과 허용 범위 밖 파일을 찾는다',()=>{
    const plan=repairPlanSchema.parse({scope:'custom',allowedFiles:['index.html'],protectedFiles:['app.js']});
    const change=(path:string,oldPath?:string):FileChange=>({path,oldPath,kind:oldPath?'renamed':'modified',
      added:1,removed:1,symbols:[],details:[],limited:false});
    const analysis:Analysis={changes:[change('renamed.js','app.js'),change('extra.js')],findings:{new:[],existing:[],resolved:[]},beforeFiles:3,afterFiles:3};
    expect(scopeReview(plan,analysis).protected).toContain('app.js');
    expect(scopeReview(plan,analysis).outside).toContain('extra.js');
  });
});
