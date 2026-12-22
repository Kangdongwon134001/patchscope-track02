import {lineDiff,alignDiff} from '../core/diff.ts';
import {currentVersions, type ViewState, type Page} from './state.ts';
import {esc,icon,button,mark,field,select,date} from './components.ts';
import {issuesFor} from '../core/issues.ts';
import {reviewsFor} from '../core/feature-reviews.ts';
import {planFor,scopeLabels} from '../core/review-plan.ts';
import {pairKey} from '../core/contracts.ts';
import {profileView} from './project-profile.ts';

const act=(label:string,action:string,kind='secondary',ico?:string,attrs='')=>button(label,action,ico,kind,attrs);
const nav=(label:string,page:Page,kind='secondary')=>act(label,'navigate',kind,undefined,'data-page="'+page+'"');
const head=(title:string,desc:string,actions='')=>'<div class="product-heading"><div><h1>'+esc(title)+'</h1><p>'+esc(desc)+'</p></div><div class="inline-actions">'+actions+'</div></div>';
const panel=(title:string,body:string)=>'<section class="product-panel"><h2>'+esc(title)+'</h2>'+body+'</section>';
const tag=(label:string,kind='neutral')=>'<span class="status-tag '+kind+'">'+esc(label)+'</span>';
const noProject=()=>head('프로젝트','비교할 프로그램을 등록하거나 저장된 프로젝트를 여세요.',act('내 프로그램 비교하기','new-project','primary','plus'))+
  panel('저장된 프로젝트',act('프로젝트 열기','projects','secondary','folder'));
