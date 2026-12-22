import {currentVersions, type ViewState, type Page} from './state.ts';
import {esc, icon, mark, button, select, field} from './components.ts';
import {experiences, experienceUrl} from '../core/experience.ts';
import {compareRuns, latestRun, verdictNames} from '../core/results.ts';
import {issuesFor} from '../core/issues.ts';
import {issueCard} from './issue-card.ts';
import {repairPlanView} from './repair-plan.ts';
import {profileView} from './project-profile.ts';
import type {UniversalAnalysis,FeatureCandidate} from '../core/universal.ts';
import {aiView} from './ai.ts';
import {categoryLabels, reviewRows, scopeReview, statusLabel,planFor,structuralWarnings} from '../core/review-plan.ts';

const act=(label:string,action:string,cls='secondary',ico?:string,attrs='')=>button(label,action,ico,cls,attrs);
const nav=(label:string,page:Page,cls='secondary')=>act(label,'navigate',cls,undefined,'data-page="'+page+'"');
const go=(label:string,page:Page,cls='secondary')=>nav(label,page,cls);
const labels:Record<string,string>={overview:'전체 검사 결과',code:'변경된 내용',tests:'기능 검사',visual:'화면 변화 확인',behavior:'사용자 이용 기록',
  issues:'발견된 문제',plan:'수정 조건',requests:'AI 수정 요청서',ai:'AI에게 질문하기',report:'검사 결과 보고서',recheck:'수정 결과 확인',settings:'설정',home:'프로젝트 홈'};
export const friendlyVerdict={regression:'업데이트 후 발생한 오류',existing:'이전부터 있던 오류',resolved:'수정된 문제',pass:'정상 작동',blocked:'추가 확인 필요',incomparable:'추가 확인 필요'};
const badge=(text:string,kind='neutral')=>'<span class="pill '+kind+'">'+esc(text)+'</span>';
const pageHead=(title:string,desc:string,actions='')=>'<div class="easy-heading"><div><h1>'+esc(title)+'</h1><p>'+esc(desc)+'</p></div><div class="inline-actions">'+actions+'</div></div>';
const card=(title:string,body:string)=>'<section class="easy-panel"><h2>'+esc(title)+'</h2>'+body+'</section>';
const idAttr=(id:string)=>'data-id="'+esc(id)+'"';

