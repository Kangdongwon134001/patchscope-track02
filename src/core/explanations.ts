import type {Bundle, Step} from './contracts.ts';
import type {Issue} from './issues.ts';
import {compareRuns, latestRun} from './results.ts';

const actions:Record<Step['action'],string>={
  goto:'화면 열기',click:'누르기',fill:'입력하기',select:'선택하기',
  text:'문구 확인하기',visible:'표시 여부 확인하기',url:'주소 확인하기',wait:'잠시 기다리기'
};
function readableTarget(step:Step):string {
  if(step.label)return step.label;
  const text=step.target.match(/^text=["'](.+)["']$/)?.[1] ??
    step.target.match(/\[aria-label=["']([^"']+)["']\]/)?.[1];
  if(text)return text.slice(0,100);
  if(step.action==='text'&&step.value)return step.value.slice(0,100)+' 문구';
  return '';
}
export function describeStep(step:Step):string {
  if(step.action==='goto')return '프로그램 시작 화면 열기';
  const label=readableTarget(step);
  if(!label)return actions[step.action];
  if(step.action==='click')return /(?:누르기|선택하기)$/.test(label)?label:
    label+(step.target.includes('data-action="mode"')?' 선택하기':' 누르기');
  if(step.action==='fill')return label+'에 입력하기';
  if(step.action==='select')return label+'에서 선택하기';
  return label+' '+actions[step.action];
}
function failedStepText(step:Step|undefined,message:string):string {
  if(step?.action==='text'){
    const actual=message.match(/기대 문구 불일치 · 실제:\s*([^\n]*)/)?.[1]?.trim();
    if(actual)return '화면에 표시된 문구는 “'+actual.slice(0,180)+'”이었습니다.';
    return '기대한 문구가 화면에 표시되는지 확인하지 못했습니다.';
  }
  if(step?.action==='visible'){
    const label=readableTarget(step);
    return label?'“'+label+'” 표시 여부를 확인하지 못했습니다.':'기대하던 화면 요소가 표시되는지 확인하지 못했습니다.';
  }
  if(step?.action==='click'){
    const label=readableTarget(step);
    return label?'“'+label+'” 누르기 단계가 완료되지 않았습니다.':'화면을 누르는 단계가 완료되지 않았습니다.';
  }
  if(step?.action==='goto')return '프로그램 화면을 여는 단계를 완료하지 못했습니다.';
  if(step?.action==='url')return '기대한 화면 주소로 이동했는지 확인하지 못했습니다.';
  return '검사 중 기대한 결과를 확인하지 못했습니다.';
}
const staticNames:Record<string,string>={
  syntax:'코드 문법을 읽지 못했습니다.',json:'설정 파일의 문법을 읽지 못했습니다.',
  html:'화면 구성의 태그를 확인할 필요가 있습니다.',resource:'연결된 파일을 찾지 못했습니다.'
};

// Explanations describe only the evidence recorded by the checks. They do not infer a cause.
export function explainIssue(b:Bundle,before:string,after:string,i:Issue) {
  if(i.manual) {
    const m=i.manual;
    return {headline:m.feature+(m.part?' · '+m.part:'')+' · '+m.actual,summary:'사용자가 직접 입력한 현상입니다. 자동 검사로 확인하지 않았습니다.',
      before:'사용자가 설명한 기대 동작은 “'+m.expected+'”입니다.',after:'사용자 입력 · '+m.actual,
      expected:m.expected,actual:'사용자 입력 · '+m.actual,steps:m.steps,
      check:i.candidates?.length?'입력한 현상과 관련될 수 있는 변경 줄을 찾았습니다. 각 근거를 확인해 주세요.':
        '변경된 줄에서 입력한 기능과 일치하는 표현을 찾지 못했습니다. 관련 파일을 직접 확인해 주세요.',
      reason:'사용자 입력과 코드 변경을 비교했습니다. 실제 동작은 별도 확인이 필요합니다.'};
  }
  const sc=b.scenarios.find(s=>s.id===i.scenario);
  const t=compareRuns(latestRun(b,before),latestRun(b,after)).find(x=>x.id===i.scenario);
  const index=t?.after?.steps.findIndex(s=>s.status==='fail')??-1;
  const step=index>=0?sc?.steps.find(s=>s.id===t?.after?.steps[index]?.id)??sc?.steps[index]:undefined;
  const message=index>=0?t?.after?.steps[index]?.message??'':'';
  const steps=sc?.steps.map(describeStep)??[];
  if(i.kind!=='test'){
    const finding=staticNames[i.kind]??'코드에서 추가로 확인할 부분이 있습니다.';
    const headline=i.state==='resolved'?'수정 후에는 해당 코드 문제가 확인되지 않았습니다.':finding;
    return {headline,summary:i.state==='resolved'?'수정 전 코드에서 발견한 항목이 수정 후에는 확인되지 않았습니다.':'실행 전 코드 확인에서 점검할 부분이 발견되었습니다.',
      before:i.state==='resolved'?finding:'수정 전 코드와 비교한 결과입니다.',after:headline,expected:'표시된 파일의 내용을 확인해 주세요.',
      actual:headline,check:i.file?'“'+i.file+'” 파일의 표시된 줄을 확인해 주세요.':'관련 파일을 확인해 주세요.',
      steps,reason:'실행 전 코드 확인에서 발견한 내용입니다. 실제 화면의 동작은 별도로 확인해야 합니다.'};
  }
  const name=sc?.name??i.title;
  const comparable=t&&t.verdict!=='incomparable'&&t.verdict!=='blocked';
  const label=step?readableTarget(step):'';
  const checked=label&&step?.action==='visible'?'“'+label+'” 표시 확인':label&&step?.action==='text'?'“'+label+'” 문구 확인':'';
  const beforeText=!comparable?'수정 전 결과와 같은 조건으로 비교하지 못했습니다.':
    t.before?.status==='pass'?(sc?.expectation?'수정 전에는 '+sc.expectation+' 해당 검사를 통과했습니다.':
      '수정 전에는 '+(checked?checked+'을 포함한 ':'“'+name+'” ')+'검사를 통과했습니다.'):
    t.before?.status==='fail'?'수정 전에도 “'+name+'” 검사에서 기대한 결과를 확인하지 못했습니다.':
    '수정 전 결과를 확인하지 못했습니다.';
  const stepIndex=sc?.steps.findIndex(s=>s.id===step?.id)??-1;
  const previous=stepIndex>0?sc?.steps.slice(0,stepIndex).reverse().find(s=>s.action==='click'&&readableTarget(s)):undefined;
  const preceding=previous?readableTarget(previous):'';
  const context=preceding?(preceding.endsWith('버튼')?'“'+preceding+'”을 누른 뒤 ':'“'+preceding+'” 선택 후 '):'';
  const actual=t?.after?.status==='pass'?'수정 후에는 기대한 결과를 확인했습니다.':
    index>=0?(step?.action==='visible'&&context?context+failedStepText(step,message):failedStepText(step,message)):
    t?.after?.status==='fail'?'실행 중 오류가 기록되었습니다. 어떤 단계에서 문제가 생겼는지 추가 확인이 필요합니다.':
    '수정 후 실행 결과를 확인하지 못했습니다.';
  const headline=t?.verdict==='resolved'?'“'+name+'” 검사에서 수정이 확인되었습니다.':
    step?.action==='visible'&&label?context+'“'+label+'” 표시 여부를 확인하지 못했습니다.':
    step?.action==='click'&&label?'“'+label+'” 누르기 단계를 완료하지 못했습니다.':
    step?.action==='text'&&label&&message.includes('기대 문구 불일치 · 실제:')?'“'+label+'” 문구가 기대한 내용과 다릅니다.':
    '“'+name+'” 검사에서 기대한 결과를 확인하지 못했습니다.';
  const expected=sc?.expectation??'기대 동작이 기록되지 않았습니다. 검사할 동작의 기대 결과를 추가해 주세요.';
  const check=i.file?'“'+i.file+'”의 관련 변경 부분을 확인하고 같은 순서로 다시 검사해 주세요.':
    '문제 발생 과정을 확인한 뒤 같은 순서로 다시 검사해 주세요.';
  const reason=comparable?beforeText+' '+actual:'두 버전의 검사 조건과 실행 결과를 먼저 확인해 주세요.';
  return {headline,summary:reason,before:beforeText,after:actual,expected,actual,check,steps,reason};
}
