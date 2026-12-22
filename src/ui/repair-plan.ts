import type {Bundle, RepairPlan} from '../core/contracts.ts';
import type {Analysis} from '../core/compare.ts';
import {categoryLabels, optionLabels, scopeLabels, suggestedPlan,planFor,featureLabels,scenariosForPair,statusLabel} from '../core/review-plan.ts';
import {reviewsFor} from '../core/feature-reviews.ts';
import {pairKey} from '../core/contracts.ts';
import {profileView} from './project-profile.ts';
import {button, esc, field, select} from './components.ts';
import {issuesFor} from '../core/issues.ts';

export function repairPlanView(b:Bundle|undefined,before:string,after:string,analysis?:Analysis) {
  if(!b||!before||!after)return '<div class="easy-heading"><h1>수정 조건</h1></div><p>프로그램 두 버전을 먼저 등록하세요.</p>'+button('프로그램 비교하기','new-project','folder','primary');
  const suggested=suggestedPlan(b,before,after), plan=planFor(b,before,after);
  const candidates=analysis?.universal?.features??[], reviews=reviewsFor(b,before,after,analysis?.universal);
  const manualIssues=b.manualIssues.filter(x=>x.before===before&&x.after===after);
  const checks=new Map<string,Map<string,typeof b.featureChecks[number]>>();
  for(const check of b.featureChecks.filter(x=>x.pair===pairKey(before,after))) {
    const byVersion=checks.get(check.featureId)??new Map();byVersion.set(check.versionId,check);checks.set(check.featureId,byVersion);
  }
  const featureRows=reviews.map(f=>{
    const c=candidates.find(x=>x.id===f.id), locations=[...(c?.after??[]),...(c?.before??[])];
    const problem=manualIssues.some(i=>i.featureId===f.id||i.feature===f.name);
    const places=[...new Set(locations.map(l=>l.path+':'+l.line+(l.symbol?' · '+l.symbol:'')))].slice(0,4);
    const recorded=[...(checks.get(f.id)?.values()??[])].map(x=>(b.versions.find(v=>v.id===x.versionId)?.label??x.versionId)+' · '+statusLabel[x.result]);
    return '<article class="feature-row" data-feature-row data-feature-name="'+esc(f.name)+'" data-feature-category="'+esc(f.category)+'" data-search="'+esc(f.name+' '+f.description+' '+locations.map(l=>l.path).join(' '))+'" '+(f.excluded?'hidden':'')+'>'+
      '<input type="hidden" name="feature-id" value="'+esc(f.id)+'"><div class="feature-row-main"><div><strong>'+esc(f.name)+'</strong>'+
      '<small>'+esc(featureLabels[f.category])+' · '+(f.manual?'직접 추가':'분석한 기능 후보')+' · '+esc(c?.confidence??'사용자 입력')+
      (c?.codeChanged&&c.category==='moved'?' · 코드도 변경됨':'')+
      (problem?' · 문제 입력됨':'')+'</small></div>'+
      select('feature-role:'+f.id,f.role,[['none','조건 없음'],['keep','유지할 기능'],['fix','수정할 기능'],['both','문제만 수정하고 나머지 유지']],'aria-label="'+esc(f.name)+' 수정 조건"')+'</div>'+
      '<details class="feature-evidence" data-persist-detail="'+esc(f.id)+'"><summary>코드 근거 및 관리</summary><p class="muted">'+esc(f.description||'설명을 직접 추가할 수 있습니다.')+'</p><p class="muted">관련 파일과 함수 · '+esc(places.join(' / ')||'연결 근거를 찾지 못했습니다.')+'</p>'+
      (c?'<p class="muted">찾은 근거 · '+esc(c.evidence.join(' / '))+'</p>':'')+
      '<p class="muted">직접 검사 · '+esc(recorded.join(' / ')||'아직 기록 없음')+'</p>'+
      '</details><div class="inline-actions">'+button('이름·분류 수정','edit-feature','file','quiet','data-id="'+esc(f.id)+'"')+
      button('관련 코드','feature-code','code','quiet','data-id="'+esc(f.id)+'" '+(locations.length?'':'disabled'))+
      button('직접 검사 기록','feature-check','test','quiet','data-id="'+esc(f.id)+'"')+
      button('목록에서 제외','exclude-feature','close','quiet','data-id="'+esc(f.id)+'"')+'</div></article>';
  });
  const groupLabels:Record<string,string>={changed:'직접 변경된 기능',affected:'변경의 영향을 받을 수 있는 기능',added:'추가한 기능',existing:'기존 기능',moved:'이동한 기능',removed:'삭제된 기능',review:'추가 확인할 후보'};
  const internal=(f:typeof reviews[number])=>!f.manual&&!f.nameEdited&&/^[A-Za-z_$][\w$]*$/.test(f.name);
  const groups=['changed','affected','added','existing','moved','removed','review'].map(k=>({key:k,rows:featureRows.filter((_,i)=>!reviews[i].excluded&&!internal(reviews[i])&&reviews[i].category===k)})).filter(g=>g.rows.length);
  const groupedRows=(added:boolean)=>groups.filter(g=>(g.key==='added')===added).map((g,i)=>'<details class="feature-group" data-feature-group data-persist-detail="group-'+g.key+'" '+(i===0?'open':'')+'><summary>'+groupLabels[g.key]+' <small>'+g.rows.length+'개</small></summary>'+
    g.rows.slice(0,5).join('')+(g.rows.length>5?'<details data-persist-detail="more-'+g.key+'"><summary>나머지 '+(g.rows.length-5)+'개 보기</summary>'+g.rows.slice(5).join('')+'</details>':'')+'</details>').join('');
  const excludedCount=reviews.filter(f=>f.excluded).length;
  const excludedRows=reviews.filter(f=>f.excluded).map(f=>'<div class="inline-actions"><span>'+esc(f.name)+'</span>'+
    button('목록에 복원','restore-feature','refresh','quiet','data-id="'+esc(f.id)+'"')+'</div>').join('');
  const scenarioChecks=plan.checks.filter(x=>x.scenarioId);
  const scenarios=scenariosForPair(b,before,after).map(s=>{
    const saved=scenarioChecks.find(x=>x.scenarioId===s.id);
    const fallback=suggested.checks.find(x=>x.scenarioId===s.id);
    const c=saved??fallback;
    return '<div class="plan-check-row"><label class="check-field"><input type="checkbox" name="scenario-check" value="'+esc(s.id)+'" '+(c?.selected?'checked':'')+'> '+esc(s.name)+'</label>'+
      select('category:'+s.id,c?.category??'existing',Object.entries(categoryLabels),'aria-label="'+esc(s.name)+' 분류"')+'</div>';
  }).join('');
  const extras=(category:keyof typeof categoryLabels)=>plan.checks.filter(x=>!x.scenarioId&&x.category===category&&x.selected).map(x=>x.label).join('\n');
  const paths=[...new Set([...(analysis?.changes.map(c=>c.path)??[]),...plan.allowedFiles,...plan.protectedFiles])].sort();
  const fileRows=paths.map(path=>'<div class="plan-file-row"><input type="hidden" name="file-path" value="'+esc(path)+'"><code>'+esc(path)+'</code>'+
    select('file-rule',plan.protectedFiles.includes(path)?'protect':plan.allowedFiles.includes(path)?'allow':'none',
      [['none','별도 지정 없음'],['allow','수정 허용'],['protect','유지할 파일']],'aria-label="'+esc(path)+' 수정 조건"')+'</div>').join('');
  const issueRows=issuesFor(b,before,after,analysis).map(i=>'<label class="plan-issue-choice"><input type="checkbox" name="plan-issue" data-select-issue="'+esc(i.key)+'" value="'+esc(i.key)+'" '+(plan.issueKeys.includes(i.key)?'checked':'')+'><span><strong>'+esc(i.title)+'</strong><small>'+esc(i.manual?'직접 입력 · 자동 검사 미확인':i.evidence)+'</small></span></label>').join('');
  return '<div class="easy-heading"><div><h1>어떤 부분을 고치고 무엇을 유지할까요?</h1><p>수정할 기능과 그대로 남겨야 하는 기능을 선택하면 AI 수정 요청서에 반영됩니다.</p></div></div>'+
    '<form data-form="repair-plan" class="plan-form plan-workbench"><div class="plan-primary"><section class="easy-panel"><h2>1. 수정할 문제</h2><p>검사에서 발견한 문제와 직접 입력한 현상을 선택하세요.</p>'+
    (issueRows||'<p class="muted">아직 확인한 문제가 없습니다.</p>')+button('문제 직접 입력','manual-issue','plus','secondary')+'</section>'+
    '<section class="easy-panel"><h2>2. 유지할 기존 기능</h2><p>실제 소스에서 찾은 후보입니다. 코드에 존재해도 정상 작동이 확인된 것은 아닙니다. 수정할 부분과 유지할 부분을 선택하세요.</p>'+
    '<div class="inline-actions"><input type="search" data-feature-search placeholder="기능명·파일 검색" aria-label="기능 후보 검색">'+
    button('모두 유지 선택','feature-all','check','secondary')+button('모두 해제','feature-clear','close','quiet')+
    button('기능 직접 추가','add-feature','plus','secondary')+button('문제 직접 입력','manual-issue','issue','secondary')+'</div>'+
    (groupedRows(false)||'<p class="muted">표시할 기존 기능 후보가 없습니다.</p>')+
    (reviews.some(f=>!f.excluded&&internal(f))?'<details class="feature-group"><summary>이름을 직접 정할 후보</summary><p>화면에 표시할 이름을 확인하거나 직접 작성하세요.</p>'+featureRows.filter((_,i)=>!reviews[i].excluded&&internal(reviews[i])).join('')+'</details>':'')+
    (excludedCount?'<details><summary>제외한 후보 '+excludedCount+'개</summary>'+excludedRows+'</details>':'')+
    '</section><section class="easy-panel"><h2>3. 새롭게 추가한 기능</h2><p>추가한 기능의 유지 여부를 선택하세요.</p>'+(groupedRows(true)||'<p class="muted">추가된 기능 후보가 없습니다.</p>')+
    '<p class="muted">같은 기능에 두 조건이 필요하면 ‘문제만 수정하고 나머지 유지’를 선택하세요.</p>'+
    '<input type="hidden" name="feature-pair" value="'+esc(pairKey(before,after))+'"></section>'+
    '<section class="easy-panel"><details><summary>등록한 실행 검사와 직접 지정 조건</summary>'+
    (scenarios||'<p class="muted">등록된 실행 검사 항목이 없습니다.</p>')+
    (['existing','added','screen','custom'] as const).map(k=>field(categoryLabels[k]+' 직접 추가',
      '<textarea name="extra:'+k+'" maxlength="4000" placeholder="한 줄에 하나씩 입력하세요">'+esc(extras(k))+'</textarea>')).join('')+
    '</details></section><section class="easy-panel"><h2>4. 수정 범위</h2><p>아래 요청 조건에서 기존 디자인과 데이터 유지 여부를 선택할 수 있습니다.</p></section>'+
    '<section class="easy-panel"><h2>파일별 수정 범위</h2>'+
    field('수정 요청 범위',select('scope',plan.scope,Object.entries(scopeLabels)))+
    '<p class="muted">선택한 범위는 AI에 전달할 요청 조건입니다. 외부 AI의 파일 수정을 강제로 제한하지 않습니다.</p>'+
    '<details><summary>파일별 허용과 유지 조건</summary><p>직접 지정한 파일은 수정 완료 후 변경 여부를 확인합니다.</p>'+
    (fileRows||'<p>표시할 변경 파일이 없습니다.</p>')+
    field('추가 수정 허용 파일','<textarea name="allow-extra" maxlength="8000" placeholder="상대 경로를 한 줄에 하나씩"></textarea>')+
    field('추가 유지할 파일','<textarea name="protect-extra" maxlength="8000" placeholder="상대 경로를 한 줄에 하나씩"></textarea>')+'</details>'+
    '</section><section class="easy-panel"><h2>5. 추가 요청 사항</h2>'+
    Object.entries(optionLabels).map(([k,label])=>'<label class="check-field"><input type="checkbox" name="option" value="'+k+'" '+
      (plan.options.includes(k as RepairPlan['options'][number])?'checked':'')+'> '+esc(label)+'</label>').join('')+
    field('추가 요청','<textarea name="notes" maxlength="2000" placeholder="필요한 조건을 적어 주세요.">'+esc(plan.notes)+'</textarea>')+
    '<div class="inline-actions"><button class="btn primary" type="submit">수정 조건 저장</button>'+button('발견된 문제 보기','go-issues','arrow','secondary')+'</div></section>'+
    '<details class="easy-panel"><summary>프로젝트 구조 분석</summary>'+profileView(analysis?.universal)+'</details></div>'+
    '<aside class="plan-summary easy-panel" aria-label="현재 수정 조건"><h2>현재 수정 조건</h2><div data-plan-summary><p>조건을 선택하면 여기에 요약됩니다.</p></div><small>저장 후 AI 수정 요청서에 반영됩니다.</small></aside></form>';
}