function landing(s:ViewState) {
  const cards=experiences.map(x=>'<article class="experience-card"><button class="cover-button" data-action="preview-example" '+idAttr(x.id)+' aria-label="'+esc(x.name)+' 직접 체험">'+
    '<img src="'+esc(experienceUrl(x.id,'cover.png'))+'" alt="'+esc(x.name)+' 실제 시작 화면"></button>'+
    '<div class="experience-copy"><div class="card-meta">예시 프로그램 <span>약 '+x.minutes+'분</span></div><h3>'+esc(x.name)+'</h3><p>'+esc(x.description)+'</p>'+
    '<div class="focus-note">확인할 기능 · '+esc(x.focusName)+'</div><p class="card-focus">'+esc(x.focus)+'</p>'+
    '<div class="card-actions">'+act('바로 체험하기','preview-example','primary','play',idAttr(x.id))+act('예시 파일 받기','download-example','quiet','download',idAttr(x.id))+'</div></div></article>').join('');
  return '<section class="start-hero"><div class="hero-copy"><span class="eyebrow">프로그램 업데이트 검증실</span>'+
    '<h1>하나를 고쳤더니 다른 기능이<br>고장 났나요?</h1><p>수정 전후를 비교하고, 기존 기능을 유지하며 고칠 수 있도록 AI 수정 요청서를 만들어 보세요.</p>'+
    '<div class="hero-actions">'+act('예시로 바로 체험하기','examples-home','primary','play')+act('내 프로그램 비교하기','new-project','secondary','folder')+'</div>'+
    '<div class="hero-extra">'+act('예시 파일 받기','download-example','quiet','download')+act('사용 방법','help','quiet','file')+
    (s.projects.length?act('저장된 프로젝트 관리','projects','quiet','folder'):'')+'</div></div>'+
    '<div class="hero-process"><div class="process-title">검사는 이렇게 진행돼요</div>'+[
      ['01','프로그램 등록','수정 전후 파일을 불러와요'],['02','코드와 동작 비교','달라진 내용과 검사 결과를 봐요'],
      ['03','문제 확인','관련 변경 위치를 살펴봐요'],['04','AI 수정 요청서','내용을 검토하고 복사해요'],['05','수정 후 재검사','같은 동작을 다시 확인해요']
    ].map(([n,t,d])=>'<div class="process-row"><span>'+n+'</span><div><strong>'+t+'</strong><small>'+d+'</small></div></div>').join('')+'</div></section>'+
    (s.bundle?'<div class="resume-bar"><span>최근 작업 · <strong>'+esc(s.bundle.project.name)+'</strong></span>'+nav('작업 계속하기','overview','secondary')+'</div>':'')+
    '<section id="examples-section" class="examples-section"><div class="section-title"><div><span class="eyebrow">파일 준비 없이 시작</span><h2>준비된 프로그램으로 체험하기</h2><p>수정 전후를 직접 눌러 보고, 저장된 검사 결과와 비교해 보세요.</p></div>'+
    act('예시 파일 다운로드','download-example','quiet','download')+'</div><div class="experience-grid">'+cards+'</div></section>';
}
function versionPicker(s:ViewState) {
  if(!s.bundle)return '';
  const opts:[string,string][]=[['','선택하세요'],...s.bundle.versions.map(v=>[v.id,v.label] as [string,string])];
  return '<div class="easy-versions">'+field('수정 전',select('before',s.settings.before,opts,'data-change="before"'))+'<span class="version-arrow">'+icon('arrow')+'</span>'+
    field('수정 후',select('after',s.settings.after,opts,'data-change="after"'))+act('버전 등록','add-version','quiet','plus')+'</div>';
}
function results(s:ViewState) {
  const b=s.bundle;if(!b)return landing(s);
  const {before,after}=currentVersions(s);
  if(before&&after&&!s.analysis) return pageHead('전체 검사 결과',s.progress!==null?'등록한 두 버전의 코드 구조와 변경 내용을 비교하고 있습니다.':'등록한 두 버전의 변경 내용을 다시 비교할 수 있습니다.')+
    versionPicker(s)+card(s.progress!==null?'코드 비교 중':'코드 비교 대기',s.progress!==null?'<p>비교가 끝나면 변경된 파일과 관련 기능을 확인할 수 있습니다.</p>':
      '<p>두 버전은 저장되어 있습니다.</p>'+act('다시 비교하기','analyze','primary','refresh'));
  if(!before||!after||!s.analysis)return pageHead('전체 검사 결과','수정 전과 수정 후 파일을 등록하면 변경 내용을 비교할 수 있습니다.')+
    versionPicker(s)+card('다음에 할 일','<p>두 버전을 등록한 뒤 변경된 내용을 확인하세요.</p>'+act('버전 등록','add-version','primary','plus'));
  const tests=compareRuns(latestRun(b,before.id),latestRun(b,after.id));
  const issues=issuesFor(b,before.id,after.id,s.analysis), newly=issues.filter(i=>i.state==='new'&&i.kind!=='manual');
  const normal=tests.filter(t=>t.verdict==='pass'||t.verdict==='resolved').length, untested=Math.max(0,b.scenarios.length-tests.length)+tests.filter(t=>['blocked','incomparable'].includes(t.verdict)).length;
  const hasResults=!!latestRun(b,before.id)&&!!latestRun(b,after.id);
  return pageHead('전체 검사 결과','선택한 두 버전의 변경과 확인된 결과를 살펴보세요.',act('검사 결과 보고서','go-report','secondary','report'))+
    versionPicker(s)+'<div class="result-banner '+(newly.length?'attention':'')+'"><div class="result-icon">'+icon(newly.length?'issue':'check',23)+'</div><div><strong>'+
    (newly.length?'업데이트 후 '+newly.length+'개의 문제를 확인했습니다.':hasResults?'선택한 검사 결과를 비교했습니다.':'기능 검사는 아직 실행하지 않았습니다.')+'</strong><p>'+
    (hasResults?'저장된 검사 결과와 코드 확인 결과를 구분해 표시합니다.':'코드 변경은 확인할 수 있습니다. 기능 비교에는 두 버전의 검사 결과가 필요합니다.')+'</p></div></div>'+
    '<div class="easy-stats">'+[['정상 작동',normal,'good'],['업데이트 후 문제',newly.length,'danger'],['추가 확인 필요',untested,'warn'],['변경 파일',s.analysis.changes.length,'neutral']].map(([t,n,c])=>
      '<div><span>'+t+'</span><strong class="'+c+'">'+(hasResults||t==='변경 파일'?n:'—')+'</strong></div>').join('')+'</div>'+
    card('먼저 확인할 문제',newly.length?'<div class="issue-cards">'+newly.slice(0,4).map(i=>issueCard(b,before.id,after.id,i,true)).join('')+'</div>'+go('발견된 문제 모두 보기','issues'):
      '<p>'+ (hasResults?'현재 비교에서 새로 확인된 문제는 없습니다.':'기능 검사 결과를 추가하면 이전과 이후를 비교할 수 있습니다.')+'</p>'+go('기능 검사로 이동','tests'))+
    (b.observations.length?card('직접 확인한 기록','<p class="muted">자동 검사와 별도로 저장한 사용자 확인 기록입니다.</p><div class="easy-file-list">'+b.observations.map(o=>'<div><span><strong>'+esc(b.scenarios.find(x=>x.id===o.scenarioId)?.name??'기능')+'</strong><small>'+esc(b.versions.find(x=>x.id===o.versionId)?.label??'버전')+' · '+esc(o.note)+'</small></span>'+badge(o.result==='pass'?'정상 작동':o.result==='fail'?'작동하지 않음':'판단하지 못함',o.result==='fail'?'danger':'neutral')+'</div>').join('')+'</div>'):'')+
    profileView(s.analysis.universal)+
    '<div class="next-actions">'+go('변경된 내용 보기','code')+go('기능 검사','tests','primary')+go('수정 조건 정하기','plan')+go('수정한 프로그램 다시 확인하기','recheck')+
    (b.project.exampleId?act('예시 직접 체험','preview-example','secondary','play',idAttr(b.project.exampleId)):'')+'</div>';
}
function issues(s:ViewState) {
  const b=s.bundle;if(!b||!s.analysis)return results(s);
  const all=issuesFor(b,s.settings.before,s.settings.after,s.analysis);
  return pageHead('발견된 문제','검사에서 발견한 문제와 직접 입력한 현상을 구분해 살펴봅니다.',go('수정 조건 정하기','plan')+act('문제 직접 입력','manual-issue','secondary','plus')+act('선택한 문제의 요청서 만들기','request-selected','primary','copy'))+
    card('문제 목록',all.length?'<div class="issue-cards">'+all.map(i=>issueCard(b,s.settings.before,s.settings.after,i)).join('')+'</div>':
      '<p>현재 비교에서 표시할 문제가 없습니다. 기능을 아직 검사하지 않았다면 검사 결과를 먼저 불러오세요.</p>'+go('기능 검사','tests'));
}
function code(s:ViewState) {
  const a=s.analysis;if(!a)return results(s);
  return pageHead('변경된 내용','파일별로 달라진 부분을 확인합니다. 코드 원문은 상세 모드에서 볼 수 있습니다.',act('코드 상세 보기','detail-code','secondary','code'))+
    versionPicker(s)+card('변경 파일 '+a.changes.length+'개',a.changes.length?'<div class="easy-file-list">'+a.changes.map(c=>'<div><span>'+icon('file')+' <strong>'+esc(c.path)+'</strong></span>'+
      badge(c.kind==='added'?'추가':c.kind==='removed'?'삭제':c.kind==='renamed'?'이름 변경':'수정')+act('변경 줄 보기','simple-file','quiet','arrow','data-path="'+esc(c.path)+'"')+'</div>').join('')+'</div>':'<p>두 버전에서 변경된 파일이 없습니다.</p>');
}
function tests(s:ViewState) {
  const b=s.bundle;if(!b)return results(s);
  const {before,after}=currentVersions(s), compared=compareRuns(latestRun(b,before?.id),latestRun(b,after?.id));
  return pageHead('기능 검사','같은 동작을 두 버전에서 확인합니다. 저장 결과와 새 실행은 구분됩니다.',act('검사할 동작 만들기','guided-scenario','primary','plus'))+
    versionPicker(s)+card('검사할 동작',b.scenarios.length?'<div class="easy-file-list">'+b.scenarios.map(sc=>{
      const t=compared.find(x=>x.id===sc.id), v=t?.verdict??'incomparable';return '<div><span><strong>'+esc(sc.name)+'</strong><small>'+sc.steps.length+'단계</small></span>'+
        badge(friendlyVerdict[v],v==='regression'?'danger':v==='pass'||v==='resolved'?'good':'warn')+'</div>';}).join('')+'</div>':'<p>아직 검사할 동작이 없습니다.</p>')+
    card('새로 검사하기','<p>내 프로그램의 새 자동 검사는 로컬 실행기가 필요합니다. 연결하거나 실행한 결과를 불러오세요.</p><div class="inline-actions">'+
      act(s.bridgeConnected?'실행기 연결됨':'자동 검사 실행기 연결','connect-bridge','secondary','branch')+act('두 버전 실행','run-bridge','primary','play',s.bridgeConnected?'':'disabled')+
      act('저장된 검사 결과 불러오기','import-run','secondary','upload')+'</div>')+
    card('검사 자료','<div class="inline-actions">'+act('검사할 동작 파일 불러오기','import-scenarios','secondary','upload')+
      act('검사할 동작 파일 저장','export-scenarios','quiet','download')+'</div>');
}
export function recheckView(s:ViewState) {
  const b=s.bundle;if(!b)return results(s);
  const vers=b.versions, selected=s.recheck??{normal:vers[0]?.id??'',fault:vers[1]?.id??'',fixed:vers[2]?.id??''};
  const options:[string,string][]=[['','선택하세요'],...vers.map(v=>[v.id,v.label] as [string,string])];
  const valid=Object.values(selected).every(id=>vers.some(v=>v.id===id))&&new Set(Object.values(selected)).size===3;
  const rows=valid?reviewRows(b,selected.normal,selected.fault,selected.fixed):[];
  const resolved=rows.filter(r=>r.result==='기존 문제 해결'||r.result==='문제 해결 확인');
  const problems=rows.filter(r=>r.tone==='danger');
  const unchecked=rows.filter(r=>r.tone==='warn');
  const key=[selected.normal,selected.fault,selected.fixed].join('|'),analysis=s.recheckAnalysis?.key===key?s.recheckAnalysis:undefined;
  const scope=scopeReview(planFor(b,selected.normal,selected.fault),analysis?.bc);
  const warnings=[...scope.outside.map(p=>'허용 범위 밖 · '+p),...scope.protected.map(p=>'유지 파일 변경 · '+p),
    ...scope.libraries.map(p=>'의존성 파일 변경 · '+p),...scope.conflicts.map(p=>'허용과 유지 조건 충돌 · '+p)];
  const missing=structuralWarnings(b,selected.normal,selected.fault,analysis?.ab.universal,analysis?.bc.universal);
  const status=(v:typeof rows[number]['a'],added=false)=>v==='pass'?'정상':v==='fail'?'오류':
    v==='absent'?'기능 누락':v==='missing'&&added?'추가 전':v==='missing'?'검사하지 않음':'직접 확인 필요';
  const summary=!valid?'서로 다른 세 버전을 선택하세요.':!rows.length?'비교할 검사 기록이 없습니다.':
    problems.length?(resolved.length?'기존 문제는 해결됐지만 ‘'+problems[0].name+'’ 검사에서 문제가 발견되었습니다.':'수정본에서 확인할 문제가 있습니다.'):
    unchecked.length?'일부 기능은 추가 확인이 필요합니다.':'검사한 기능이 모두 정상적으로 작동했습니다.';
  const descriptions=!valid?'':!rows.length?'기능 검사를 등록하거나 결과를 불러오세요.':
    '기존 문제 해결 '+resolved.length+'건 · 수정 후 문제 '+problems.length+'건 · 추가 확인 '+unchecked.length+'건';
  const code=analysis?.bc.universal?.symbols??[];
  return pageHead('수정한 프로그램 다시 확인하기','처음 발생한 문제와 유지할 기능을 같은 기준으로 확인합니다.',
    act('수정본 등록','add-version','secondary','plus')+(valid?act('코드 다시 비교','refresh-recheck','secondary','refresh'):''))+
    '<div class="easy-versions recheck-select">'+(['normal','fault','fixed'] as const).map((k,i)=>field(['기존 프로그램','업데이트한 프로그램','확인할 수정본'][i],select(k,selected[k],options,'data-change="recheck-'+k+'"'))).join('')+'</div>'+
    (s.recheckBusy?'<div class="notice analysis-progress" role="status">세 버전의 코드를 비교하고 있습니다.'+act('재검사 취소','cancel-recheck','quiet','close')+'</div>':'')+
    '<section class="easy-panel recheck-summary" role="status"><p class="eyebrow">핵심 결과</p><h2>'+esc(summary)+'</h2><p>'+esc(descriptions)+'</p>'+
    (problems.length?'<div class="inline-actions">'+act('문제가 있는 기능 확인','recheck-show-missing','secondary','test')+act('추가 수정 요청서 만들기','recheck-request','primary','copy')+'</div>':'')+'</section>'+
    card('기능별 검사 결과','<p class="muted">저장된 검사 기록을 비교합니다. 검사하지 않은 기능의 정상 작동은 판단하지 않습니다.</p>'+
      (rows.length?'<div class="table-scroll" id="recheck-results"><table><thead><tr><th>기능</th><th>기존</th><th>업데이트</th><th>수정본</th><th>확인 결과</th></tr></thead><tbody>'+
      rows.map(r=>'<tr'+(r.tone==='danger'?' data-recheck-problem tabindex="-1"':'')+'><td><strong>'+esc(r.name)+'</strong>'+(r.source==='manual'?'<small> · 직접 기록</small>':'')+
        '</td><td>'+status(r.a,r.category==='added')+'</td><td>'+status(r.b)+'</td><td>'+status(r.c)+'</td><td>'+badge(r.result,r.tone)+'</td></tr>').join('')+
      '</tbody></table></div>':'<p>표시할 검사 결과가 없습니다.</p>')+go('기능 검사로 이동','tests'))+
    (problems.length?card('수정 이후 확인할 문제','<div class="easy-file-list">'+problems.map(r=>'<div><span><strong>'+esc(r.name)+'</strong><small>'+esc(r.result)+'</small></span>'+badge('추가 점검','danger')+'</div>').join('')+'</div>'):'')+
    '<details class="easy-panel recheck-detail"><summary>개발자용 상세 분석</summary><p>코드 근거는 실제 동작 결과와 구분해서 확인하세요.</p>'+
    (missing.length?'<h3>수정본에서 사라진 코드 근거</h3><p>코드가 이동되거나 다시 작성됐는지 실제 동작과 함께 확인하세요.</p><div class="easy-file-list">'+missing.map(x=>'<div><span><strong>'+esc(x.name)+'</strong><small>'+esc(x.path)+(x.line?':'+x.line:'')+'</small></span>'+badge(x.required?'유지 기능 점검 필요':'코드 확인 필요',x.required?'danger':'warn')+'</div>').join('')+'</div>':'')+
    (analysis?'<h3>수정 범위</h3><p>B와 C에서 달라진 파일 '+analysis.bc.changes.length+'개</p>'+(warnings.length?'<ul>'+warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul>':'<p>지정한 파일 조건에 해당하는 경고가 없습니다.</p>'):'<p>코드 비교 결과가 없습니다.</p>')+
    (code.length?'<h3>변경된 함수</h3><div class="table-scroll"><table><thead><tr><th>함수</th><th>파일과 위치</th><th>변경</th></tr></thead><tbody>'+
      code.map(d=>'<tr><td>'+esc(d.name)+'</td><td>'+esc(d.path)+':'+(d.afterLine||d.beforeLine)+'</td><td>'+esc(({added:'추가',removed:'삭제',changed:'수정',moved:'이름·위치 변경'})[d.kind])+'</td></tr>').join('')+'</tbody></table></div>':'')+
    '</details>';
}
function report(s:ViewState) {
  return pageHead('검사 결과 보고서','선택한 버전의 실제 검사 결과를 저장합니다.')+(!s.bundle?results(s):card('저장할 내용',
    '<p>'+esc(s.bundle.project.name)+' · 변경 파일, 기능 검사, 문제와 근거를 포함합니다.</p><div class="inline-actions">'+
    act('HTML 보고서 저장','save-report','primary','download')+act('인쇄 / PDF','print-report','secondary','report')+act('작업 기록 내보내기','export-project','quiet','download')+'</div>'));
}
export function requestsView(s:ViewState) {
  const b=s.bundle;if(!b)return landing(s);
  const all=s.analysis?issuesFor(b,s.settings.before,s.settings.after,s.analysis):[];
  const plan=b.repairPlans[s.settings.before+'|'+s.settings.after];
  return pageHead('AI 수정 요청서','확인한 문제와 유지 조건을 검토하고, 요청서를 작성해 보관합니다.',go('수정 조건','plan')+
    (plan?.issueKeys.length?act('선택한 문제로 요청서 만들기','request-plan','primary','copy'):''))+
    card('문제에서 요청서 만들기',all.length?'<div class="easy-file-list">'+all.map(i=>'<div><span><strong>'+esc(i.title)+'</strong><small>'+esc(i.file?i.file+(i.line?':'+i.line:''):'관련 위치 확인 필요')+'</small></span>'+
      act('요청서 만들기','request-issue','copy','secondary','data-key="'+esc(i.key)+'"')+'</div>').join('')+'</div>':
      '<p>표시할 문제가 없습니다. 확인한 현상을 직접 입력할 수 있습니다.</p>'+act('문제 직접 입력','manual-issue','plus','secondary'))+
    card('저장한 요청서',b.requestHistory.length?'<div class="easy-file-list">'+[...b.requestHistory].reverse().map(r=>
      '<div><span><strong>'+esc(r.title)+'</strong><small>'+esc(new Date(r.createdAt).toLocaleString('ko-KR'))+'</small></span><div class="inline-actions">'+
      act('열기','open-request','file','secondary','data-id="'+esc(r.id)+'"')+act('삭제','delete-request','trash','quiet','data-id="'+esc(r.id)+'"')+'</div></div>').join('')+'</div>':
      '<p>요청서 편집 화면에서 검토한 내용을 저장하면 이곳에서 다시 열 수 있습니다.</p>');
}
function easyContent(s:ViewState):string {
  switch(s.page){case 'home':return landing(s);case 'overview':return results(s);case 'code':return code(s);case 'tests':return tests(s);
    case 'issues':return issues(s);case 'recheck':return recheckView(s);case 'report':return report(s);
    case 'plan':return repairPlanView(s.bundle,s.settings.before,s.settings.after,s.analysis);
    case 'ai':return aiView(s);case 'requests':return requestsView(s);
    case 'settings':return pageHead('설정','표시 방식과 작업 기록을 관리합니다.')+card('AI 연결',nav('AI 연결 설정','ai'))+card('화면 모드','<p>상세 모드에서는 코드 줄, 실행 기록, 화면 비교와 환경 설정을 볼 수 있습니다.</p>'+act('상세 모드로 전환','toggle-mode','primary','sliders'))+
      card('작업 기록',act('프로젝트 관리','projects','secondary','folder')+act('백업 복원','restore-project','secondary','upload'));
    default:return pageHead(labels[s.page]??'검사','')+act('상세 모드에서 열기','toggle-mode','primary','sliders');}
}
export function easyShell(s:ViewState,detailContent?:string) {
  const primary:[Page,string,string][]=[['home','프로젝트 홈','grid'],['overview','변경 사항 분석','code'],['issues','문제 확인','issue'],
    ['requests','AI 수정 요청','copy'],['recheck','수정 결과 확인','refresh'],['ai','AI에게 질문하기','issue'],['report','검사 보고서','report']];
  const owner:Partial<Record<Page,Page>>={code:'overview',tests:'overview',visual:'overview',behavior:'overview',plan:'requests'};
  const current=owner[s.page]??s.page;
  const nav='<div class="workspace-nav-group"><div class="workspace-nav-label">작업 공간</div>'+primary.map(([p,label,ico])=>
    '<button type="button" class="workspace-nav-item" data-primary-page="'+p+'" data-action="'+(p==='home'?'go-home':'navigate')+'" '+(p==='home'?'':'data-page="'+p+'"')+
    (current===p?' aria-current="page"':'')+(!s.bundle&&p!=='home'?' disabled title="프로젝트를 먼저 등록하세요."':'')+'>'+icon(ico,18)+'<span>'+label+'</span></button>').join('')+'</div>'+
    '<div class="workspace-nav-group"><div class="workspace-nav-label">도움말 및 설정</div>'+[['help','사용 방법','file'],['settings','설정','settings']].map(([p,label,ico])=>
      '<button type="button" class="workspace-nav-item" data-action="'+(p==='help'?'help':'navigate')+'" '+(p==='settings'?'data-page="settings"':'')+
      (s.page===p?' aria-current="page"':'')+'>'+icon(ico,18)+'<span>'+label+'</span></button>').join('')+'</div>';
  const b=s.bundle, name=b?.project.name??'선택된 프로젝트 없음';
  const version=(id:string|undefined)=>b?.versions.find(v=>v.id===id)?.label??'미등록';
  const tabs:[Page,string][]=current==='overview'?[['overview','분석 요약'],['code','변경 코드'],['tests','기능 검사'],['visual','화면 비교'],['behavior','이용 기록']]:
    current==='requests'?[['plan','수정 조건'],['requests','요청서 관리']]:[];
  const stepBar=b&&tabs.length?'<nav class="workflow-steps" aria-label="'+(current==='overview'?'변경 사항 분석':'AI 수정 요청')+' 세부 메뉴">'+tabs.map(([p,label])=>
    '<button type="button" data-action="navigate" data-page="'+p+'" '+(s.page===p?'aria-current="page"':'')+'>'+label+'</button>').join('')+'</nav>':'';
  return '<div class="product-shell"><aside class="workspace-sidebar" id="workspace-navigation">'+
    '<button type="button" class="sidebar-close" data-action="toggle-sidebar" aria-label="메뉴 닫기">'+icon('close')+'</button>'+
    '<button class="workspace-brand" data-action="go-home">'+mark+'<span><strong>PatchScope</strong><small>프로그램 업데이트 검증실</small></span></button>'+
    '<nav aria-label="작업 공간 메뉴">'+nav+'</nav><div class="workspace-side-foot"><span class="local-dot"></span> 이 기기에 작업 저장</div></aside>'+
    '<button type="button" class="nav-backdrop" data-action="toggle-sidebar" aria-label="메뉴 닫기" tabindex="-1"></button>'+
    '<div class="product-workspace"><header class="product-topbar"><button type="button" class="mobile-menu" data-action="toggle-sidebar" aria-controls="workspace-navigation" aria-expanded="false">'+icon('grid')+'<span>메뉴</span></button>'+
    '<div class="product-context"><span>작업 공간</span><b>/</b><strong>'+esc(s.page==='home'?'프로젝트 홈':labels[s.page]??'검사')+'</strong></div>'+
    '<div class="product-top-actions">'+act('내 프로젝트','projects','folder','quiet')+'<button type="button" class="icon-btn" data-action="theme" aria-label="'+(s.settings.theme==='light'?'다크 모드':'라이트 모드')+'">'+icon(s.settings.theme==='light'?'moon':'sun')+'</button></div></header>'+
    (b&&s.page!=='home'?'<div class="project-context"><button type="button" class="project-context-name project-switch" data-action="projects" aria-label="프로젝트 관리 · '+esc(name)+'">'+icon('folder')+'<strong>'+esc(name)+'</strong>'+icon('chevron',14)+'</button><div class="version-chips">'+
      (s.page==='recheck'&&s.recheck?[['기존',s.recheck.normal],['업데이트',s.recheck.fault],['수정본',s.recheck.fixed]]:
        [['수정 전',s.settings.before],['수정 후',s.settings.after]]).map(([label,id])=>
        '<span><b>'+label+'</b>'+esc(version(id))+'</span>').join('')+'</div></div>':'')+stepBar+
    '<main class="easy-main product-main" id="main" tabindex="-1">'+(s.error?'<div class="notice danger" role="alert">'+esc(s.error)+'</div>':'')+
    (s.progress!==null?'<div class="notice analysis-progress" role="status"><span class="progress-text">'+(s.progress<0?'코드 구조 분석 중':'파일 비교 '+s.progress+'%')+'</span>'+act('분석 취소','cancel-analysis','close','quiet')+'</div>':'')+
    (s.busy?'<div class="notice" role="status">'+esc(s.busy)+'…</div>':'')+(detailContent??easyContent(s))+'</main>'+
    '<footer class="product-footer"><span>PatchScope · '+(s.settings.mode==='detail'?'상세 모드':'간편 모드')+'</span>'+act(s.settings.mode==='detail'?'간편 모드':'상세 모드','toggle-mode','sliders','quiet')+'</footer></div></div>';
}
