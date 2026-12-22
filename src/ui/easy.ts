import {currentVersions, type ViewState, type Page} from './state.ts';
import {esc, icon, mark, button, select, field} from './components.ts';
import {experiences, experienceUrl} from '../core/experience.ts';
import {compareRuns, latestRun, verdictNames} from '../core/results.ts';
import {issuesFor} from '../core/issues.ts';

const act=(label:string,action:string,cls='secondary',ico?:string,attrs='')=>button(label,action,ico,cls,attrs);
const nav=(label:string,page:Page,cls='secondary')=>act(label,'navigate',cls,undefined,'data-page="'+page+'"');
const go=(label:string,page:Page,cls='secondary')=>nav(label,page,cls);
const labels:Record<string,string>={overview:'전체 검사 결과',code:'변경된 내용',tests:'기능 검사',visual:'화면 변화 확인',behavior:'사용자 이용 기록',
  issues:'발견된 문제',report:'검사 결과 보고서',recheck:'수정 후 재검사',settings:'설정',home:'처음 화면'};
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
    '<h1>업데이트한 프로그램,<br>이전처럼 잘 작동할까요?</h1><p>수정 전과 수정 후의 프로그램을 비교하여 달라진 부분과 새롭게 발생한 문제를 확인해 보세요.</p>'+
    '<div class="hero-actions">'+act('예시로 바로 체험하기','examples-home','primary','play')+act('내 프로그램 검사하기','new-project','secondary','folder')+'</div></div>'+
    '<div class="hero-process"><div class="process-title">검사는 이렇게 진행돼요</div>'+[
      ['01','프로그램 불러오기','수정 전후 파일을 등록해요'],['02','달라진 부분 확인','같은 동작을 비교해요'],['03','수정하고 다시 검사','AI 요청을 만들고 결과를 확인해요']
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
  const issues=issuesFor(b,before.id,after.id,s.analysis), newly=issues.filter(i=>i.state==='new');
  const normal=tests.filter(t=>t.verdict==='pass'||t.verdict==='resolved').length, untested=Math.max(0,b.scenarios.length-tests.length)+tests.filter(t=>['blocked','incomparable'].includes(t.verdict)).length;
  const hasResults=!!latestRun(b,before.id)&&!!latestRun(b,after.id);
  return pageHead('전체 검사 결과','선택한 두 버전의 변경과 확인된 결과를 살펴보세요.',act('검사 결과 보고서','go-report','secondary','report'))+
    versionPicker(s)+'<div class="result-banner '+(newly.length?'attention':'')+'"><div class="result-icon">'+icon(newly.length?'issue':'check',23)+'</div><div><strong>'+
    (newly.length?'업데이트 후 '+newly.length+'개의 문제를 확인했습니다.':hasResults?'선택한 검사 결과를 비교했습니다.':'기능 검사는 아직 실행하지 않았습니다.')+'</strong><p>'+
    (hasResults?'저장된 검사 결과와 코드 확인 결과를 구분해 표시합니다.':'코드 변경은 확인할 수 있습니다. 기능 비교에는 두 버전의 검사 결과가 필요합니다.')+'</p></div></div>'+
    '<div class="easy-stats">'+[['정상 작동',normal,'good'],['업데이트 후 문제',newly.length,'danger'],['추가 확인 필요',untested,'warn'],['변경 파일',s.analysis.changes.length,'neutral']].map(([t,n,c])=>
      '<div><span>'+t+'</span><strong class="'+c+'">'+(hasResults||t==='변경 파일'?n:'—')+'</strong></div>').join('')+'</div>'+
    card('먼저 확인할 문제',newly.length?'<div class="easy-issue-list">'+newly.slice(0,4).map(i=>'<div><span>'+badge('업데이트 후 문제','danger')+' <strong>'+esc(i.title)+'</strong><small>'+esc(i.evidence)+'</small></span>'+
      act('문제 확인','open-issue','secondary',undefined,'data-key="'+esc(i.key)+'"')+'</div>').join('')+'</div>'+go('발견된 문제 모두 보기','issues'):
      '<p>'+ (hasResults?'현재 비교에서 새로 확인된 문제는 없습니다.':'기능 검사 결과를 추가하면 이전과 이후를 비교할 수 있습니다.')+'</p>'+go('기능 검사로 이동','tests'))+
    (b.observations.length?card('직접 확인한 기록','<p class="muted">자동 검사와 별도로 저장한 사용자 확인 기록입니다.</p><div class="easy-file-list">'+b.observations.map(o=>'<div><span><strong>'+esc(b.scenarios.find(x=>x.id===o.scenarioId)?.name??'기능')+'</strong><small>'+esc(b.versions.find(x=>x.id===o.versionId)?.label??'버전')+' · '+esc(o.note)+'</small></span>'+badge(o.result==='pass'?'정상 작동':o.result==='fail'?'작동하지 않음':'판단하지 못함',o.result==='fail'?'danger':'neutral')+'</div>').join('')+'</div>'):'')+
    '<div class="next-actions">'+go('변경된 내용 보기','code')+go('기능 검사','tests','primary')+(b.versions.length>=3?go('수정 후 재검사','recheck'):'')+
    (b.project.exampleId?act('예시 직접 체험','preview-example','secondary','play',idAttr(b.project.exampleId)):'')+'</div>';
}
function issues(s:ViewState) {
  const b=s.bundle;if(!b||!s.analysis)return results(s);
  const all=issuesFor(b,s.settings.before,s.settings.after,s.analysis);
  return pageHead('발견된 문제','확인된 결과와 원인 후보를 구분해 살펴보세요.',act('선택 문제 수정 요청','request-selected','primary','copy'))+
    card('문제 목록',all.length?'<div class="easy-issue-list">'+all.map(i=>'<div><label class="issue-check"><input type="checkbox" data-select-issue="'+esc(i.key)+'"><span>'+badge(i.state==='new'?'업데이트 후 오류':i.state==='resolved'?'수정된 문제':'이전부터 있던 오류',i.state==='new'?'danger':i.state==='resolved'?'good':'warn')+
      ' <strong>'+esc(i.title)+'</strong><small>'+esc(i.evidence)+'</small></span></label><div class="inline-actions">'+act('자세히','open-issue','quiet',undefined,'data-key="'+esc(i.key)+'"')+
      act('AI에게 수정 요청하기','request-issue','secondary','copy','data-key="'+esc(i.key)+'"')+'</div></div>').join('')+'</div>':
      '<p>표시할 문제가 없습니다. 실행 결과와 코드 비교 상태를 확인하세요.</p>'+go('기능 검사','tests'));
}
function code(s:ViewState) {
  const a=s.analysis;if(!a)return results(s);
  return pageHead('변경된 내용','파일별로 달라진 부분을 확인합니다. 코드 원문은 상세 모드에서 볼 수 있습니다.',act('코드 상세 보기','detail-code','secondary','code'))+
    versionPicker(s)+card('변경 파일 '+a.changes.length+'개',a.changes.length?'<div class="easy-file-list">'+a.changes.map(c=>'<div><span>'+icon('file')+' <strong>'+esc(c.path)+'</strong></span>'+
      badge(c.kind==='added'?'추가':c.kind==='removed'?'삭제':c.kind==='renamed'?'이름 변경':'수정')+act('변경 줄 보기','detail-file','quiet','arrow','data-path="'+esc(c.path)+'"')+'</div>').join('')+'</div>':'<p>두 버전에서 변경된 파일이 없습니다.</p>');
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
  const n=latestRun(b,selected.normal),f=latestRun(b,selected.fault),x=latestRun(b,selected.fixed);
  const a=compareRuns(n,f),z=compareRuns(f,x),last=compareRuns(n,x);
  const status=(v?:string)=>v==='pass'?'통과':v==='fail'?'실패':v==='blocked'?'실행 불가':'미검사';
  return pageHead('수정 후 재검사','정상·오류·수정 완료 버전에서 같은 동작의 결과를 비교합니다.')+
    '<div class="easy-versions recheck-select">'+(['normal','fault','fixed'] as const).map((k,i)=>field(['정상 버전','오류 발생 버전','수정 완료 버전'][i],select(k,selected[k],options,'data-change="recheck-'+k+'"'))).join('')+'</div>'+
    card('동일한 기능 비교',(new Set([selected.normal,selected.fault,selected.fixed]).size<3?'<p class="notice warn">서로 다른 세 버전을 선택하세요.</p>':!n||!f||!x?'<p class="notice warn">세 버전의 실행 결과가 모두 있어야 해결 여부를 판단할 수 있습니다.</p>':'')+
      '<div class="table-scroll"><table><thead><tr><th>기능</th><th>정상</th><th>오류</th><th>수정</th><th>판정</th></tr></thead><tbody>'+
      b.scenarios.map(sc=>{const p=a.find(t=>t.id===sc.id),q=z.find(t=>t.id===sc.id),r=last.find(t=>t.id===sc.id);
        const comparable=new Set([selected.normal,selected.fault,selected.fixed]).size===3&&!!p&&!!q&&!!r&&p.verdict!=='incomparable'&&q.verdict!=='incomparable'&&r.verdict!=='incomparable'&&p.verdict!=='blocked'&&q.verdict!=='blocked'&&r.verdict!=='blocked';
        let result='추가 확인 필요';if(comparable)result=q.verdict==='resolved'&&r.verdict==='pass'?'수정된 문제':q.verdict==='regression'?'수정 후 새 오류':q.verdict==='existing'?'아직 해결되지 않음':q.verdict==='pass'?'정상 작동':'추가 확인 필요';
        return '<tr><td>'+esc(sc.name)+'</td><td>'+status(p?.before?.status)+'</td><td>'+status(p?.after?.status)+'</td><td>'+status(q?.after?.status)+'</td><td>'+esc(result)+'</td></tr>';}).join('')+
      '</tbody></table></div>'+go('기능 검사로 이동','tests'));
}
function report(s:ViewState) {
  return pageHead('검사 결과 보고서','선택한 버전의 실제 검사 결과를 저장합니다.')+(!s.bundle?results(s):card('저장할 내용',
    '<p>'+esc(s.bundle.project.name)+' · 변경 파일, 기능 검사, 문제와 근거를 포함합니다.</p><div class="inline-actions">'+
    act('HTML 보고서 저장','save-report','primary','download')+act('인쇄 / PDF','print-report','secondary','report')+act('작업 기록 내보내기','export-project','quiet','download')+'</div>'));
}
function easyContent(s:ViewState):string {
  switch(s.page){case 'home':return landing(s);case 'overview':return results(s);case 'code':return code(s);case 'tests':return tests(s);
    case 'issues':return issues(s);case 'recheck':return recheckView(s);case 'report':return report(s);
    case 'settings':return pageHead('설정','표시 방식과 작업 기록을 관리합니다.')+card('화면 모드','<p>상세 모드에서는 코드 줄, 실행 기록, 화면 비교와 환경 설정을 볼 수 있습니다.</p>'+act('상세 모드로 전환','toggle-mode','primary','sliders'))+
      card('작업 기록',act('프로젝트 관리','projects','secondary','folder')+act('백업 복원','restore-project','secondary','upload'));
    default:return pageHead(labels[s.page]??'검사','')+act('상세 모드에서 열기','toggle-mode','primary','sliders');}
}
export function easyShell(s:ViewState) {
  const navItems:Page[]=['overview','code','tests','issues','recheck','report'];
  return '<div class="easy-app"><header class="easy-top"><button class="easy-brand" data-action="go-home">'+mark+'<span><strong>PatchScope</strong><small>프로그램 업데이트 검증실</small></span></button>'+
    '<div class="easy-top-actions">'+act('사용 방법','help','quiet','file')+act('예시 파일','download-example','quiet','download')+act('설정','go-settings','quiet','settings')+'</div></header>'+
    (s.page!=='home'&&s.bundle?'<div class="easy-workbar"><span class="work-name">'+icon('folder')+' '+esc(s.bundle.project.name)+'</span><nav aria-label="검사 메뉴">'+navItems.filter(p=>p!=='recheck'||s.bundle!.versions.length>=3).map(p=>
      '<button data-action="navigate" data-page="'+p+'" '+(s.page===p?'aria-current="page"':'')+'>'+labels[p]+'</button>').join('')+'</nav>'+act('프로젝트','projects','quiet','folder')+'</div>':'')+
    '<main class="easy-main" id="main" tabindex="-1">'+(s.error?'<div class="notice danger" role="alert">'+esc(s.error)+'</div>':'')+
    (s.busy?'<div class="notice" role="status">'+esc(s.busy)+'…</div>':'')+easyContent(s)+'</main>'+
    '<footer class="easy-footer"><span>PatchScope · 간편 모드</span>'+act('상세 모드','toggle-mode','quiet','sliders')+'</footer></div>';
}
