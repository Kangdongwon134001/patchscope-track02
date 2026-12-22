import {pairKey,type Bundle} from './contracts.ts';
import {reviewsFor} from './feature-reviews.ts';
import type {Issue} from './issues.ts';
import type {Analysis} from './compare.ts';

import {explainIssue} from './explanations.ts';
import {categoryLabels,optionLabels,scopeLabels,savedPlanFor} from './review-plan.ts';
import {alignDiff,lineDiff} from './diff.ts';
export {explainIssue} from './explanations.ts';

// Best effort. Review the editable text before sharing.
export function redact(input:string) {
  return input.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/gi,'[키 제외]')
    .replace(/(["'](?:[^"']*?(?:api[_-]?key|token|secret|password|passwd|credential)[^"']*)["']\s*:\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,}]+)/gi,'$1"[제외]"')
    .replace(/(\b(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/)[^/\s:@]+:[^/\s@]+@/gi,'$1[인증정보 제외]@')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{16,}|AKIA[A-Z0-9]{16})\b/g,'[인증정보 제외]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[토큰 제외]')
    .replace(/\bBearer\s+[\w.\-+/=]+/gi,'Bearer [제외]')
    .replace(/\b([\w.-]*(?:api[_-]?key|token|secret|password|passwd|credential)[\w.-]*)\s*[:=]\s*["']?[^\s,"';]+/gi,'$1=[제외]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[이메일 제외]')
    .replace(/\b01[016789][ -]?\d{3,4}[ -]?\d{4}\b/g,'[전화번호 제외]')
    .replace(/([?&](?:token|key|secret|password|auth|code)=)[^&#\s]+/gi,'$1[제외]')
    .replace(/\x1b\[[0-9;]*m/g,'');
}
export function makeFixRequest(b:Bundle,before:string,after:string,issues:Issue[],includeCode=false,analysis?:Analysis,codeRadius=2) {
  const a=b.versions.find(v=>v.id===before), target=b.versions.find(v=>v.id===after);
  const plan=savedPlanFor(b,before,after), reviews=reviewsFor(b,before,after,analysis?.universal);
  const language=analysis?.universal?.after.languages.join(', ');
  const sections:[string,string][]=[];
  const section=(name:string,body:string)=>{if(body.trim())sections.push([name,body.trim()]);};
  section('작업 목적','업데이트한 프로그램에서 발견한 문제를 확인하고 수정해 주세요.');
  section('프로그램 정보','프로그램명: '+b.project.name+'\n참고 버전: '+(a?.label??'수정 전')+
    '\n수정 대상: '+(target?.label??'수정 후')+(language?'\n사용 언어: '+language:'')+
    '\n수정 대상 버전을 기준으로 작업해 주세요.');
  const problems=issues.map((i,n)=>{
    const x=explainIssue(b,before,after,i),m=i.manual;
    return (issues.length>1?(n+1)+'. ':'')+(m?.feature??i.title)+(m?.part?' · '+m.part:'')+
      '\n기대한 동작: '+(m?.expected??x.expected)+'\n확인한 현상: '+(m?.actual??x.actual)+
      (x.steps.length?'\n문제가 발생하는 순서\n'+x.steps.map((s,j)=>(j+1)+'. '+s).join('\n'):'')+
      (m?.errorMessage?'\n오류 메시지: '+m.errorMessage:'')+(m?.afterWork?'\n발생 전 작업: '+m.afterWork:'');
  });
  section('발생한 문제',problems.join('\n\n'));
  const evidence:string[]=[];const seen=new Set<string>();
  for(const i of issues)for(const c of i.candidates?.length?i.candidates:i.file?[{path:i.file,line:i.line,reason:i.candidate??'관련 위치 확인 필요',side:'after' as const}]:[]){
    const key=c.path+':'+c.line;if(seen.has(key))continue;seen.add(key);
    const change='change' in c?c.change:undefined;
    let excerpt='';
    if(includeCode){
      const oldPath=analysis?.changes.find(x=>x.path===c.path)?.oldPath??c.path;
      const old=a?.files.find(f=>f.path===oldPath)?.text??'',next=target?.files.find(f=>f.path===c.path)?.text??'';
      const radius=Math.max(1,Math.min(20,codeRadius));
      const rows=alignDiff(lineDiff(old,next).parts).filter(r=>(r.old&&Math.abs(r.old.line-(change?.beforeLine??c.line))<=radius)||
        (r.next&&Math.abs(r.next.line-(change?.afterLine??c.line))<=radius));
      excerpt=rows.flatMap(r=>[
        ...(r.old?.kind==='removed'?['- '+r.old.line+' '+r.old.text]:[]),
        ...(r.next?.kind==='added'?['+ '+r.next.line+' '+r.next.text]:r.next?.kind==='same'?['  '+r.next.line+' '+r.next.text]:[])
      ]).slice(0,60).join('\n');
    }
    const reason=c.reason.startsWith(key)?c.reason.slice(key.length).replace(/^[ ·]+/,''):c.reason;
    evidence.push(key+' · '+reason+(excerpt?'\n코드 발췌 (− 변경 전 / + 변경 후)\n'+excerpt:''));
    if(evidence.length>=6)break;
  }
  section('확인된 변경 사항',evidence.join('\n\n')+(evidence.length?'\n위치는 원인 후보입니다. 실제 동작과 대조해 주세요.':''));
  section('수정 요청','기대한 동작이 되도록 관련 부분을 우선 확인해 주세요. 전체를 이전 버전으로 되돌리지 마세요.'+
    (plan?'\n수정 범위: '+scopeLabels[plan.scope]+(plan.allowedFiles.length?'\n수정 허용 파일: '+plan.allowedFiles.join(', '):'')+
      (plan.protectedFiles.length?'\n유지할 파일: '+plan.protectedFiles.join(', '):'')+
      (plan.notes?'\n추가 요청: '+plan.notes:'')+'\n'+plan.options.filter(k=>['design','data','unrelated','libraries'].includes(k)).map(k=>optionLabels[k]).join('\n'):'')+
    (issues.flatMap(i=>i.manual?.unchanged?[i.manual.unchanged]:[]).length?'\n변경하지 않을 부분: '+issues.flatMap(i=>i.manual?.unchanged?[i.manual.unchanged]:[]).join(' / '):'')+
    '\n지정한 범위 밖의 변경이 필요하면 이유와 영향을 먼저 설명해 주세요.');
  const selected=reviews.filter(f=>!f.excluded&&(f.role==='keep'||f.role==='both'));
  const checks=plan?.checks.filter(c=>c.selected)??[];
  const existing=[...new Set([...selected.filter(f=>f.category!=='added').map(f=>f.name),...checks.filter(c=>c.category!=='added').map(c=>c.label)])];
  const added=[...new Set([...selected.filter(f=>f.category==='added').map(f=>f.name),...checks.filter(c=>c.category==='added').map(c=>c.label)])];
  section('유지할 기존 기능',existing.length?existing.map(x=>'- '+x).join('\n'):'별도로 지정하지 않았습니다.');
  section('새롭게 추가한 기능',added.length?added.map(x=>'- '+x).join('\n'):'별도로 지정하지 않았습니다.');
  section('수정 후 확인 사항','위 재현 순서로 문제가 해결됐는지 확인하고, 유지하기로 한 기능도 같은 조건에서 검사해 주세요. 검사하지 못한 항목은 구분해 주세요.');
  section('결과 반환 방법','변경한 파일과 코드, 원인으로 확인된 내용, 수정 이유와 실제 검사 결과를 알려 주세요.');
  return redact(sections.map(([name,body])=>'['+name+']\n'+body).join('\n\n'));
}

export function needsKeepConfirmation(b:Bundle,before:string,after:string,analysis?:Analysis) {
  const reviews=b.featureReviews[pairKey(before,after)]??[];
  const plan=savedPlanFor(b,before,after);
  const candidates=(analysis?.universal?.features.length??0)>0||reviews.length>0||b.scenarios.length>0;
  const selected=reviews.some(f=>!f.excluded&&(f.role==='keep'||f.role==='both'))||!!plan?.checks.some(c=>c.selected);
  return candidates&&!selected;
}
