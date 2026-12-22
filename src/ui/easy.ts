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
import {categoryLabels, reviewRows, scopeReview, statusLabel,planFor} from '../core/review-plan.ts';

const act=(label:string,action:string,cls='secondary',ico?:string,attrs='')=>button(label,action,ico,cls,attrs);
const nav=(label:string,page:Page,cls='secondary')=>act(label,'navigate',cls,undefined,'data-page="'+page+'"');
const go=(label:string,page:Page,cls='secondary')=>nav(label,page,cls);
const labels:Record<string,string>={overview:'전체 검사 결과',code:'변경된 내용',tests:'기능 검사',visual:'화면 변화 확인',behavior:'사용자 이용 기록',
  issues:'발견된 문제',plan:'수정 조건',ai:'AI 심층 분석',report:'검사 결과 보고서',recheck:'수정한 프로그램 다시 확인하기',settings:'설정',home:'처음 화면'};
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
  const valid=!!selected.normal&&!!selected.fault&&!!selected.fixed&&new Set(Object.values(selected)).size===3;
  const rows=valid?reviewRows(b,selected.normal,selected.fault,selected.fixed):[];
  const key=[selected.normal,selected.fault,selected.fixed].join('|'), analysis=s.recheckAnalysis?.key===key?s.recheckAnalysis:undefined;
  const scope=scopeReview(planFor(b,selected.normal,selected.fault),analysis?.bc);
  const warnings=[...scope.outside.map(p=>'허용 범위 밖 · '+p),...scope.protected.map(p=>'유지 파일 변경 · '+p),
    ...scope.libraries.map(p=>'의존성 파일 변경 · '+p),...scope.conflicts.map(p=>'허용과 유지 조건 충돌 · '+p)];
  const name=(id:string)=>vers.find(v=>v.id===id)?.label??'미등록';
  const same=(x:FeatureCandidate,y:FeatureCandidate)=>x.name===y.name||x.before.some(a=>
    [...y.before,...y.after].some(b=>a.path===b.path&&!!a.symbol&&a.symbol===b.symbol));
  const ac=analysis?.ac.universal,bc=analysis?.bc.universal;
  const ab=s.settings.before===selected.normal&&s.settings.after===selected.fault?s.analysis?.universal:undefined;
  const codeRows=(u:UniversalAnalysis)=>ab?.features.map(f=>{
    const c=u.features.find(x=>same(f,x));
    return '<tr><td>'+esc(f.name)+'</td><td>'+(f.present.before?'코드 근거 있음':'근거 없음')+
      '</td><td>'+(f.present.after?'코드 근거 있음':'근거 없음')+'</td><td>'+
      (c?.present.after?'코드 근거 있음':'추가 확인 필요')+'</td></tr>';
  }).join('')??'';
  return pageHead('수정한 프로그램 다시 확인하기','기존 문제의 해결과 새 기능의 유지 여부를 같은 검사 조건으로 확인합니다.',
    act('수정 완료 버전 등록','add-version','secondary','plus'))+
    '<div class="easy-versions recheck-select">'+(['normal','fault','fixed'] as const).map((k,i)=>field(['정상 버전','오류 발생 버전','수정 완료 버전'][i],select(k,selected[k],options,'data-change="recheck-'+k+'"'))).join('')+'</div>'+
    card('같은 기능의 결과',(valid?'':'<p class="notice warn">서로 다른 세 버전을 선택하세요.</p>')+
      '<p class="muted">A '+esc(name(selected.normal))+' · B '+esc(name(selected.fault))+' · C '+esc(name(selected.fixed))+'. 검사하지 않았거나 조건이 다른 항목은 추가 확인이 필요합니다.</p>'+
      '<div class="table-scroll"><table><thead><tr><th>기능</th><th>구분</th><th>A</th><th>B</th><th>C</th><th>확인 결과</th></tr></thead><tbody>'+
      rows.map(r=>'<tr><td>'+esc(r.name)+(r.source==='manual'?'<small> · 직접 기록</small>':'')+'</td><td>'+esc(categoryLabels[r.category])+'</td><td>'+(r.category==='added'&&r.a==='missing'?'추가 전':statusLabel[r.a])+
        '</td><td>'+statusLabel[r.b]+'</td><td>'+statusLabel[r.c]+'</td><td>'+badge(r.result,r.tone)+'</td></tr>').join('')+
      '</tbody></table></div>'+go('기능 검사로 이동','tests'))+
    (ac&&bc&&ab?card('A·B·C 코드 근거 비교','<p>아래는 코드에서 찾은 근거입니다. 실제 작동 여부는 위의 검사 기록으로 확인하세요.</p>'+
      '<div class="table-scroll"><table><thead><tr><th>기능 후보</th><th>A</th><th>B</th><th>C</th></tr></thead><tbody>'+codeRows(ac)+'</tbody></table></div>'):'')+
    card('수정 범위 확인',(valid?(analysis?'<p>B와 C에서 달라진 파일 '+analysis.bc.changes.length+'개, A와 C에서 달라진 파일 '+analysis.ac.changes.length+'개입니다.</p>'+
      (warnings.length?'<div class="notice warn">'+warnings.map(w=>'<div>'+esc(w)+'</div>').join('')+'</div>':'<p>지정한 파일 조건에 해당하는 변경 경고가 없습니다.</p>')+
      '<p class="muted">파일 변경은 기능 오류를 뜻하지 않습니다. 화면과 데이터 유지 여부는 별도로 확인하세요.</p>':
      '<p role="status">파일 변경을 확인하고 있습니다.</p>'):'<p>세 버전을 선택하면 변경 파일을 비교합니다.</p>')+
      go('수정 조건 보기','plan'))+
    (analysis?.bc.universal?card('B·C 코드 변경 확인','<p>함수 위치와 코드 변경을 비교한 결과입니다. 실제 동작의 통과 여부는 별도 검사 기록에서 확인합니다.</p>'+
      '<div class="table-scroll"><table><thead><tr><th>함수</th><th>파일과 위치</th><th>변경</th><th>연결 기능</th></tr></thead><tbody>'+
      analysis.bc.universal.symbols.map(d=>'<tr><td>'+esc(d.name)+'</td><td>'+esc(d.path)+':'+(d.afterLine||d.beforeLine)+'</td><td>'+
      esc(({added:'추가',removed:'삭제',changed:'수정',moved:'이름·위치 변경'})[d.kind])+'</td><td>'+
      (d.featureIds.length?'연결 근거 있음':'연결 근거 확인 필요')+'</td></tr>').join('')+'</tbody></table></div>'):'');
}
function report(s:ViewState) {
  return pageHead('검사 결과 보고서','선택한 버전의 실제 검사 결과를 저장합니다.')+(!s.bundle?results(s):card('저장할 내용',
    '<p>'+esc(s.bundle.project.name)+' · 변경 파일, 기능 검사, 문제와 근거를 포함합니다.</p><div class="inline-actions">'+
    act('HTML 보고서 저장','save-report','primary','download')+act('인쇄 / PDF','print-report','secondary','report')+act('작업 기록 내보내기','export-project','quiet','download')+'</div>'));
}
function easyContent(s:ViewState):string {
  switch(s.page){case 'home':return landing(s);case 'overview':return results(s);case 'code':return code(s);case 'tests':return tests(s);
    case 'issues':return issues(s);case 'recheck':return recheckView(s);case 'report':return report(s);
    case 'plan':return repairPlanView(s.bundle,s.settings.before,s.settings.after,s.analysis);
    case 'ai':return aiView(s);
    case 'settings':return pageHead('설정','표시 방식과 작업 기록을 관리합니다.')+card('AI 연결',nav('AI 연결 설정','ai'))+card('화면 모드','<p>상세 모드에서는 코드 줄, 실행 기록, 화면 비교와 환경 설정을 볼 수 있습니다.</p>'+act('상세 모드로 전환','toggle-mode','primary','sliders'))+
      card('작업 기록',act('프로젝트 관리','projects','secondary','folder')+act('백업 복원','restore-project','secondary','upload'));
    default:return pageHead(labels[s.page]??'검사','')+act('상세 모드에서 열기','toggle-mode','primary','sliders');}
}
export function easyShell(s:ViewState) {
  const navItems:Page[]=['overview','code','tests','issues','plan','ai','recheck','report'];
  return '<div class="easy-app"><header class="easy-top"><button class="easy-brand" data-action="go-home">'+mark+'<span><strong>PatchScope</strong><small>프로그램 업데이트 검증실</small></span></button>'+
    '<div class="easy-top-actions">'+act('사용 방법','help','quiet','file')+act('예시 파일','download-example','quiet','download')+act('설정','go-settings','quiet','settings')+'</div></header>'+
    (s.page!=='home'&&s.bundle?'<div class="easy-workbar"><span class="work-name">'+icon('folder')+' '+esc(s.bundle.project.name)+'</span><nav aria-label="검사 메뉴">'+navItems.map(p=>
      '<button data-action="navigate" data-page="'+p+'" '+(s.page===p?'aria-current="page"':'')+'>'+(p==='plan'?'수정 조건':labels[p])+'</button>').join('')+'</nav>'+act('프로젝트','projects','quiet','folder')+'</div>':'')+
    '<main class="easy-main" id="main" tabindex="-1">'+(s.error?'<div class="notice danger" role="alert">'+esc(s.error)+'</div>':'')+
    (s.busy?'<div class="notice" role="status">'+esc(s.busy)+'…</div>':'')+easyContent(s)+'</main>'+
    '<footer class="easy-footer"><span>PatchScope · 간편 모드</span>'+act('상세 모드','toggle-mode','quiet','sliders')+'</footer></div>';
}
