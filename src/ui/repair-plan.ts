import type {Bundle, RepairPlan} from '../core/contracts.ts';
import type {Analysis} from '../core/compare.ts';
import {categoryLabels, optionLabels, scopeLabels, suggestedPlan} from '../core/review-plan.ts';
import {button, esc, field, select} from './components.ts';

export function repairPlanView(b:Bundle|undefined,before:string,after:string,analysis?:Analysis) {
  if(!b||!before||!after)return '<div class="easy-heading"><h1>수정 조건</h1></div><p>프로그램 두 버전을 먼저 등록하세요.</p>'+button('프로그램 비교하기','new-project','folder','primary');
  const suggested=suggestedPlan(b,before,after), plan=b.repairPlan??suggested;
  const scenarioChecks=plan.checks.filter(x=>x.scenarioId);
  const scenarios=b.scenarios.map(s=>{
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
  return '<div class="easy-heading"><div><h1>어떤 기능은 그대로 유지해야 하나요?</h1><p>수정할 범위와 유지 조건을 고르면 다음 요청서와 재검사에 함께 사용합니다.</p></div></div>'+
    '<form data-form="repair-plan" class="plan-form"><section class="easy-panel"><h2>유지할 기능</h2><p>검사 항목에서 유지할 기능을 고르세요. 확인하지 않은 기능은 직접 확인할 항목으로 남습니다.</p>'+
    (scenarios||'<p class="muted">아직 검사 항목이 없습니다. 기능 검사에서 추가하거나 아래에 직접 적으세요.</p>')+
    (['existing','added','screen','custom'] as const).map(k=>field(categoryLabels[k]+' 직접 추가',
      '<textarea name="extra:'+k+'" maxlength="4000" placeholder="한 줄에 하나씩 입력하세요">'+esc(extras(k))+'</textarea>')).join('')+
    '</section><section class="easy-panel"><h2>수정 범위</h2>'+
    field('수정 요청 범위',select('scope',plan.scope,Object.entries(scopeLabels)))+
    '<p class="muted">선택한 범위는 AI에 전달할 요청 조건입니다. 외부 AI의 파일 수정을 강제로 제한하지 않습니다.</p>'+
    '<details><summary>파일별 허용과 유지 조건</summary><p>직접 지정한 파일은 수정 완료 후 변경 여부를 확인합니다.</p>'+
    (fileRows||'<p>표시할 변경 파일이 없습니다.</p>')+
    field('추가 수정 허용 파일','<textarea name="allow-extra" maxlength="8000" placeholder="상대 경로를 한 줄에 하나씩"></textarea>')+
    field('추가 유지할 파일','<textarea name="protect-extra" maxlength="8000" placeholder="상대 경로를 한 줄에 하나씩"></textarea>')+'</details>'+
    '</section><section class="easy-panel"><h2>요청에 포함할 조건</h2>'+
    Object.entries(optionLabels).map(([k,label])=>'<label class="check-field"><input type="checkbox" name="option" value="'+k+'" '+
      (plan.options.includes(k as RepairPlan['options'][number])?'checked':'')+'> '+esc(label)+'</label>').join('')+
    field('추가 요청','<textarea name="notes" maxlength="2000" placeholder="필요한 조건을 적어 주세요.">'+esc(plan.notes)+'</textarea>')+
    '<div class="inline-actions"><button class="btn primary" type="submit">수정 조건 저장</button>'+button('발견된 문제 보기','go-issues','arrow','secondary')+'</div></section></form>';
}
