import type {Bundle} from './contracts.ts';
import type {Issue} from './issues.ts';
import {compareRuns, latestRun} from './results.ts';
import {explainIssue} from './explanations.ts';
export {explainIssue} from './explanations.ts';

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
export function makeFixRequest(b:Bundle, before:string, after:string, issues:Issue[], includeCode=false) {
  const tests=compareRuns(latestRun(b,before),latestRun(b,after)), av=b.versions.find(v=>v.id===after);
  const parts=issues.map((i,index)=>{
    const t=tests.find(x=>x.id===i.scenario);
    const failure=t?.after?.steps.findIndex(s=>s.status==='fail')??-1;
    const explanation=explainIssue(b,before,after,i);
    const steps=explanation.steps.map((s,n)=>`${n+1}. ${s}`).join('\n')||'검사 동작 순서를 추가로 확인해 주세요.';
    const source=includeCode&&i.file&&i.line?av?.files.find(f=>f.path===i.file)?.text:undefined;
    const snippet=source?.split('\n').slice(Math.max(0,i.line-3),i.line+2).join('\n');
    const observed=failure>=0||t?.after?.status==='pass'?explanation.actual:
      t?.after?.status==='fail'?'수정 후 검사에서 기대한 결과를 확인하지 못했습니다.':'코드 검사에서 확인했습니다. 화면 동작은 추가 확인이 필요합니다.';
    return `${index+1}. ${explanation.headline}\n문제가 발생한 기능: ${b.scenarios.find(s=>s.id===i.scenario)?.name??i.title}\n`+
      `수정 전 확인: ${explanation.before}\n기대한 동작: ${explanation.expected}\n현재 확인된 결과: ${observed}\n`+
      `문제 재현 순서\n${steps}\n관련 파일: ${i.file?i.file+(i.line?':'+i.line:''):'확인되지 않음'}\n`+
      `원인 후보: ${i.candidate??'확인되지 않음. 관련 코드를 직접 조사해 주세요.'}\n`+
      `수정 요구사항: 관련 코드를 확인하고 기대한 동작을 회복해 주세요.\n`+
      `재검사 조건: 위 순서와 같은 조건으로 검사하여 기대한 결과가 확인되는지 살펴봐 주세요.`+
      (snippet?'\n코드 발췌(선택 포함)\n'+snippet:'');
  });
  const bv=b.versions.find(v=>v.id===before);
  return redact('프로그램 업데이트 이후 발견된 문제를 조사하고 수정해 주세요.\n'+
    '프로그램명: '+b.project.name+'\n비교 버전: '+(bv?.label??'수정 전')+' → '+(av?.label??'수정 후')+'\n\n'+parts.join('\n\n')+
    '\n\n유지할 기능\n- 기존 검사에서 통과한 기능이 계속 작동하도록 해 주세요.'+
    '\n\n수정 완료 확인\n- 확인된 사실과 원인 가설을 구분해 주세요.\n- 같은 검사 순서와 조건으로 다시 확인해 주세요.\n- 수정 내용과 재검사 결과를 알려 주세요.');
}