function versions(s:ViewState) {
  if(!s.bundle)return '';
  const opts:[string,string][]=[['','선택하세요'],...s.bundle.versions.map(v=>[v.id,v.label] as [string,string])];
  return '<div class="product-version-picker">'+field('수정 전',select('before',s.settings.before,opts,'data-change="before"'))+
    '<span class="version-arrow">'+icon('arrow')+'</span>'+field('수정 후',select('after',s.settings.after,opts,'data-change="after"'))+
    act('버전 등록','add-version','secondary','plus')+'</div>';
}
export function productLanding(s:ViewState) {
  const recent=s.projects.slice(0,3);
  return '<section class="product-hero"><div class="product-hero-copy"><div class="hero-brand-label">'+icon('branch',16)+' 프로그램 업데이트 검증실</div>'+
    '<h1>프로그램을 수정한 뒤<br class="hero-break"> 문제가 생겼나요?</h1>'+
    '<p>수정 전후의 프로그램을 비교하고 오류와 관련된 코드를 찾아보세요. 유지할 기능을 정리해 AI 수정 요청서를 만들 수 있습니다.</p>'+
    '<div class="hero-actions">'+act('내 프로그램 비교하기','new-project','primary','folder')+act('예시로 체험하기','guided-experience','secondary','play')+'</div>'+
    '<small>파일 없이 Memora 예시를 바로 체험할 수 있습니다.</small></div>'+
    '<div class="hero-illustration" aria-hidden="true"><div class="mini-window"><div class="mini-bar"><i></i><i></i><i></i></div>'+
    '<div class="mini-code"><span>−</span><b>기존 기능</b><em></em><em></em></div><div class="mini-code changed"><span>+</span><b>변경된 내용</b><em></em><em></em></div>'+
    '<div class="mini-check">'+icon('check',17)+' 유지할 기능 확인</div></div></div></section>'+
    '<section class="product-how"><h2>이렇게 사용합니다</h2><div class="how-steps">'+[
      ['01','프로그램 비교','수정 전후 파일을 등록합니다.'],['02','문제 확인','발견한 문제와 관련 코드를 살펴봅니다.'],['03','수정 요청 및 확인','유지할 기능을 정리하고 수정 결과를 확인합니다.']
    ].map(([n,t,d])=>'<div class="how-step"><span>'+n+'</span><div><strong>'+t+'</strong><p>'+d+'</p></div></div>').join('')+'</div></section>'+
    (recent.length?panel('최근 프로젝트','<div class="product-list">'+recent.map(p=>'<div><span><strong>'+esc(p.name)+'</strong><small>'+esc(date(p.updatedAt))+(p.stage?' · '+esc(p.stage):'')+'</small></span>'+
      act('이어하기','select-project','secondary','arrow','data-id="'+esc(p.id)+'"')+'</div>').join('')+'</div>'):'');
}
export function productProject(s:ViewState) {
  const b=s.bundle;if(!b)return noProject();
  return head('프로젝트','등록한 프로그램과 비교할 버전을 관리합니다.',act('프로젝트 열기','projects','secondary','folder')+act('새 프로젝트','new-project','primary','plus'))+
    panel(b.project.name,versions(s)+'<div class="product-list">'+b.versions.map(v=>'<div><span><strong>'+esc(v.label)+'</strong><small>'+v.files.length+'개 파일 · '+esc(date(v.createdAt))+'</small></span></div>').join('')+'</div>'+
    '<div class="inline-actions">'+act('버전 관리','manage-versions','secondary','branch')+act('이름 변경','rename-project','quiet',undefined,'data-id="'+esc(b.project.id)+'"')+
    act('작업 기록 내보내기','export-project','quiet','download')+'</div>'+
    (b.project.exampleId==='onbit'?'<details class="product-details"><summary>Memora 버전 직접 체험</summary>'+
      act('버전 선택해서 체험','preview-example','secondary','play','data-id="onbit"')+'</details>':''))+
    '<div class="product-next">'+nav('변경 내용 확인','overview','primary')+'</div>';
}
export function productChanges(s:ViewState) {
  const b=s.bundle,a=s.analysis,{before,after}=currentVersions(s);
  if(!b||!before||!after)return productProject(s);
  if(!a)return head('변경 내용','두 버전의 코드를 비교합니다.')+versions(s)+panel('코드 비교',s.progress!==null?'<p>비교 중입니다.</p>':act('다시 비교하기','analyze','primary','refresh'));
  const features=reviewsFor(b,before.id,after.id,a.universal);
  const tab=s.contentTab??'features';
  const tabs='<div class="product-tabs" role="group" aria-label="변경 내용 보기">'+([['features','기능별 보기'],['files','파일별 보기'],['code','코드 비교']] as const).map(([k,l])=>
    act(l,'content-tab',tab===k?'selected':'quiet',undefined,'data-id="'+k+'" aria-pressed="'+(tab===k)+'"')).join('')+'</div>';
  const groups=[['changed','직접 변경한 기능'],['affected','영향을 받을 수 있는 기능'],['added','새롭게 추가한 기능'],['removed','삭제되었을 수 있는 기능']] as const;
  const visible=groups.map(([key,label])=>{
    const list=features.filter(f=>f.category===key&&!f.excluded);
    return list.length?'<section class="change-group"><h3>'+label+' <small>'+list.length+'개</small></h3><div class="product-list">'+list.map(f=>
      '<div><span><strong>'+esc(f.name)+'</strong><small>'+esc(f.description||'코드에서 찾은 기능 후보')+'</small></span>'+
      act('관련 코드','feature-code','quiet','code','data-id="'+esc(f.id)+'"')+'</div>').join('')+'</div></section>':'';
  }).join('');
  const selected=a.changes.find(c=>c.path===s.selectedFile)??a.changes[0];
  const old=selected?before.files.find(f=>f.path===(selected.oldPath??selected.path))?.text??'':'';
  const next=selected?after.files.find(f=>f.path===selected.path)?.text??'':'';
  const diff=lineDiff(old,next);
  const cell=(v:ReturnType<typeof alignDiff>[number]['old'],side:'before'|'after')=>'<div class="split-line '+(v?.kind??'blank')+(side==='after'&&v?.line===s.focusLine?' focused-line':'')+'"'+(v?' data-code-line="'+v.line+'" data-side="'+side+'"':'')+'><span>'+(v?.line??'')+'</span><code>'+esc(v?.text??'')+'</code></div>';
  const diffView=selected?field('비교할 파일',select('content-file',selected.path,a.changes.map(c=>[c.path,c.path]),'data-change="content-file"'))+
    (diff.limited?'<p>파일이 크거나 텍스트가 없어 줄 비교를 생략했습니다.</p>':
      '<div class="product-diff"><div><strong>수정 전</strong>'+alignDiff(diff.parts).slice(0,200).map(r=>cell(r.old,'before')).join('')+'</div>'+
      '<div><strong>수정 후</strong>'+alignDiff(diff.parts).slice(0,200).map(r=>cell(r.next,'after')).join('')+'</div></div>'+
      act('전체 코드 보기','simple-file','quiet','code','data-path="'+esc(selected.path)+'"')):'<p>변경 파일이 없습니다.</p>';
  const files=a.changes.map(c=>'<div><span><strong>'+esc(c.path)+'</strong><small>'+esc(c.kind==='added'?'추가':c.kind==='removed'?'삭제':c.kind==='renamed'?'이름 변경':'수정')+'</small></span>'+
    act('코드 보기','simple-file','quiet','code','data-path="'+esc(c.path)+'"')+'</div>').join('');
  return head('변경 내용','수정 전후의 차이를 기능과 파일별로 확인합니다.')+versions(s)+
    '<div class="change-summary"><span><b>'+a.changes.length+'</b> 변경 파일</span>'+groups.map(([key,label])=>'<span><b>'+features.filter(f=>f.category===key&&!f.excluded).length+'</b> '+label+'</span>').join('')+'</div>'+
    '<section class="product-panel">'+tabs+(tab==='features'?(visible||'<p>변경된 기능 후보가 없습니다. 파일별 보기에서 변경 내용을 확인하세요.</p>'):
      tab==='code'?diffView:'<div class="product-list">'+(files||'<p>변경 파일이 없습니다.</p>')+'</div>')+'</section>'+
    (a.universal?'<details class="product-details"><summary>프로젝트 구조 상세 보기</summary>'+profileView(a.universal)+'</details>':'')+
    '<div class="product-next">'+nav('문제 확인하기','issues','primary')+'</div>';
}
export function productIssues(s:ViewState) {
  const b=s.bundle,{before,after}=currentVersions(s);if(!b||!before||!after)return productProject(s);
  const issues=issuesFor(b,before.id,after.id,s.analysis).filter(i=>i.state==='new');
  const rows=issues.map(i=>'<div class="issue-product-row" data-select-issue-row><div>'+tag(i.manual?'직접 입력':i.kind==='test'?'검사에서 발견':'코드 확인 필요',i.manual?'neutral':'warn')+
    '<strong>'+esc(i.title)+'</strong><p>'+esc(i.manual?i.manual.actual:i.evidence)+'</p>'+
    (i.file?'<small>관련 코드 후보 · '+esc(i.file)+(i.line?':'+i.line:'')+'</small>':'')+'</div>'+
    '<div class="inline-actions">'+act('내용 보기','open-issue','quiet','file','data-key="'+esc(i.key)+'"')+
    (i.file?act('관련 코드','issue-code','quiet','code','data-path="'+esc(i.file)+'" data-line="'+i.line+'"'):'')+
    act('요청서 만들기','request-issue','quiet','copy','data-key="'+esc(i.key)+'"')+'</div></div>').join('');
  return head('문제 확인','직접 발견한 현상과 검사 결과를 구분해 확인합니다.',act('문제 직접 입력','manual-issue','primary','plus'))+
    panel('확인할 문제',rows||'<p>아직 기록된 문제가 없습니다. 발생한 현상을 직접 입력할 수 있습니다.</p>')+
    '<div class="product-next">'+nav('수정 요청 작성','plan','primary')+'</div>';
}
export function productPlan(s:ViewState) {
  const b=s.bundle,{before,after}=currentVersions(s);if(!b||!before||!after)return productProject(s);
  const plan=planFor(b,before.id,after.id), all=issuesFor(b,before.id,after.id,s.analysis).filter(i=>i.state==='new');
  const reviews=reviewsFor(b,before.id,after.id,s.analysis?.universal).filter(f=>!f.excluded&&f.category!=='removed');
  const checks=plan.checks;
  const issueRows=all.map((i,n)=>'<label class="product-check"><input type="checkbox" name="plan-issue" value="'+esc(i.key)+'" '+
    (plan.issueKeys.includes(i.key)||(!plan.issueKeys.length&&n===0)?'checked':'')+'><span><strong>'+esc(i.title)+'</strong><small>'+esc(i.manual?i.manual.actual:i.evidence)+'</small></span></label>').join('');
  const scenarioRows=b.scenarios.map(sc=>{
    const c=checks.find(x=>x.scenarioId===sc.id),cat=c?.category??'existing';
    return '<label class="product-check"><input type="checkbox" name="scenario-check" value="'+esc(sc.id)+'" '+(c?.selected?'checked':'')+'>'+
      '<input type="hidden" name="category:'+esc(sc.id)+'" value="'+esc(cat)+'"><span><strong>'+esc(sc.name)+'</strong><small>'+(cat==='added'?'추가한 기능':'기존 기능')+'</small></span></label>';
  }).join('');
  const featureRows=reviews.map(f=>'<div class="product-feature"><span><strong>'+esc(f.name)+'</strong><small>'+esc(f.category==='added'?'추가한 기능':'코드에서 찾은 기능')+'</small></span>'+
    select('feature-role:'+f.id,f.role,[['none','선택 안 함'],['keep','유지'],['fix','수정'],['both','수정 후 유지']],'aria-label="'+esc(f.name)+' 수정 조건"')+'</div>').join('');
  return head('수정 요청','수정할 문제와 유지할 기능을 골라 요청서를 만듭니다.')+
    '<form data-form="repair-plan" class="product-plan"><div>'+panel('수정할 문제',issueRows||'<p>먼저 발견한 문제를 입력하세요.</p>'+act('문제 직접 입력','manual-issue','secondary','plus'))+
    panel('유지할 기능', '<p>수정 후에도 남아 있어야 하는 기능을 선택하세요.</p>'+
      (scenarioRows||featureRows||'<p>선택할 기능이 없습니다. 상세 설정에서 직접 추가할 수 있습니다.</p>')+
      (scenarioRows&&featureRows?'<details class="product-details"><summary>코드에서 찾은 기능도 보기</summary>'+featureRows+'</details>':''))+
    panel('추가 요청',plan.options.map(o=>'<input type="hidden" name="option" value="'+esc(o)+'">').join('')+
      [...new Set([...plan.allowedFiles,...plan.protectedFiles])].map(p=>'<input type="hidden" name="file-path" value="'+esc(p)+'"><input type="hidden" name="file-rule" value="'+(plan.protectedFiles.includes(p)?'protect':'allow')+'">').join('')+
      (['existing','added','screen','custom'] as const).map(k=>'<input type="hidden" name="extra:'+k+'" value="'+esc(plan.checks.filter(c=>!c.scenarioId&&c.category===k&&c.selected).map(c=>c.label).join(String.fromCharCode(10)))+'">').join('')+
      field('AI에 더 전달할 내용','<textarea name="notes" maxlength="2000" placeholder="필요한 조건을 적어 주세요.">'+esc(plan.notes)+'</textarea>')+
      '<details class="product-details"><summary>수정 범위 설정</summary>'+field('수정 범위',select('scope',plan.scope,Object.entries(scopeLabels)))+'</details>')+
    '<div class="product-next"><button class="btn primary" type="submit" name="intent" value="request">AI 수정 요청서 만들기</button>'+
    act('상세 설정','advanced-plan','quiet','sliders')+'</div></div></form>';
}
