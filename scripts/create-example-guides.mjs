import fs from 'node:fs/promises';
import path from 'node:path';
const definitions=[
  {id:'onbit',name:'Memora',focus:'q-stop',steps:['물병 정렬 화면에서 시작하기를 누릅니다.','그만하기를 누릅니다.','시작 화면이 보이는지 확인합니다.']},
  {id:'tasks',name:'일정 메모',focus:'t-clear',steps:['시작 화면의 완료 항목 지우기를 누릅니다.','목록과 전체 개수가 갱신되는지 확인합니다.']},
  {id:'calculator',name:'간단 계산기',focus:'c-zero',steps:['첫 번째 수에 7, 연산에 나눗셈, 두 번째 수에 0을 입력합니다.','계산을 누르고 0으로 나눌 수 없다는 안내를 확인합니다.']}
];
// Memora has a separately maintained four-version guide and expected results.
for(const d of definitions.filter(d=>d.id!=='onbit')) {
  const dir=path.resolve('public/experience',d.id),sc=JSON.parse(await fs.readFile(path.join(dir,'scenarios.json'),'utf8')).scenarios;
  if(!sc.some(s=>s.id===d.focus))throw Error('확인할 동작을 찾지 못했습니다.');
  const expected={description:'설계한 기대 결과이며 실제 실행 결과와 별도입니다.',versions:{}};
  for(const v of ['before','fault','fixed'])expected.versions[v]=Object.fromEntries(sc.map(s=>[s.id,v==='fault'&&s.id===d.focus?'fail':'pass']));
  await fs.writeFile(path.join(dir,'expected.json'),JSON.stringify(expected,null,2)+'\n');
  const guide='# '+d.name+' 사용 안내\n\n'+
    '1. PatchScope의 예시 파일 받기에서 수정 전, 오류가 포함된 버전, 수정 완료 ZIP을 내려받습니다.\n'+
    '2. 예시로 바로 체험하기에서 두 화면을 조작합니다.\n'+
    d.steps.map((s,i)=>'   '+(i+1)+'. '+s).join('\n')+'\n'+
    '3. 저장된 검사 결과 보기에서 변경된 내용과 발견된 문제를 확인합니다.\n'+
    '4. 발견된 문제에서 AI 수정 요청서 만들기를 눌러 내용을 검토하고 복사합니다. 수정한 프로그램 다시 확인하기에서 세 버전을 비교합니다.\n'+
    '5. 검사 결과 보고서에서 HTML을 저장합니다.\n\n'+
    '직접 등록할 때는 내 프로그램 검사하기에서 ZIP 두 개를 넣습니다. 검사할 동작 정보는 기능 검사의 상세 모드에서 가져올 수 있습니다. '+
    '새 자동 검사는 로컬 실행기를 연결해야 합니다. 각 ZIP에는 의도적으로 만든 시험용 웹 프로그램이 들어 있습니다. '+
    'expected.json은 기대 결과이며, 실제 실행 결과는 각 버전의 result.json에 있습니다.\n';
  await fs.writeFile(path.join(dir,'guide.md'),guide);
}
