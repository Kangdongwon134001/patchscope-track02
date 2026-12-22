import {type Bundle} from './contracts.ts';
import {reviewsFor} from './feature-reviews.ts';
import type { Analysis } from './compare.ts';
import { compareRuns, latestRun, relatedCandidates } from './results.ts';
import {manualCandidates, type ManualIssue, type CodeCandidate} from './code-evidence.ts';
export type Issue = {key:string; title:string; kind:string; priority:'high'|'medium'; file:string; line:number; evidence:string; state:'new'|'existing'|'resolved'; scenario?:string; candidate?:string; manual?:ManualIssue; candidates?:CodeCandidate[]};
export function issuesFor(b: Bundle, before: string, after: string, analysis?: Analysis): Issue[] {
  const issues: Issue[] = [];
  if (analysis) for (const state of ['new','existing','resolved'] as const) for (const f of analysis.findings[state]) {
    issues.push({key:'static:' + f.key,title:f.message,kind:f.kind,priority:'high',file:f.file,line:f.line,
      evidence:'실행 전 코드 확인 · ' + f.file + ':' + f.line,state});
  }
  for (const c of compareRuns(latestRun(b,before),latestRun(b,after))) {
    if (!['regression','existing','resolved'].includes(c.verdict)) continue;
    const incident=c.after?.incidents.find(i=>i.type==='exception' || i.type==='request' || i.type==='console');
    const candidate=relatedCandidates(c.after,analysis,b.versions.find(v=>v.id===after),b.scenarios.find(s=>s.id===c.id),b.versions.find(v=>v.id===before))[0];
    issues.push({key:'test:' + c.id,title:c.name,kind:'test',priority:c.verdict==='regression'?'high':'medium',
      file:candidate?.path || incident?.file || '',line:candidate?.line || incident?.line || 0,
      evidence:c.verdict==='regression'?'같은 순서에서 수정 전 검사는 통과했고 수정 후 검사는 실패했습니다.':
        c.verdict==='resolved'?'같은 순서에서 수정 전 검사는 실패했고 수정 후 검사는 통과했습니다.':
        '같은 순서에서 두 버전 모두 기대한 결과를 확인하지 못했습니다.',
      state:c.verdict==='regression'?'new':c.verdict==='resolved'?'resolved':'existing',scenario:c.id,
      ...(candidate ? {candidate:candidate.path + ':' + candidate.line + (candidate.symbol?' · ' + candidate.symbol:'')+' · '+candidate.reason} : {})});
  }
  for(const m of b.manualIssues??[]) {
    if(m.before!==before||m.after!==after)continue;
    const linked=m.featureId?reviewsFor(b,before,after,analysis?.universal).find(f=>f.id===m.featureId):undefined;
    const current=linked?{...m,feature:linked.name}:m;
    const candidates=manualCandidates(current,analysis,b.versions.find(v=>v.id===after),b.versions.find(v=>v.id===before));
    const first=candidates[0];
    issues.push({key:'manual:'+m.id,title:current.feature,kind:'manual',priority:'medium',file:first?.path??'',
      line:first?.line??0,evidence:'사용자가 직접 입력한 현상 · 자동 검사 미확인',state:'new',
      manual:current,candidates,...(first?{candidate:first.path+':'+first.line+' · '+first.reason}:{})});
  }
  return issues.sort((a,b) => (a.state==='new'?0:a.state==='existing'?1:2)-(b.state==='new'?0:b.state==='existing'?1:2));
}
