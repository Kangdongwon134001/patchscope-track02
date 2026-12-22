import type { Scenario } from '../core/contracts.ts';
import { sourceNames } from '../core/contracts.ts';
import { lineDiff, alignDiff } from '../core/diff.ts';
import { compareRuns, latestRun, metrics, metricDelta, verdictNames, relatedCandidates, wilson95 } from '../core/results.ts';
import { issuesFor } from '../core/issues.ts';
import {describeStep, explainIssue} from '../core/explanations.ts';
import { issueCard } from './issue-card.ts';
import { compareElements } from '../core/visual.ts';
import { activeVisual, currentVersions, pages, type ViewState } from './state.ts';
import { esc, icon, mark, button, pill, empty, heading, number, date, select, field } from './components.ts';
import {easyShell,recheckView} from './easy.ts';
import {repairPlanView} from './repair-plan.ts';
import {aiView} from './ai.ts';

const action = (label:string, a:string, i?:string, cls='secondary', attrs='') => button(label,a,i,cls,attrs);
const data = (key:string,value:string) => 'data-' + key + '="' + esc(value) + '"';
const labelKind: Record<string,string> = {added:'추가',removed:'삭제',modified:'수정',renamed:'이름 변경'};
const statusClass = (v:string) => ['regression','fail','new','high','악화 경고'].includes(v)?'danger':['existing','blocked','incomparable','판정 보류'].includes(v)?'warn':['pass','resolved','개선'].includes(v)?'good':'neutral';
const badge = (v:string, cls?:string) => pill(v,cls ?? statusClass(v));
const table = (head:string[], rows:string[], emptyText='표시할 기록이 없습니다.') => '<div class="table-scroll"><table><thead><tr>'+head.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+(rows.length?rows.join(''):'<tr><td class="table-empty" colspan="'+head.length+'">'+esc(emptyText)+'</td></tr>')+'</tbody></table></div>';
const tr = (cells:string[]) => '<tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>';
const panel = (title:string, body:string, right='') => '<section class="panel"><div class="panel-head"><h2>'+esc(title)+'</h2><div>'+right+'</div></div>'+body+'</section>';
const noProject = () => empty('프로젝트를 등록하세요','두 버전의 소스와 테스트 결과를 한 작업 공간에서 비교할 수 있습니다.',
  action('새 프로젝트','new-project','plus','primary')+' '+action('시험 프로젝트 열기','examples','folder'));
