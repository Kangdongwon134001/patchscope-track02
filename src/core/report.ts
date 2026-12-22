import type { Bundle } from './contracts.ts';
import type { Analysis } from './compare.ts';
import { compareRuns, latestRun, metrics, wilson95 } from './results.ts';
import { issuesFor } from './issues.ts';
import {explainIssue} from './explanations.ts';
import { esc, date, number } from '../ui/components.ts';
import { compareElements } from './visual.ts';
import {categoryLabels, optionLabels, scopeLabels, reviewRows, scopeReview, statusLabel,savedPlanFor,featureLabels} from './review-plan.ts';
import {pairKey} from './contracts.ts';
import {reviewsFor} from './feature-reviews.ts';
export function makeReport(b: Bundle, before: string, after: string, a?: Analysis,
  review?:{normal:string;fault:string;fixed:string;bc?:Analysis}) {
  const names={regression:'업데이트 후 발생한 오류',existing:'이전부터 있던 오류',resolved:'수정된 문제',pass:'정상 작동',blocked:'추가 확인 필요',incomparable:'추가 확인 필요'};
  const bv=b.versions.find(v=>v.id===before), av=b.versions.find(v=>v.id===after);
  const tests=compareRuns(latestRun(b,before),latestRun(b,after));
  const issues=issuesFor(b,before,after,a);
  const table=(heads:string[],rows:string[][]) => '<table><thead><tr>' + heads.map(h=>'<th>'+esc(h)+'</th>').join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('') : '<tr><td colspan="'+heads.length+'">기록 없음</td></tr>') + '</tbody></table>';
  const events=b.events.map(e=>e.source).filter((v,i,arr)=>arr.indexOf(v)===i);
  const changeNames={added:'추가',removed:'삭제',modified:'수정',renamed:'이름 변경'};
  const sources={user:'실제 이용',automated:'자동 시험',manual:'수동 재현',synthetic:'가상 자료'};
  const decisions={pending:'검토 대기',approved:'승인',review:'검토 대상'};
  const ids:{normal:string;fault:string;fixed:string;bc?:Analysis}=review??{normal:b.versions[0]?.id??'',fault:b.versions[1]?.id??'',fixed:b.versions[2]?.id??''};
  const plan=savedPlanFor(b,before,after), scope=scopeReview(plan,ids.bc);
  const reviewBody=new Set([ids.normal,ids.fault,ids.fixed]).size===3&&!!ids.fixed?
    '<h2>A·B·C 수정 완료 확인</h2>'+table(['기능','구분','A','B','C','확인 결과'],
      reviewRows(b,ids.normal,ids.fault,ids.fixed).map(r=>[r.name,categoryLabels[r.category],
        r.category==='added'&&r.a==='missing'?'추가 전':statusLabel[r.a],statusLabel[r.b],statusLabel[r.c],r.result]))+
      (ids.bc?'<p>파일 조건 확인 · 허용 범위 밖 '+esc(scope.outside.join(', '))+' · 유지 파일 변경 '+esc(scope.protected.join(', '))+
        ' · 의존성 파일 변경 '+esc(scope.libraries.join(', '))+'</p>':'<p>파일 범위 변경은 수정 완료 확인 화면에서 별도로 검사할 수 있습니다.</p>'):'';
  const planBody=plan?'<h2>수정 범위와 유지 조건</h2><p>'+esc(scopeLabels[plan.scope])+'</p>'+
    table(['구분','유지할 항목'],plan.checks.filter(x=>x.selected).map(x=>[categoryLabels[x.category],x.label]))+
    '<p>'+esc(plan.options.map(k=>optionLabels[k]).join(' · '))+'</p><p>수정 허용 파일 · '+esc(plan.allowedFiles.join(', ')||'별도 지정 없음')+
    '</p><p>유지할 파일 · '+esc(plan.protectedFiles.join(', ')||'별도 지정 없음')+'</p><p>'+esc(plan.notes)+'</p>':'';
  const featureBody=a?.universal?'<h2>프로젝트 구조와 분석한 기능 후보</h2><p>언어 · '+esc(a.universal.after.languages.join(', ')||'확인되지 않음')+
    ' / 환경 · '+esc(a.universal.after.frameworks.join(', ')||'확인되지 않음')+
    ' / 구문 분석 '+a.universal.after.analyzed+'개 / 전체 '+a.universal.after.total+'개</p>'+
    '<p>기능 후보는 코드 근거이며 정상 작동 여부는 별도 확인이 필요합니다.</p>'+
    table(['기능','분류','코드 근거','수정 조건'],reviewsFor(b,before,after,a.universal).filter(f=>!f.excluded).map(f=>[
      f.name,featureLabels[f.category],f.description,({none:'없음',keep:'유지',fix:'수정',both:'문제 수정 및 나머지 유지'})[f.role]])):'';
  const featureChecks=table(['버전','기능','직접 확인','메모'],b.featureChecks.filter(x=>x.pair===pairKey(before,after)).map(x=>[
    b.versions.find(v=>v.id===x.versionId)?.label??x.versionId,
    b.featureReviews[x.pair]?.find(f=>f.id===x.featureId)?.name??x.featureId,
    ({pass:'정상 작동 확인',fail:'문제 발생 확인',unknown:'확인 필요',absent:'해당 버전에 없음',unsupported:'검사 방식 미지원'})[x.result],x.note]));
  const body='<h1>검사 결과 보고서</h1><p>'+esc(b.project.name)+' · '+esc(bv?.label ?? '미선택')+' → '+esc(av?.label ?? '미선택')+
    ' · '+esc(date(new Date().toISOString()))+'</p><h2>검증 환경</h2><p>'+esc(latestRun(b,after)?.environment ?? '브라우저 정적 분석 · 실행 결과 없음')+'</p>'+
    '<h2>변경 파일</h2>'+table(['파일','변경','추가 줄','삭제 줄'],(a?.changes ?? []).map(c=>[c.oldPath?c.oldPath+' → '+c.path:c.path,changeNames[c.kind],String(c.added),String(c.removed)]))+
    '<h2>기존 기능 작동 확인</h2>'+table(['기능','확인 결과','추가 확인'],tests.map(t=>[t.name,names[t.verdict],
      issues.find(i=>i.scenario===t.id)?explainIssue(b,before,after,issues.find(i=>i.scenario===t.id)!).actual:'—']))+
    '<h2>문제 및 점검 권고</h2>'+table(['문제','확인한 내용','확인할 부분','검토 상태'],issues.map(i=>{
      const x=explainIssue(b,before,after,i);
      return [x.headline,x.summary,x.check,({open:'미검토',review:'검토 중',fixed:'수정 확인'} as const)[b.issues[i.key]?.status??'open']];
    }))+
    featureBody+planBody+reviewBody+'<h2>기능 직접 확인 기록</h2>'+featureChecks+
    '<h2>직접 확인한 기록</h2><p>자동 검사와 구분하여 사용자가 입력한 기록입니다.</p>'+table(['버전','기능','결과','메모'],b.observations.map(o=>[
      b.versions.find(v=>v.id===o.versionId)?.label??'버전 없음',b.scenarios.find(s=>s.id===o.scenarioId)?.name??'기능 없음',
      o.result==='pass'?'정상 작동':o.result==='fail'?'작동하지 않음':'판단하지 못함',o.note]))+
    '<h2>AI 검토 제안</h2><p>외부 검토 결과를 가져온 제안입니다. 원인은 재시험으로 확인합니다.</p>'+
    table(['문제','가설','권장 재시험'],issues.filter(i=>b.aiReviews[i.key]).map(i=>[i.title,b.aiReviews[i.key].hypothesis,b.aiReviews[i.key].test]))+
    '<h2>화면 비교</h2>'+table(['화면','검토 상태','요소 변경'],b.visuals.map(v=>{
      const d=v.elementsBefore&&v.elementsAfter?compareElements(v.elementsBefore,v.elementsAfter):undefined;
      return [v.name,decisions[v.decision],d?'추가 '+d.added.length+' · 삭제 '+d.removed.length+' · 위치·크기 '+d.moved.length:'기록 없음'];
    }))+
    '<h2>행동 기록</h2>'+table(['자료 구분','버전','기능','세션','완료율','완료율 95% 구간','오류 세션 비율'],events.flatMap(source=>
      [...new Set(b.events.filter(e=>e.source===source).map(e=>e.version))].flatMap(version=>
        [...new Set(b.events.filter(e=>e.source===source&&e.version===version).map(e=>e.feature))].map(feature=>{
          const m=metrics(b.events.filter(e=>e.source===source&&e.version===version&&e.feature===feature));
          const ci=wilson95(m.completed,m.ended);
          return [sources[source],version,feature,String(m.sessions),number(m.completionRate)+'%',ci?number(ci[0])+'–'+number(ci[1])+'%':'—',number(m.errorRate)+'%'];
        }))))+
    '<h2>분석 범위</h2><p>관련 코드 위치는 원인을 확인할 후보입니다. 실행하지 않았거나 조건이 다른 검사는 판정에서 제외합니다. 화면 차이와 이용 기록의 변화는 추가 검토가 필요합니다. Wilson 구간은 각 세션이 독립이라고 가정합니다. 반복 이용에서는 이 가정이 성립하지 않을 수 있습니다.</p>';
  return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>PatchScope 검증 보고서</title><style>'+
    'body{font:15px/1.6 system-ui,sans-serif;color:#202a39;max-width:1000px;margin:36px auto;padding:0 24px}h1{font-size:28px}h2{margin-top:32px;border-bottom:1px solid #d5dae1}table{width:100%;border-collapse:collapse;overflow-wrap:anywhere}th,td{text-align:left;border-bottom:1px solid #d5dae1;padding:8px}th{background:#f2f4f7}@media print{body{margin:0}tr{break-inside:avoid}}'+
    '</style></head><body>'+body+'</body></html>';
}
