import {describe,test,expect} from 'vitest';
import {newBundle, scenarioSchema, type Bundle, type RunResult} from '../src/core/contracts.ts';
import {explainIssue} from '../src/core/explanations.ts';
import {makeFixRequest} from '../src/core/requests.ts';
import type {Issue} from '../src/core/issues.ts';

function fixture(action:'visible'|'text'='visible',message=''): {b:Bundle;i:Issue} {
  const b=newBundle('예약 화면');
  const sc=scenarioSchema.parse({id:'booking',name:'예약 확인',expectation:'예약 후 확인 알림이 표시됩니다.',
    viewport:{width:1280,height:800},steps:[{id:'check',action,target:'#notice',value:'예약 완료',timeoutMs:2000,label:'예약 확인 알림'}]});
  b.scenarios=[sc];
  const run=(versionId:string,status:'pass'|'fail',signature='same'):RunResult=>({
    schema:1,kind:'patchscope-run',versionId,createdAt:'2026-12-22T00:00:00Z',environment:'시험',durationMs:1,
    cases:[{id:sc.id,name:sc.name,signature,status,durationMs:1,incidents:[],
      steps:[{id:'check',status,durationMs:1,message:status==='fail'?message:''}]}]
  });
  b.runs=[run('before','pass'),run('after','fail')];
  const i:Issue={key:'test:booking',title:'예약 확인',kind:'test',priority:'high',file:'',line:0,
    evidence:'수정 전 검사 통과 · 수정 후 검사 실패',state:'new',scenario:'booking'};
  return {b,i};
}
describe('검사 기록에 근거한 설명',()=>{
  test('새 프로그램의 이름과 기대 동작을 사용하고 확인하지 못한 결과만 설명한다',()=>{
    const {b,i}=fixture(),x=explainIssue(b,'before','after',i);
    expect(x.headline).toContain('예약 확인');
    expect(x.expected).toBe('예약 후 확인 알림이 표시됩니다.');
    expect(x.before).toContain('통과');
    expect(x.actual).toContain('표시 여부를 확인하지 못했습니다');
    expect(x.actual).not.toContain('작동하지 않습니다');
    expect(x.steps).toEqual(['예약 확인 알림 표시 여부 확인하기']);
  });
  test('실제 문구가 기록된 경우에만 표시된 문구를 설명한다',()=>{
    const {b,i}=fixture('text','기대 문구 불일치 · 실제: 예약 대기');
    expect(explainIssue(b,'before','after',i).actual).toContain('예약 대기');
    b.runs[1].cases[0].steps[0].message='locator timeout';
    expect(explainIssue(b,'before','after',i).actual).toContain('확인하지 못했습니다');
  });
  test('조건이 다르면 수정 전후 결과를 비교했다고 말하지 않는다',()=>{
    const {b,i}=fixture();b.runs[1].cases[0].signature='different';
    expect(explainIssue(b,'before','after',i).before).toContain('같은 조건으로 비교하지 못했습니다');
  });
  test('단계 없이 기록된 실패는 특정 버튼 탓으로 단정하지 않는다',()=>{
    const {b,i}=fixture();b.runs[1].cases[0].steps[0].status='unrun';
    expect(explainIssue(b,'before','after',i).actual).toContain('추가 확인이 필요합니다');
  });
  test('코드 검사와 실행 결과를 구분하고 요청서에도 같은 설명을 사용한다',()=>{
    const {b,i}=fixture();
    const staticIssue:Issue={...i,kind:'resource',scenario:undefined,file:'index.html',line:4};
    expect(explainIssue(b,'before','after',staticIssue).reason).toContain('실제 화면의 동작은 별도로');
    expect(makeFixRequest(b,'before','after',[i])).toContain('예약 후 확인 알림이 표시됩니다.');
  });
});
