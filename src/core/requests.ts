import {pairKey, type Bundle} from './contracts.ts';
import type {Issue} from './issues.ts';
import type {Analysis} from './compare.ts';
import {compareRuns, latestRun} from './results.ts';
import {explainIssue} from './explanations.ts';
import {categoryLabels, optionLabels, scopeLabels, featureLabels, savedPlanFor} from './review-plan.ts';
import {lineDiff,alignDiff} from './diff.ts';
export {explainIssue} from './explanations.ts';

// Best effort. The user must review the editable text before sharing.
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
export function makeFixRequest(b:Bundle, before:string, after:string, issues:Issue[], includeCode=false, analysis?:Analysis, codeRadius=2) {
  const tests=compareRuns(latestRun(b,before),latestRun(b,after));
  const bv=b.versions.find(v=>v.id===before), av=b.versions.find(v=>v.id===after);
  const parts=issues.map((i,index)=>{
    const t=tests.find(x=>x.id===i.scenario), x=explainIssue(b,before,after,i);
    const steps=x.steps.map((s,n)=>(n+1)+'. '+s).join('\n')||'검사 동작 순서를 추가로 확인해 주세요.';
    const source=includeCode&&i.file&&i.line?av?.files.find(f=>f.path===i.file)?.text:undefined;
    const oldPath=analysis?.changes.find(c=>c.path===i.file)?.oldPath??i.file;
    const old=includeCode&&i.file?bv?.files.find(f=>f.path===oldPath)?.text:undefined;
    const radius=Math.max(1,Math.min(20,codeRadius));
    const rows=source!==undefined?alignDiff(lineDiff(old??'',source).parts):[];
    const near=rows.filter(r=>(!!r.next&&Math.abs(r.next.line-i.line)<=radius)||(!!r.old&&Math.abs(r.old.line-i.line)<=radius));
    const snippet=near.flatMap(r=>r.old?.kind==='removed'?['- '+r.old.line+' '+r.old.text]:
      r.next?.kind==='added'?['+ '+r.next.line+' '+r.next.text]:r.next?['  '+r.next.line+' '+r.next.text]:[]).slice(0,80).join('\n');
    const observed=i.manual?'사용자가 입력한 현상 · '+i.manual.actual:
      t?.after?.status==='fail'||t?.after?.status==='pass'?x.actual:
      '코드 검사에서 발견했습니다. 화면 동작은 추가 확인이 필요합니다.';
    const feature=i.manual?(i.manual.feature+(i.manual.part?' · '+i.manual.part:'')):b.scenarios.find(s=>s.id===i.scenario)?.name??i.title;
    return (issues.length>1?'문제 '+(index+1)+'\n':'')+
      '[문제가 발생한 기능]\n'+feature+'\n\n[기존 정상 동작]\n'+x.before+
      '\n\n[기대한 동작]\n'+x.expected+'\n\n[현재 발생한 문제]\n'+observed+
      (i.manual?.errorMessage?'\n오류 메시지 · '+i.manual.errorMessage:'')+
      '\n\n[문제 재현 방법]\n'+steps+'\n\n[우선 확인할 변경 사항]\n'+
      '변경 파일과 위치 · '+(i.file?i.file+(i.line?':'+i.line:''):'확인되지 않음')+'\n'+
      '확인할 근거 · '+(i.candidate??'기능과 연결되는 변경 위치를 확인하지 못했습니다. 관련 코드를 직접 조사해 주세요.')+
      '\n\n[수정 요구사항]\n수정 대상 버전 '+(av?.label??'수정 후')+'에서 원인을 조사하고 기대한 동작을 회복해 주세요. 업데이트로 추가된 기능은 유지하고 관련 부분을 중심으로 수정해 주세요.'+
      '\n\n[수정 완료 조건]\n위 순서와 같은 조건에서 기대한 동작을 다시 확인해 주세요. 이전에 통과한 기능도 확인하고 수정한 파일과 이유, 재검사 결과를 알려 주세요.'+
      (snippet?'\n\n코드 발췌(선택 포함)\n− 수정 전 / + 수정 후\n'+snippet:'')+
      (i.manual?.afterWork?'\n문제가 나타나기 전 작업 · '+i.manual.afterWork:'')+
      (i.manual?.unchanged?'\n변경하지 않을 부분 · '+i.manual.unchanged:'')+
      (i.manual?.screenshot?'\n화면 자료는 요청서를 보내기 전에 직접 확인하고 필요한 경우 별도로 첨부해 주세요.':'');
  });
  const selected=new Set(issues.map(i=>i.scenario));
  const maintained=tests.filter(t=>t.before?.status==='pass'&&t.after?.status==='pass'&&!selected.has(t.id)).map(t=>t.name).slice(0,12);
  const plan=savedPlanFor(b,before,after);
  const features=(b.featureReviews[pairKey(before,after)]??[]).filter(f=>!f.excluded&&f.role!=='none');
  const chosen=plan?.checks.filter(c=>c.selected)??[];
  const featureKeep=features.filter(f=>f.role==='keep'||f.role==='both').map(f=>featureLabels[f.category]+' · '+f.name+(f.description?' · '+f.description:'')+(f.role==='both'?' · 정상 동작은 유지하고 문제 동작만 수정':''));
  const featureFix=features.filter(f=>f.role==='fix'||f.role==='both').map(f=>f.name+(f.description?' · '+f.description:''));
  const related=issues.flatMap(i=>{
    const candidates=i.candidates?.length?i.candidates:i.file?[{path:i.file,line:i.line,reason:i.candidate??'검사 기록에서 연결한 위치',side:'after' as const}]:[];
    return candidates.map(c=>{
      const change=analysis?.changes.find(x=>x.path===c.path);
      const symbols=change?.symbols.filter(s=>s.name===c.symbol||
        (c.line>0&&Math.abs((c.side==='before'?s.beforeLine:s.afterLine)-c.line)<=8)).slice(0,5)??[];
      const positions=symbols.map(s=>s.name+' (수정 전 '+(s.beforeLine||'없음')+'행, 수정 후 '+(s.afterLine||'없음')+'행)').join(', ');
      const kind=change?({added:'파일 추가',removed:'파일 삭제',modified:'파일 수정',renamed:'파일 이름 변경'}[change.kind]):'파일 변경 여부 확인 필요';
      return c.path+(c.line?':'+c.line:'')+' · '+(c.side==='before'?'수정 전 위치':'수정 후 위치')+
        '\n'+kind+(positions?' · '+positions:'')+'\n추천 이유 · '+c.reason;
    });
  });
  const keep=featureKeep.length?featureKeep.join('\n'):chosen.length?chosen.map(c=>categoryLabels[c.category]+' · '+c.label).join('\n'):
    maintained.length?maintained.join(', '):'기존 기능 중 아직 확인하지 않은 항목은 추가로 검사해 주세요.';
  const language=analysis?.universal?.after.languages.join(', ')||([...new Set((av?.files??[]).flatMap(f=>{
    const ext=f.path.split('.').at(-1)?.toLowerCase();
    const names:Record<string,string>={js:'JavaScript',jsx:'JavaScript',ts:'TypeScript',tsx:'TypeScript / JSX',vue:'Vue',html:'HTML',css:'CSS',py:'Python',java:'Java',c:'C',h:'C',cpp:'C++',cc:'C++',cs:'C#'};
    return ext&&names[ext]?[names[ext]]:[];
  }))].join(', ')||'확인되지 않음');
  const changes=analysis?.changes.slice(0,15).map(c=>c.path+' · '+({added:'추가',removed:'삭제',modified:'변경',renamed:'이동'}[c.kind])+
    (c.symbols.length?' · '+c.symbols.slice(0,5).map(s=>s.name).join(', '):'')).join('\n');
  const scope=plan?('\n\n[수정 범위]\n'+scopeLabels[plan.scope]+
    (plan.allowedFiles.length?'\n수정 허용으로 지정한 파일 · '+plan.allowedFiles.join(', '):'')+
    (plan.protectedFiles.length?'\n유지하도록 지정한 파일 · '+plan.protectedFiles.join(', '):'')+
    '\n'+plan.options.map(k=>'- '+optionLabels[k]).join('\n')+
    (plan.notes?'\n추가 요청 · '+plan.notes:'')+
    (plan.allowedFiles.some(p=>plan.protectedFiles.includes(p))?'\n같은 파일에 허용과 유지 조건이 있습니다. 수정 전에 충돌을 설명해 주세요.':'')+
    '\n지정한 범위 밖의 파일을 바꿔야 한다면 먼저 필요한 이유와 변경 범위를 설명하고, 영향을 받는 기능을 같은 조건으로 다시 검사해 주세요.'+
    '\n유지 조건과 수정에 필요한 변경이 충돌하면 먼저 이유와 대안을 설명해 주세요.'):
    '\n\n[수정 범위]\n프로그램 B를 기준으로 관련 부분부터 검토해 주세요. 다른 파일이나 화면을 바꿔야 한다면 먼저 이유와 변경 범위를 설명하고 영향을 받는 기능을 같은 조건으로 다시 검사해 주세요.';
  return redact('[작업 목적]\n프로그램 업데이트 이후 발견된 문제를 조사하고 수정해 주세요. 수정 대상 프로그램의 소스와 함께 검토해 주세요.\n\n[프로그램 정보]\n'+
    '프로그램명: '+b.project.name+'\n기존 버전 A: '+(bv?.label??'수정 전')+'\n수정 대상 B: '+(av?.label??'수정 후')+
    '\n사용 언어: '+language+
    (analysis?.universal?'\n개발 환경: '+(analysis.universal.after.frameworks.join(', ')||'확인되지 않음')+
      '\n분석한 기능 후보: '+(analysis.universal.features.filter(f=>f.present.after).slice(0,20).map(f=>f.name).join(', ')||'없음'):'')+
    (featureFix.length?'\n\n[수정할 기능]\n'+featureFix.join('\n'):'')+
    '\n프로그램 A는 기존 동작의 참고 자료입니다. 프로그램 B를 기준으로 수정하고 A로 전체를 되돌리지 마세요.'+
    (analysis?'\n\n[수정 전후 비교 결과]\n'+(changes||'변경 파일이 없습니다.'):'')+
    '\n\n'+parts.join('\n\n')+
    '\n\n[관련 코드 분석]\n'+(related.join('\n\n')||'관련 위치가 확인되지 않았습니다. 원인을 직접 조사해 주세요.')+
    '\n위치는 원인 후보입니다. 변경 전후 코드와 실제 동작을 함께 확인해 주세요.'+
    '\n\n[수정 목표]\n입력한 기대 동작을 복구하고 수정한 버전에서 같은 순서로 확인해 주세요.'+
    '\n\n[유지할 기능]\n'+keep+
    '\n확인된 기능은 같은 조건으로 다시 검사하고, 미검사 항목은 직접 확인해 주세요.'+scope+
    '\n\n[수정 후 검사]\n최초 문제 해결 여부, 기존 기능과 추가 기능의 유지 여부, 새 문제 발생 여부를 확인해 주세요. 변경한 파일과 이유, 검사하지 못한 항목을 알려 주세요.'+
    '\n\n[함께 전달할 파일]\n수정 대상 B의 소스와 필요한 실행 설정을 전달하세요. 아래 관련 파일은 우선 확인할 후보입니다.\n'+
    ([...new Set(issues.map(i=>i.file).filter(Boolean))].join('\n')||'관련 파일을 직접 확인하세요.')+
    '\n\n[최종 반환 요청]\n수정된 코드와 변경 파일 목록, 실제 원인, 유지 조건 확인 결과, 새 문제와 추가 확인 사항을 알려 주세요.'+
    '\n\n확인된 사실과 원인 가설을 구분해 주세요.');
}
