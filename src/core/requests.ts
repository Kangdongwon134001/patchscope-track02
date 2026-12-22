import type {Bundle} from './contracts.ts';
import type {Issue} from './issues.ts';
import {compareRuns, latestRun} from './results.ts';
import {explainIssue} from './explanations.ts';
export {explainIssue} from './explanations.ts';

// Best effort. The user must review the editable text before sharing.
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
  const tests=compareRuns(latestRun(b,before),latestRun(b,after));
  const bv=b.versions.find(v=>v.id===before), av=b.versions.find(v=>v.id===after);
  const parts=issues.map((i,index)=>{
    const t=tests.find(x=>x.id===i.scenario), x=explainIssue(b,before,after,i);
    const steps=x.steps.map((s,n)=>(n+1)+'. '+s).join('\n')||'검사 동작 순서를 추가로 확인해 주세요.';
    const source=includeCode&&i.file&&i.line?av?.files.find(f=>f.path===i.file)?.text:undefined;
    const snippet=source?.split('\n').slice(Math.max(0,i.line-3),i.line+2).join('\n');
    const observed=i.manual?'사용자가 입력한 현상 · '+i.manual.actual:
      t?.after?.status==='fail'||t?.after?.status==='pass'?x.actual:
      '코드 검사에서 발견했습니다. 화면 동작은 추가 확인이 필요합니다.';
    const feature=i.manual?.feature??b.scenarios.find(s=>s.id===i.scenario)?.name??i.title;
    return (issues.length>1?'문제 '+(index+1)+'\n':'')+
      '[문제가 발생한 기능]\n'+feature+'\n\n[기존 정상 동작]\n'+x.before+
      '\n\n[기대한 동작]\n'+x.expected+'\n\n[현재 발생한 문제]\n'+observed+
      '\n\n[문제 재현 방법]\n'+steps+'\n\n[우선 확인할 변경 사항]\n'+
      '변경 파일과 위치 · '+(i.file?i.file+(i.line?':'+i.line:''):'확인되지 않음')+'\n'+
      '확인할 근거 · '+(i.candidate??'기능과 연결되는 변경 위치를 확인하지 못했습니다. 관련 코드를 직접 조사해 주세요.')+
      '\n\n[수정 요구사항]\n수정 대상 버전 '+(av?.label??'수정 후')+'에서 원인을 조사하고 기대한 동작을 회복해 주세요. 업데이트로 추가된 기능은 유지하고 관련 부분을 중심으로 수정해 주세요.'+
      '\n\n[수정 완료 조건]\n위 순서와 같은 조건에서 기대한 동작을 다시 확인해 주세요. 이전에 통과한 기능도 확인하고 수정한 파일과 이유, 재검사 결과를 알려 주세요.'+
      (snippet?'\n\n코드 발췌(선택 포함)\n'+snippet:'');
  });
  const selected=new Set(issues.map(i=>i.scenario));
  const maintained=tests.filter(t=>t.before?.status==='pass'&&t.after?.status==='pass'&&!selected.has(t.id)).map(t=>t.name).slice(0,12);
  const keep=maintained.length?maintained.join(', '):'기존 검사에서 통과한 기능';
  return redact('프로그램 업데이트 이후 발견된 문제를 조사하고 수정해 주세요. 수정 대상 프로그램의 소스와 함께 검토해 주세요.\n'+
    '프로그램명: '+b.project.name+'\n기존 버전 A: '+(bv?.label??'수정 전')+'\n수정 대상 B: '+(av?.label??'수정 후')+
    '\n\n'+parts.join('\n\n')+'\n\n[유지할 기능]\n'+keep+' 기능이 계속 작동하도록 확인해 주세요.'+
    '\n\n확인된 사실과 원인 가설을 구분해 주세요.');
}
