import type {Bundle, Scenario} from './contracts.ts';
import type {Issue} from './issues.ts';
import {compareRuns, latestRun} from './results.ts';

// Best-effort redaction. The editable preview remains necessary before sharing.
export function redact(input:string) {
  return input.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/gi,'[키 제외]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{16,}|AKIA[A-Z0-9]{16})\b/g,'[인증정보 제외]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[토큰 제외]')
    .replace(/\bBearer\s+[\w.\-+/=]+/gi,'Bearer [제외]')
    .replace(/\b([\w.-]*(?:api[_-]?key|token|secret|password|passwd|credential)[\w.-]*)\s*[:=]\s*["']?[^\s,"';]+/gi,'$1=[제외]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[이메일 제외]')
    .replace(/\b01[016789][ -]?\d{3,4}[ -]?\d{4}\b/g,'[전화번호 제외]')
    .replace(/([?&](?:token|key|secret|password|auth|code)=)[^&#\s]+/gi,'$1[제외]')
    .replace(/\x1b\[[0-9;]*m/g,'');
}
const actionNames:Record<string,string>={goto:'화면 열기',click:'버튼 누르기',fill:'입력하기',select:'선택하기',text:'문구 확인',visible:'화면 요소 확인',url:'주소 확인',wait:'잠시 기다리기'};
function describeStep(s:Scenario['steps'][number]) {
  const action=s.target.match(/data-action=["']([^"']+)/)?.[1];
  const labels:Record<string,string>={start:'시작하기',stop:'그만하기',bottle:'물병 선택',mode:'퀴즈 선택',card:'그림 선택',ready:'준비됐어요'};
  if(action&&labels[action])return labels[action];
  if(s.action==='goto')return '프로그램 시작 화면 열기';
  const target=s.target.replace(/^text=/,'').replace(/^"|"$/g,'').slice(0,150);
  return (actionNames[s.action]??'확인')+(target?' · '+target:'');
}
export function explainIssue(b:Bundle,before:string,after:string,i:Issue) {
  const sc=b.scenarios.find(s=>s.id===i.scenario);
  const t=compareRuns(latestRun(b,before),latestRun(b,after)).find(x=>x.id===i.scenario);
  const index=t?.after?.steps.findIndex(s=>s.status==='fail')??-1;
  const examples:Record<string,[string,string]>={
    'onbit:q-stop':['그만하기를 누르면 시작 화면으로 돌아갑니다.','시작 화면의 시작하기 버튼이 나타나지 않았습니다.'],
    'tasks:t-clear':['완료한 항목을 지우면 남은 항목과 전체 개수가 갱신됩니다.','완료 항목 삭제 뒤 목록 또는 개수 검사를 통과하지 못했습니다.'],
    'calculator:c-zero':['0으로 나누면 안내 문구가 표시됩니다.','0으로 나누기 안내 문구 검사를 통과하지 못했습니다.']
  };
  const known=examples[(b.project.exampleId??'')+':'+(i.scenario??'')];
  const expected=known?.[0]??(sc?.steps.at(-1)?'마지막 확인 단계 · '+describeStep(sc.steps.at(-1)!):'실행 전 코드 확인 결과를 검토합니다.');
  const actual=index>=0?(known?.[1]??(index+1)+'단계에서 검사를 통과하지 못했습니다.'):i.kind==='test'?'실행 결과를 추가로 확인해야 합니다.':i.evidence;
  const steps=sc?.steps.map(describeStep)??[];
  return {expected,actual,steps};
}
export function makeFixRequest(b:Bundle, before:string, after:string, issues:Issue[], includeCode=false) {
  const tests=compareRuns(latestRun(b,before),latestRun(b,after)), av=b.versions.find(v=>v.id===after);
  const parts=issues.map((i,index)=>{
    const t=tests.find(x=>x.id===i.scenario), sc=b.scenarios.find(x=>x.id===i.scenario);
    const failure=t?.after?.steps.findIndex(s=>s.status==='fail')??-1;
    const explanation=explainIssue(b,before,after,i);
    const steps=explanation.steps.map((s,n)=>`${n+1}. ${s}`).join('\n')||'검사 동작 순서를 추가로 확인해 주세요.';
    const source=includeCode&&i.file&&i.line?av?.files.find(f=>f.path===i.file)?.text:undefined;
    const snippet=source?.split('\n').slice(Math.max(0,i.line-3),i.line+2).join('\n');
    return `${index+1}. ${i.title}\n확인된 결과: ${i.evidence}\n기대 동작: ${explanation.expected}\n`+
      `관찰된 결과: ${failure>=0?explanation.actual:t?.after?.status==='fail'?'수정 후 검사 실패':'코드 검사에서 확인, 실행 확인 필요'}\n`+
      `재현 순서\n${steps}\n관련 파일: ${i.file?i.file+(i.line?':'+i.line:''):'확인되지 않음'}\n`+
      `원인 후보: ${i.candidate??'확인되지 않음. 관련 코드를 직접 조사해 주세요.'}`+(snippet?'\n코드 발췌(선택 포함)\n'+snippet:'');
  });
  return redact('프로그램 업데이트 이후 발견된 문제를 조사하고 수정해 주세요.\n\n'+parts.join('\n\n')+
    '\n\n수정 요청\n- 확인된 사실과 원인 가설을 구분해 주세요.\n- 관련 부분을 수정하고 기존 정상 기능을 유지해 주세요.\n- 같은 검사 순서와 조건으로 다시 확인해 주세요.\n- 수정 내용과 재검사 결과를 알려 주세요.');
}
