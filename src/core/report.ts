import type { Bundle } from './contracts.ts';
import type { Analysis } from './compare.ts';
import { compareRuns, latestRun, metrics, wilson95 } from './results.ts';
import { issuesFor } from './issues.ts';
import { esc, date, number } from '../ui/components.ts';
import { compareElements } from './visual.ts';
export function makeReport(b: Bundle, before: string, after: string, a?: Analysis) {
  const names={regression:'업데이트 후 발생한 오류',existing:'이전부터 있던 오류',resolved:'수정된 문제',pass:'정상 작동',blocked:'추가 확인 필요',incomparable:'추가 확인 필요'};
  const bv=b.versions.find(v=>v.id===before), av=b.versions.find(v=>v.id===after);
  const tests=compareRuns(latestRun(b,before),latestRun(b,after));
  const issues=issuesFor(b,before,after,a);
  const table=(heads:string[],rows:string[][]) => '<table><thead><tr>' + heads.map(h=>'<th>'+esc(h)+'</th>').join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('') : '<tr><td colspan="'+heads.length+'">기록 없음</td></tr>') + '</tbody></table>';
  const events=b.events.map(e=>e.source).filter((v,i,arr)=>arr.indexOf(v)===i);
  const body='<h1>검사 결과 보고서</h1><p>'+esc(b.project.name)+' · '+esc(bv?.label ?? '미선택')+' → '+esc(av?.label ?? '미선택')+
    ' · '+esc(date(new Date().toISOString()))+'</p><h2>검증 환경</h2><p>'+esc(latestRun(b,after)?.environment ?? '브라우저 정적 분석 · 실행 결과 없음')+'</p>'+
    '<h2>변경 파일</h2>'+table(['파일','변경','추가 줄','삭제 줄'],(a?.changes ?? []).map(c=>[c.oldPath?c.oldPath+' → '+c.path:c.path,c.kind,String(c.added),String(c.removed)]))+
    '<h2>기존 기능 작동 확인</h2>'+table(['기능','확인 결과','실패 단계'],tests.map(t=>[t.name,names[t.verdict],t.after?.steps.find(s=>s.status==='fail')?.message ?? '—']))+
    '<h2>문제 및 점검 권고</h2>'+table(['문제','근거','위치','상태'],issues.map(i=>[i.title,i.evidence,i.file+(i.line?':'+i.line:''),b.issues[i.key]?.status ?? i.state]))+
    '<h2>직접 확인한 기록</h2><p>자동 검사와 구분하여 사용자가 입력한 기록입니다.</p>'+table(['버전','기능','결과','메모'],b.observations.map(o=>[
      b.versions.find(v=>v.id===o.versionId)?.label??'버전 없음',b.scenarios.find(s=>s.id===o.scenarioId)?.name??'기능 없음',
      o.result==='pass'?'정상 작동':o.result==='fail'?'작동하지 않음':'판단하지 못함',o.note]))+
    '<h2>AI 검토 제안</h2><p>외부 검토 결과를 가져온 제안입니다. 원인은 재시험으로 확인합니다.</p>'+
    table(['문제','가설','권장 재시험'],issues.filter(i=>b.aiReviews[i.key]).map(i=>[i.title,b.aiReviews[i.key].hypothesis,b.aiReviews[i.key].test]))+
    '<h2>화면 비교</h2>'+table(['화면','검토 상태','요소 변경'],b.visuals.map(v=>{
      const d=v.elementsBefore&&v.elementsAfter?compareElements(v.elementsBefore,v.elementsAfter):undefined;
      return [v.name,v.decision,d?'추가 '+d.added.length+' · 삭제 '+d.removed.length+' · 위치·크기 '+d.moved.length:'기록 없음'];
    }))+
    '<h2>행동 기록</h2>'+table(['자료 구분','버전','기능','세션','완료율','완료율 95% 구간','오류 세션 비율'],events.flatMap(source=>
      [...new Set(b.events.filter(e=>e.source===source).map(e=>e.version))].flatMap(version=>
        [...new Set(b.events.filter(e=>e.source===source&&e.version===version).map(e=>e.feature))].map(feature=>{
          const m=metrics(b.events.filter(e=>e.source===source&&e.version===version&&e.feature===feature));
          const ci=wilson95(m.completed,m.ended);
          return [source,version,feature,String(m.sessions),number(m.completionRate)+'%',ci?number(ci[0])+'–'+number(ci[1])+'%':'—',number(m.errorRate)+'%'];
        }))))+
    '<h2>분석 범위</h2><p>정적 검사와 실행 증거를 연결한 위치는 원인 후보입니다. 미실행과 조건이 다른 시험은 판정에서 제외합니다. 화면 차이와 행동 변화는 검토가 필요합니다. Wilson 구간은 세션 독립을 가정하며 반복 이용에서는 이 가정이 성립하지 않을 수 있습니다.</p>';
  return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>PatchScope 검증 보고서</title><style>'+
    'body{font:15px/1.6 system-ui,sans-serif;color:#202a39;max-width:1000px;margin:36px auto;padding:0 24px}h1{font-size:28px}h2{margin-top:32px;border-bottom:1px solid #d5dae1}table{width:100%;border-collapse:collapse;overflow-wrap:anywhere}th,td{text-align:left;border-bottom:1px solid #d5dae1;padding:8px}th{background:#f2f4f7}@media print{body{margin:0}tr{break-inside:avoid}}'+
    '</style></head><body>'+body+'</body></html>';
}