function versionBar(s:ViewState) {
  if (!s.bundle) return '';
  const b=s.bundle, versions:[string,string][]=b.versions.map(v=>[v.id,v.label]);
  const opts:[string,string][]=[['','버전 선택'],...versions];
  return '<div class="version-bar"><div class="version-label">'+icon('branch',17)+'<span>비교 버전</span></div>'+
    select('before',s.settings.before,opts,'aria-label="이전 버전" data-change="before"')+'<span class="version-arrow">'+icon('arrow',17)+'</span>'+
    select('after',s.settings.after,opts,'aria-label="이후 버전" data-change="after"')+
    action('버전 등록','add-version','plus','quiet')+'<span class="bar-spacer"></span>'+
    (s.progress!==null?'<span role="status" class="progress-text">분석 '+s.progress+'%</span>':action('다시 분석','analyze','refresh','quiet'))+'</div>';
}
export function shell(s:ViewState) {
  if(s.settings.mode==='simple'||s.page==='home')return easyShell(s);
  const b=s.bundle, pageName=pages.find(p=>p[0]===s.page)?.[1] ?? '검증 개요';
  const nav=pages.map(([id,label,ico])=>'<button type="button" class="nav-item '+(s.page===id?'active':'')+'" data-action="navigate" data-page="'+id+'" '+(s.page===id?'aria-current="page"':'')+'>'+icon(ico)+'<span>'+label+'</span></button>').join('');
  return '<div class="app-shell"><aside class="sidebar"><div class="brand">'+mark+'<div><strong>PatchScope</strong><small>업데이트 검증실</small></div></div>'+
    '<div class="side-group"><div class="side-label">작업 공간</div><button class="project-switch" type="button" data-action="projects">'+icon('folder')+'<span><small>프로젝트</small><strong>'+esc(b?.project.name ?? '선택하기')+'</strong></span>'+icon('chevron',15)+'</button></div>'+
    '<nav class="side-group" aria-label="주요 메뉴"><div class="side-label">검증 도구</div>'+nav+'</nav>'+
    '<div class="side-bottom"><div class="local-indicator"><i></i> 로컬 작업 공간</div><span>PatchScope 3.1.3</span></div></aside>'+
    '<div class="workspace"><header class="topbar"><div class="crumb"><span>작업 공간</span><b>/</b><span>'+esc(b?.project.name ?? '프로젝트 없음')+'</span><b>/</b><strong>'+esc(pageName)+'</strong></div>'+
    '<div class="top-actions">'+action('간편 모드','toggle-mode','sliders','quiet')+'<button type="button" class="icon-btn" data-action="theme" aria-label="'+(s.settings.theme==='light'?'다크 모드':'라이트 모드')+'">'+icon(s.settings.theme==='light'?'moon':'sun')+'</button>'+
    action('프로젝트','projects','folder','secondary')+'</div></header><main id="main" tabindex="-1">'+versionBar(s)+
    (s.error?'<div class="notice danger" role="alert">'+esc(s.error)+action('닫기','clear-error',undefined,'quiet')+'</div>':'')+
    (s.busy?'<div class="notice" role="status">'+esc(s.busy)+'…</div>':'')+
    '<div class="view">'+view(s)+'</div></main></div></div>';
}
function overview(s:ViewState) {
  if (!s.bundle) return heading('검증 개요','업데이트 전후의 기능과 코드 변경을 한곳에서 확인합니다.')+
    '<section class="welcome"><div class="welcome-mark">'+mark+'</div><div><span class="eyebrow">프로젝트 검사</span><h2>첫 비교를 시작하세요</h2><p>프로젝트에 수정 전후 버전을 추가하면 바뀐 코드와 기능 검사 결과를 함께 확인할 수 있습니다.</p>'+
    action('새 프로젝트','new-project','plus','primary')+' '+action('시험 프로젝트 열기','examples','folder','secondary')+'</div></section>'+
    '<div class="steps">'+[['01','프로젝트 등록','폴더, ZIP, 개별 파일 또는 공개 GitHub 저장소를 선택합니다.'],['02','두 버전 비교','파일과 코드에서 달라진 부분을 확인합니다.'],['03','기능 확인','같은 순서로 실행한 검사 결과를 비교하고 보고서를 저장합니다.']].map(([n,t,d])=>'<div><span>'+n+'</span><strong>'+t+'</strong><p>'+d+'</p></div>').join('')+'</div>';
  const b=s.bundle, {before,after}=currentVersions(s);
  if (!before || !after || !s.analysis) return heading('검증 개요','비교할 이전 버전과 이후 버전을 선택하세요.',action('버전 등록','add-version','plus','primary'))+
    empty('비교 준비','최소 두 버전을 등록하고 상단에서 비교 대상을 선택하세요.',action('버전 등록','add-version','plus','primary'));
  const a=s.analysis, tests=compareRuns(latestRun(b,before.id),latestRun(b,after.id)), issues=issuesFor(b,before.id,after.id,a);
  const regs=tests.filter(t=>t.verdict==='regression').length, resolved=tests.filter(t=>t.verdict==='resolved').length;
  const failed=tests.filter(t=>t.after?.status==='fail').length;
  const stats:[string,string,string,string][]=[['수정 후 발견된 문제',String(regs),'test','danger'],['수정 후 확인 못한 기능',String(failed),'issue',failed?'danger':'neutral'],
    ['변경 파일',String(a.changes.length),'code','neutral'],['해결된 문제',String(resolved+a.findings.resolved.length),'check','good']];
  const recent=b.runs.slice().sort((x,y)=>y.createdAt.localeCompare(x.createdAt)).slice(0,5);
  return heading('전체 검사 결과','“'+before.label+'”과 “'+after.label+'”의 코드 변경과 실행 결과를 확인합니다.',action('검사 결과 보고서','go-report','report','secondary'))+
    '<div class="stat-grid">'+stats.map(([l,n,i,c])=>'<div class="stat"><div class="stat-label">'+icon(i,17)+esc(l)+'</div><strong class="'+c+'">'+esc(n)+'</strong></div>').join('')+'</div>'+
    '<div class="overview-grid">'+panel('우선 점검 항목',issues.filter(i=>i.state==='new').length?
      '<div class="issue-list">'+issues.filter(i=>i.state==='new').slice(0,8).map(i=>'<button class="issue-row" data-action="open-issue" '+data('key',i.key)+'>'+badge('신규','danger')+
        '<span><strong>'+esc(explainIssue(b,before.id,after.id,i).headline)+'</strong><small>'+esc(explainIssue(b,before.id,after.id,i).summary)+'</small></span>'+icon('arrow',16)+'</button>').join('')+'</div>':
      '<p class="panel-note">'+(tests.length?'이번 비교에서 새로 확인된 문제는 없습니다.':'아직 실행 결과가 없습니다. 두 버전의 검사 결과를 추가해 주세요.')+'</p>',
      action('전체 보기','go-issues',undefined,'quiet'))+
    panel('변경 구성','<div class="breakdown">'+(['added','modified','removed','renamed'] as const).map(k=>{
      const n=a.changes.filter(c=>c.kind===k).length;
      return '<div class="bar-row"><span>'+labelKind[k]+'</span><div class="bar-track"><i style="width:'+(a.changes.length?n/a.changes.length*100:0)+'%"></i></div><b>'+n+'</b></div>';
    }).join('')+'</div>',action('코드 비교','go-code',undefined,'quiet'))+'</div>'+
    panel('최근 실행 이력',table(['버전','실행 시각','환경','통과 / 전체'],recent.map(r=>tr([esc(b.versions.find(v=>v.id===r.versionId)?.label ?? r.versionId),esc(date(r.createdAt)),esc(r.environment),r.cases.filter(c=>c.status==='pass').length+' / '+r.cases.length])),'실행 결과를 아직 가져오지 않았습니다.'),action('테스트 센터','go-tests',undefined,'quiet'));
}
function codeView(s:ViewState) {
  const b=s.bundle, a=s.analysis, {before,after}=currentVersions(s);
  const h=heading('변경된 내용','파일과 함수에서 달라진 부분을 확인합니다. 코드를 실행하지 않고 찾은 문제는 별도로 검토하세요.');
  if (!b || !a || !before || !after) return h+empty('비교할 버전이 없습니다','두 버전을 등록하고 분석을 실행하세요.',action('프로젝트 관리','projects','folder'));
  const changes=a.changes.filter(c=>(s.changeFilter==='all'||c.kind===s.changeFilter) && (c.path+' '+(c.oldPath??'')).toLowerCase().includes(s.search.toLowerCase()));
  const c=a.changes.find(x=>x.path===s.selectedFile) ?? changes[0];
  const left=c?before.files.find(f=>f.path===(c.oldPath??c.path))?.text ?? '':'';
  const right=c?after.files.find(f=>f.path===c.path)?.text ?? '':'';
  const d=lineDiff(left,right,s.ignoreWhitespace);
  const aligned=alignDiff(d.parts), page=Math.min(s.diffPage,Math.max(0,Math.ceil(aligned.length/400)-1));
  const slice=aligned.slice(page*400,(page+1)*400);
  const cell=(v:typeof slice[number]['old'],next=false)=>'<div class="split-line '+(v?.kind??'blank')+'" '+
    (next&&v?'data-new-line="'+v.line+'"':'')+'><span>'+(v?.line??'')+'</span><code>'+esc(v?.text??'')+'</code></div>';
  const split=()=>'<div class="split"><div>'+slice.map(r=>cell(r.old)).join('')+'</div><div>'+slice.map(r=>cell(r.next,true)).join('')+'</div></div>';
  const rows=slice.flatMap(r=>{
    const cells=r.old?.kind==='same'&&r.next?.kind==='same'?[{old:r.old.line,next:r.next.line,text:r.next.text,kind:'same'}]:
      [r.old?{old:r.old.line,next:0,text:r.old.text,kind:'removed'}:null,r.next?{old:0,next:r.next.line,text:r.next.text,kind:'added'}:null].filter(x=>x!==null);
    return cells.map(v=>'<div class="diff-line '+v.kind+'" '+(v.next?'data-new-line="'+v.next+'"':'')+'><span class="line-no">'+(v.old||'')+
      '</span><span class="line-no">'+(v.next||'')+'</span><span class="line-sign">'+(v.kind==='added'?'+':v.kind==='removed'?'−':' ')+'</span><code>'+esc(v.text)+'</code></div>');
  });
  const pager=aligned.length>400?'<div class="diff-options">'+action('이전','diff-prev',undefined,'quiet')+'<span>'+ (page+1)+' / '+Math.ceil(aligned.length/400)+'</span>'+action('다음','diff-next',undefined,'quiet')+'</div>':'';
  const tree=new Map<string,typeof changes>();
  for(const x of changes) {const dir=x.path.includes('/')?x.path.slice(0,x.path.lastIndexOf('/')):'/'; const list=tree.get(dir)??[];list.push(x);tree.set(dir,list);}
  return h+'<div class="code-layout"><aside class="file-pane"><div class="pane-title">변경 파일 <b>'+changes.length+'</b></div>'+
    '<label class="search-box">'+icon('search',16)+'<input aria-label="파일 검색" data-change="file-search" value="'+esc(s.search)+'" placeholder="파일 검색"></label>'+
    select('change-filter',s.changeFilter,[['all','모든 변경'],...Object.entries(labelKind).map(([k,v])=>[k,v] as [string,string])],'aria-label="변경 종류" data-change="change-filter"')+
    '<div class="tree">'+[...tree].map(([dir,files])=>'<details open><summary>'+icon('folder',15)+esc(dir)+'</summary>'+files.map(f=>
      '<button class="tree-file '+(c?.path===f.path?'selected':'')+'" data-action="file" '+data('path',f.path)+'>'+icon('file',15)+'<span>'+esc(f.path.split('/').pop())+'</span><b class="'+f.kind+'">'+esc(f.kind[0].toUpperCase())+'</b></button>').join('')+'</details>').join('')+'</div></aside>'+
    '<section class="diff-pane">'+(c?'<div class="diff-head"><div><strong>'+esc(c.oldPath?c.oldPath+' → '+c.path:c.path)+'</strong><small>'+esc(labelKind[c.kind])+' · <b class="good">+'+c.added+'</b> / <b class="danger">−'+c.removed+'</b></small></div>'+
      '<div class="seg">'+action('분할','split',undefined,s.diffMode==='split'?'selected':'quiet')+action('통합','unified',undefined,s.diffMode==='unified'?'selected':'quiet')+'</div></div>'+
      '<div class="diff-options"><label><input type="checkbox" data-change="whitespace" '+(s.ignoreWhitespace?'checked':'')+'> 공백 변경 무시</label>'+
      (c.symbols.length?select('symbol','',[['','함수로 이동'],...c.symbols.map(x=>[String(x.afterLine||x.beforeLine),x.name] as [string,string])],'aria-label="함수로 이동" data-change="symbol"'):'')+'</div>'+
      (c.details.length?'<details class="detail-list"><summary>화면·설정 변경 '+c.details.length+'건</summary><ul>'+c.details.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></details>':'')+
      (d.limited?'<p class="panel-note">큰 파일 또는 바이너리는 줄 비교를 생략했습니다.</p>':(s.diffMode==='split'?split(): '<div class="unified">'+rows.join('')+'</div>')+pager):
      empty('변경 파일 없음','두 버전이 동일하거나 현재 필터에 맞는 파일이 없습니다.'))+'</section></div>';
}
function testsView(s:ViewState) {
  const h=heading('기능 검사','같은 순서로 두 버전을 검사하고, 어느 단계에서 결과가 달라졌는지 확인합니다.',
    action(s.bridgeConnected?'실행기 연결됨':'자동 검사 실행기 연결','connect-bridge','branch')+action('검사할 동작 만들기','new-scenario','plus','primary')+action('저장된 검사 결과 불러오기','import-run','upload'));
  if (!s.bundle) return h+noProject();
  const b=s.bundle, tests=compareRuns(latestRun(b,s.settings.before),latestRun(b,s.settings.after)), results=new Map(tests.map(t=>[t.id,t]));
  const rows=b.scenarios.map(sc=>{
    const r=results.get(sc.id);
    const failed=r?.after?.steps.findIndex(x=>x.status==='fail')??-1;
    const raw=r?.after?.steps.find(x=>x.status==='fail')?.message || r?.after?.incidents.find(i=>i.type!=='layout')?.message;
    return tr(['<button class="link-btn" data-action="edit-scenario" '+data('id',sc.id)+'>'+esc(sc.name)+'</button><small>'+sc.viewport.width+' × '+sc.viewport.height+'</small>',
      String(sc.steps.length),r?badge(r.flaky?'반복 결과가 다름':verdictNames[r.verdict],r.flaky?'warn':statusClass(r.verdict)):badge('아직 검사하지 않음'),
      (failed>=0?'수정 후 '+(failed+1)+'단계에서 확인하지 못했습니다.':raw?'실행 중 오류가 기록되었습니다.':'—')+
        (raw?'<details><summary>실행 기록 보기</summary><pre>'+esc(raw.replace(/\x1b\[[0-9;]*m/g,''))+'</pre></details>':''),
      action('편집','edit-scenario',undefined,'quiet',data('id',sc.id))]);
  });
  const selected=b.scenarios.find(x=>x.id===s.scenarioId), result=tests.find(x=>x.id===s.scenarioId);
  return h+panel('검사할 동작',table(['이름 / 화면 크기','단계 수','확인 결과','추가 확인',''],rows,'검사할 동작을 추가하거나 예시를 불러오세요.'),
    action('검사할 동작 불러오기','import-scenarios','upload','quiet')+action('검사할 동작 저장','export-scenarios','download','quiet'))+
    panel('일괄 실행','<div class="panel-note"><div class="inline-actions">'+action('두 버전 실행','run-bridge','play','primary')+
      action('각 2회 반복','repeat-bridge','refresh')+'</div><p>연결한 로컬 실행기가 두 폴더에서 같은 동작을 확인합니다. 반복 실행하면 결과가 달라지는지도 살펴봅니다.</p></div>')+
    (selected&&result?.after?panel('실행 상세 · '+selected.name,
      table(['단계','상태','시간','내용'],result.after.steps.map((v,i)=>tr([esc(selected.steps[i]?describeStep(selected.steps[i]):'확인 단계'),badge(v.status==='pass'?'통과':v.status==='fail'?'확인 못함':'아직 검사하지 않음',v.status==='fail'?'danger':v.status==='pass'?'good':'neutral'),number(v.durationMs,0)+' ms',v.message?'<details><summary>실행 기록 보기</summary><pre>'+esc(v.message)+'</pre></details>':'—'])))):
      '')+
    panel('파일로 실행','<div class="panel-note"><p>검사할 동작을 파일로 저장한 뒤, 신뢰할 수 있는 웹 프로그램에서 로컬 실행기를 사용하세요. 두 버전에 같은 파일을 적용하고 결과 파일을 각각 불러옵니다.</p>'+
      '<pre>npm run runner -- --trust --root &quot;프로젝트폴더&quot; --scenarios &quot;tests.json&quot; --version 버전ID --out result.json</pre>'+
      '<p>브라우저에서 업로드한 코드는 실행하지 않습니다. 실행기 설치와 격리 방법은 README를 참고하세요.</p></div>');
}
function visualView(s:ViewState) {
  const h=heading('화면 비교','같은 화면의 이전·이후 이미지를 비교하고 변경을 검토합니다.',
    action('실행 결과에서 추가','visual-from-run','test')+action('이미지 추가','new-visual','plus','primary'));
  if (!s.bundle) return h+noProject();
  const pair=activeVisual(s), r=s.visualResult;
  const list=select('visual',s.visualId,[['','비교 화면 선택'],...s.bundle.visuals.map(v=>[v.id,v.name] as [string,string])],'aria-label="비교 화면" data-change="visual"');
  if (!pair) return h+panel('비교 화면', '<div class="panel-note">'+list+'</div>'+empty('비교 이미지가 없습니다','이전·이후 스크린샷을 추가하거나 실행 결과에서 가져오세요.',action('이미지 추가','new-visual','plus')));
  const elements=pair.elementsBefore && pair.elementsAfter?compareElements(pair.elementsBefore,pair.elementsAfter):undefined;
  const position=(e:{x:number;y:number;width:number;height:number})=>[e.x,e.y,e.width,e.height].map(n=>number(n,1)).join(' · ');
  const elementRows=elements?[
    ...elements.added.map(e=>tr([badge('추가'),esc(e.key),'—',position(e)])),
    ...elements.removed.map(e=>tr([badge('삭제'),esc(e.key),position(e),'—'])),
    ...elements.moved.map(e=>tr([badge('위치·크기'),esc(e.after.key),position(e.before),position(e.after)])),
  ]:[];
  const elementPanel=elements?panel('요소 변경','<div class="panel-note">추가 '+elements.added.length+' · 삭제 '+elements.removed.length+' · 위치·크기 '+elements.moved.length+
    ' · 좌표 x, y, 너비, 높이</div>'+table(['변경','요소','이전','이후'],elementRows.slice(0,50),'요소 변경이 없습니다.')):
    panel('요소 변경','<div class="panel-note">실행 결과에 요소 위치 기록이 있을 때 비교할 수 있습니다.</div>');
  return h+panel('비교 화면','<div class="visual-controls">'+list+
    '<label>민감도 <input type="range" min="0" max="0.5" step="0.05" value="'+s.visualThreshold+'" data-change="visual-threshold"></label>'+
    action('실행 결과에서 추가','visual-from-run','test','quiet')+'</div>'+
    '<div class="visual-meta">'+(r?badge('변경 픽셀 '+number(r.percent,2)+'%','neutral')+pill(r.width+' × '+r.height)+
    (r.dimensionsChanged?badge('크기 변경','warn'):''):'<span>이미지 비교 중</span>')+
    '<span class="bar-spacer"></span>'+action('슬라이더','visual-slider',undefined,s.visualMode==='slider'?'selected':'quiet')+
    action('차이 강조','visual-diff',undefined,s.visualMode==='diff'?'selected':'quiet')+'</div>'+
    '<div class="visual-stage">'+(s.visualMode==='diff'&&r?'<img alt="변경 픽셀 강조" src="'+esc(r.diff)+'">':
      '<div class="image-stack"><img alt="이후 화면" src="'+esc(pair.after)+'"><div class="image-clip" style="width:'+s.slider+'%"><img alt="이전 화면" src="'+esc(pair.before)+'"></div><i style="left:'+s.slider+'%"></i></div>')+'</div>'+
    (s.visualMode==='slider'?'<label class="slider-label">비교 경계 <input type="range" min="0" max="100" value="'+s.slider+'" data-change="slider"></label>':'')+
      '<div class="visual-controls"><span>검토 상태 '+badge(pair.decision==='pending'?'대기':pair.decision==='approved'?'승인':'검토 대상')+'</span><span class="bar-spacer"></span>'+
        action('승인','approve-visual','check','secondary')+action('검토 대상','review-visual','issue','secondary')+action('삭제','delete-visual','trash','quiet')+'</div>')+elementPanel;
}
function behaviorView(s:ViewState) {
  const h=heading('행동 분석','자료 출처와 조건을 구분해 버전별 지표를 비교합니다.',
    action('가상 자료 추가','demo-trace','chart')+action('기록 가져오기','import-trace','upload','primary'));
  if (!s.bundle) return h+noProject();
  const b=s.bundle, sourceEvents=b.events.filter(e=>e.source===s.source), projects=[...new Set(sourceEvents.map(e=>e.project))];
  const projectLabel=(id:string)=>id===b.project.id?b.project.name:id;
  const versionLabel=(id:string)=>b.versions.find(v=>v.id===id)?.label??id;
  const project=s.traceProject||projects[0]||'';
  const events=sourceEvents.filter(e=>e.project===project&&(!s.traceFrom||e.at.slice(0,10)>=s.traceFrom)&&(!s.traceTo||e.at.slice(0,10)<=s.traceTo));
  const features=[...new Set(events.map(e=>e.feature))], levels=[...new Set(events.map(e=>e.level).filter((x):x is string=>!!x))];
  const feature=s.feature, level=s.level;
  const filtered=events.filter(e=>(!feature||e.feature===feature)&&(!level||e.level===level));
  const bv=b.versions.find(v=>v.id===s.settings.before)?.label, av=b.versions.find(v=>v.id===s.settings.after)?.label;
  const versions=[...new Set(filtered.map(e=>e.version))].sort();
  const defaultVersion=(label:string|undefined,id:string, fallback:number) => versions.includes(id)?id:versions.includes(label??'')?label!:versions[fallback]??'';
  const before=versions.includes(s.traceBefore)?s.traceBefore:defaultVersion(bv,s.settings.before,0);
  const after=versions.includes(s.traceAfter)?s.traceAfter:defaultVersion(av,s.settings.after,1);
  const x=metrics(filtered.filter(e=>e.version===before)), y=metrics(filtered.filter(e=>e.version===after));
  const conditions=(v:string)=>[...new Set(filtered.filter(e=>e.version===v).map(e=>e.feature+'|'+(e.level??'미기록')))].sort().join(',');
  const different=!!before&&!!after&&conditions(before)!==conditions(after);
  const m:[string,number|null,number|null,'rate'|'time'|'count',boolean][]=[
    ['완료율',x.completionRate,y.completionRate,'rate',false],['중단율',x.abandonmentRate,y.abandonmentRate,'rate',true],
    ['오류 세션 비율',x.errorRate,y.errorRate,'rate',true],['조작당 오류율',x.actionErrorRate,y.actionErrorRate,'rate',true],
    ['평균 완료 시간',x.averageMs,y.averageMs,'time',true],['중앙값 완료 시간',x.medianMs,y.medianMs,'time',true]];
  const rows=m.map(([name,p,q,kind,lower])=>{
    const d=metricDelta(p,q,kind,Math.min(x.sessions,y.sessions),s.settings,lower), unit=kind==='rate'?'%':kind==='time'?' ms':'';
    return tr([esc(name),number(p)+unit,number(q)+unit,d.absolute===null?'—':(d.absolute>0?'+':'')+number(d.absolute)+(kind==='rate'?'%p':unit),
      d.relative===null?'—':(d.relative>0?'+':'')+number(d.relative)+'%',badge(d.verdict)]);
  });
  const stageRows=y.stages.map(t=>tr([esc(t.stage),String(t.reached),String(t.errors),String(t.exits),number(t.exitRate)+'%',number(t.averageMs)+' ms']));
  const interval=(successes:number,n:number)=>{const ci=wilson95(successes,n);return ci?number(ci[0])+'–'+number(ci[1])+'%':'—';};
  const bins=[0,0,0,0,0]; for(const n of y.times) bins[Math.min(4,Math.floor(n/5000))]++;
  return h+'<div class="filter-bar">'+field('자료 출처',select('source',s.source,Object.entries(sourceNames),'data-change="source"'))+
    field('프로젝트',select('traceProject',project,projects.map(x=>[x,projectLabel(x)] as [string,string]),'data-change="traceProject"'))+
    field('기능',select('feature',feature,[['','전체'],...features.map(x=>[x,x] as [string,string])],'data-change="feature"'))+
    field('단계 조건',select('level',level,[['','전체'],...levels.map(x=>[x,x] as [string,string])],'data-change="level"'))+
    field('시작일','<input type="date" value="'+esc(s.traceFrom)+'" data-change="traceFrom">')+
    field('종료일','<input type="date" value="'+esc(s.traceTo)+'" data-change="traceTo">')+'</div>'+
    '<div class="filter-bar">'+field('이전 기록 버전',select('traceBefore',before,versions.map(x=>[x,versionLabel(x)] as [string,string]),'data-change="traceBefore"'))+
    field('이후 기록 버전',select('traceAfter',after,versions.map(x=>[x,versionLabel(x)] as [string,string]),'data-change="traceAfter"'))+'</div>'+
    (versions.length<2?'<div class="notice warn">비교하려면 같은 출처의 서로 다른 버전 기록이 필요합니다.</div>':'')+
    (different||before&&before===after?'<div class="notice warn">선택한 버전의 기능·단계 조건이 다르거나 같은 버전입니다. 조건을 맞춰 다시 비교하세요.</div>':'')+
    panel('버전별 지표','<div class="panel-note">'+esc(versionLabel(before)||'이전 없음')+' ('+x.sessions+'세션) → '+esc(versionLabel(after)||'이후 없음')+' ('+y.sessions+'세션) · 완료율은 종료된 세션 기준입니다.</div>'+
      table(['지표','이전','이후','절대 변화','상대 변화','판정'],rows))+
    panel('비율의 95% 신뢰구간',table(['지표','이전','이후'],[
      tr(['완료율',interval(x.completed,x.ended),interval(y.completed,y.ended)]),
      tr(['오류 세션 비율',interval(x.invalidSessions,x.sessions),interval(y.invalidSessions,y.sessions)]),
    ])+'<div class="panel-note">Wilson 구간입니다. 각 세션이 독립이라는 가정이 필요하며 반복 이용자의 기록은 이 가정을 위반할 수 있습니다.</div>')+
    '<div class="overview-grid">'+panel('이후 버전 단계별 현황',table(['단계','도달','오류','중단','중단율','평균 시간'],stageRows))+
    panel('완료 시간 분포','<div class="histogram">'+bins.map((n,i)=>'<div><span>'+n+'</span><i style="height:'+Math.max(2,n/Math.max(1,...bins)*100)+'px"></i><small>'+['0–5s','5–10s','10–15s','15–20s','20s+'][i]+'</small></div>').join('')+'</div>')+'</div>'+
    '<p class="footnote">서로 다른 조건과 반복 세션은 결과에 영향을 줄 수 있습니다. 경고 기준은 통계적 유의성을 뜻하지 않습니다. 가상 자료는 별도 출처로 구분합니다.</p>';
}
function issuesView(s:ViewState) {
  const h=heading('발견된 문제','수정 전후의 결과를 비교하고 필요한 문제의 수정 요청서를 만듭니다.',
    action('선택한 문제의 요청서 만들기','request-selected','copy','primary'));
  if (!s.bundle || !s.analysis) return h+empty('분석 결과가 없습니다','프로젝트와 두 버전을 먼저 등록하세요.',action('프로젝트 관리','projects','folder'));
  const b=s.bundle, all=issuesFor(b,s.settings.before,s.settings.after,s.analysis), list=all.filter(i=>s.issueFilter==='all'||i.state===s.issueFilter);
  return h+panel('문제 목록',list.length?'<div class="issue-cards">'+list.map(i=>issueCard(b,s.settings.before,s.settings.after,i)).join('')+'</div>':
    '<p>선택한 분류에 표시할 문제가 없습니다.</p>',
    select('issue-filter',s.issueFilter,[['all','전체'],['new','수정 후 발견된 문제'],['existing','이전부터 확인된 문제'],['resolved','수정된 문제']],'aria-label="문제 분류" data-change="issue-filter"'));
}
function reportView(s:ViewState) {
  const h=heading('검증 보고서','현재 선택한 버전과 검증 결과를 내보냅니다.',
    action('HTML 저장','save-report','download','primary')+action('인쇄 / PDF','print-report','report') );
  if (!s.bundle) return h+noProject();
  return h+panel('보고서 구성','<div class="panel-note"><p>프로젝트 정보와 변경 파일, 기능 검사 결과, 문제를 발견한 이유를 저장합니다. 기록이 있으면 화면 검토와 이용 기록도 포함합니다.</p>'+
    '<div class="inline-actions">'+action('JSON 내보내기','export-project','download')+action('문제 CSV','export-issues','download')+'</div></div>')+
    panel('보고 대상','<div class="panel-note"><p>'+esc(s.bundle.project.name)+'</p><p>'+esc(currentVersions(s).before?.label ?? '이전 미선택')+' → '+esc(currentVersions(s).after?.label ?? '이후 미선택')+'</p>'+
    '<p>변경 파일 '+(s.analysis?.changes.length??0)+'개 · 저장된 실행 '+s.bundle.runs.length+'건 · 기록 '+number(s.bundle.events.length,0)+'건</p></div>');
}
function settingsView(s:ViewState) {
  const measurements=s.bundle?.measurements??[];
  const comparisons=[...new Set(measurements.map(m=>m.scope))].flatMap(scope=>{
    const a=measurements.filter(m=>m.scope===scope&&m.method==='manual').at(-1);
    const b=measurements.filter(m=>m.scope===scope&&m.method==='automated').at(-1);
    return a&&b?['<p>'+esc(scope)+' · 시간 차이 '+number(a.seconds-b.seconds)+'초 · 조작 차이 '+(a.actions-b.actions)+'회</p>']:[];
  });
  return heading('설정','작업 공간의 분석 기준과 로컬 데이터를 관리합니다.')+
    panel('AI 연결','<div class="panel-note">개인 API 키로 선택형 심층 분석을 이용합니다. '+
      action('AI 연결 설정','navigate','settings','secondary','data-page="ai"')+'</div>')+
    panel('분석 기준','<form class="settings-form" data-form="settings">'+
      field('최소 표본 수','<input name="minSamples" type="number" min="1" max="10000" required value="'+s.settings.minSamples+'">')+
      field('비율 악화 기준 (%p)','<input name="ratePp" type="number" min="0" max="100" step="0.1" required value="'+s.settings.ratePp+'">')+
      field('시간 증가 기준 (%)','<input name="timePct" type="number" min="0" max="1000" step="0.1" required value="'+s.settings.timePct+'">')+
      '<label class="check-field"><input name="includeGenerated" type="checkbox" '+(s.settings.includeGenerated?'checked':'')+'> 생성 파일 포함 (다음 등록부터)</label>'+
      field('추가 제외 패턴','<textarea name="excludePatterns" maxlength="4500" placeholder="tests/fixtures/**&#10;*.snap">'+esc(s.settings.excludePatterns)+'</textarea>')+
      '<p class="muted">한 줄에 하나씩 입력하세요. *와 **를 사용할 수 있습니다. 다음 등록부터 적용됩니다.</p>'+
      '<button class="btn primary" type="submit">설정 저장</button></form>')+
    panel('작업 공간','<div class="panel-note inline-actions">'+action('프로젝트 관리','projects','folder')+action('백업 복원','restore-project','upload')+action('테마 전환','theme','sun')+'</div>')+
    panel('수동 업무 측정','<div class="panel-note"><p>같은 범위의 수동·자동 작업 시간을 직접 측정해 기록합니다. 실행기 시간과 사람의 작업 시간은 구분합니다.</p>'+
    action('측정 기록','new-measurement','clock')+
    table(['방식','범위','시간','조작','날짜'],measurements.map(m=>tr([m.method==='manual'?'수동':'자동',esc(m.scope),number(m.seconds)+'초',String(m.actions),esc(date(m.at))])))+
    (comparisons.length?'<h3>동일 범위의 최근 측정 차이</h3>'+comparisons.join(''):'')+'</div>')+
    panel('실행 환경','<div class="panel-note">브라우저 정적 분석 사용 가능 · 로컬 실행기는 별도 설치 후 결과 파일을 가져옵니다.</div>');
}
function view(s:ViewState):string {
  switch(s.page) {
    case 'overview':return overview(s); case 'code':return codeView(s); case 'tests':return testsView(s);
    case 'visual':return visualView(s); case 'behavior':return behaviorView(s); case 'issues':return issuesView(s);
    case 'report':return reportView(s); case 'settings':return settingsView(s);
    case 'recheck':return recheckView(s);
    case 'ai':return aiView(s);
    case 'plan':return repairPlanView(s.bundle,s.settings.before,s.settings.after,s.analysis);
    case 'home':return '';
  }
}
export function blankScenario():Scenario {
  return {id:crypto.randomUUID(),name:'새 검사 동작',viewport:{width:1366,height:768},steps:[
    {id:crypto.randomUUID(),action:'goto',target:'/',value:'',timeoutMs:3000}]};
}
