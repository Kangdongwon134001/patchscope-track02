import {navigate,routeLink} from './helpers/navigate.mjs';
import {chromium} from 'playwright';
import {createServer} from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';

const out=process.env.PATCHSCOPE_EVIDENCE||await fs.mkdtemp(path.join(os.tmpdir(),'patchscope-repair-'));
await fs.mkdir(out,{recursive:true});
let server,origin=process.env.PATCHSCOPE_URL;
if(!origin){
  server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
  await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;
}
const browser=await chromium.launch({headless:true,chromiumSandbox:true,
  ...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const ctx=await browser.newContext({viewport:{width:1440,height:960}});
const p=await ctx.newPage(), dlg=()=>p.locator('dialog[open]');
const nav=n=>navigate(p,n);
const shot=async n=>{if(process.env.PATCHSCOPE_EVIDENCE)await p.screenshot({path:path.join(out,n+'.png'),animations:'disabled'});};
try {
  await p.goto(origin,{waitUntil:'networkidle'});
  await p.getByRole('heading',{name:/하나를 고쳤더니 다른 기능이/}).waitFor();
  await shot('01-home');
  await p.locator('[data-action="preview-example"][data-id="onbit"]').last().click();
  await dlg().waitFor();
  for(const side of ['0','1']){
    const frame=p.frameLocator('[data-preview-frame="'+side+'"]');
    await frame.locator('[data-action="start"]').click();
    await frame.locator('[data-action="stop"]').click();
  }
  await shot('02-preview');
  await dlg().locator('[data-action="load-experience"]').click();
  await p.getByRole('heading',{name:'전체 검사 결과'}).waitFor({timeout:60000});
  await p.getByText('선택한 버전과 저장된 검사 결과를 불러왔습니다.',{exact:true}).waitFor();
  await nav('plan');
  await p.getByRole('heading',{name:/어떤 부분을 고치고 무엇을 유지/}).waitFor();
  const added=p.locator('select[name="category:q-move-count"]');
  assert.equal(await added.inputValue(),'added');
  assert.equal(await p.locator('[name="scenario-check"][value="q-move-count"]').isChecked(),true);
  await p.locator('select[name="scope"]').selectOption('custom');
  await p.getByText('파일별 허용과 유지 조건',{exact:true}).click();
  for(const row of await p.locator('.plan-file-row').all()){
    const file=await row.locator('[name="file-path"]').inputValue();
    if(['index.html','test-fault.js','sw.js'].includes(file))await row.locator('select').selectOption('allow');
    if(['app.js','styles.css'].includes(file))await row.locator('select').selectOption('protect');
  }
  await p.locator('[name="allow-extra"]').fill('sw.js');
  await p.locator('[name="notes"]').fill('옮긴 횟수 표시와 되돌리기는 유지해 주세요. 기존 설치의 캐시 갱신도 확인해 주세요.');
  assert.equal(await p.locator('select[name="scope"]').inputValue(),'custom');
  assert.equal(await p.locator('[name="allow-extra"]').inputValue(),'sw.js');
  await p.getByText('파일별 허용과 유지 조건',{exact:true}).click();
  await shot('03-plan');
  await p.getByRole('button',{name:'수정 조건 저장'}).click();
  await p.getByText('수정 조건을 저장했습니다.',{exact:true}).waitFor();
  await nav('issues');
  await p.locator('[data-action="open-issue"][data-key="test:q-stop"]').click();
  assert.match(await dlg().innerText(),/그만하기/);await shot('04-issue');
  await dlg().locator('[data-action="issue-code"]').click();
  assert.match(await dlg().innerText(),/stopImmediatePropagation/);await shot('05-code');
  await dlg().locator('[data-action="close-modal"]').first().click();
  await p.locator('[data-action="request-issue"][data-key="test:q-stop"]').click();
  const prompt=await dlg().locator('[name="request-text"]').inputValue();
  for(const pattern of [/Memora/,/test-fault.js/,/\[수정 요청\]/,/app.js/,/옮긴 횟수 표시와 되돌리기/])
    assert.match(prompt,pattern);
  await fs.writeFile(path.join(out,'generated-request.txt'),prompt,'utf8');await shot('06-request');
  await dlg().locator('[data-action="close-modal"]').first().click();
  await p.locator('[data-action="manual-issue"]').click();
  for(const [n,v] of Object.entries({feature:'물병 정렬',part:'그만하기 버튼',expected:'시작 화면으로 돌아갑니다.',
    actual:'그만하기를 눌러도 게임 화면에 남습니다.'}))await dlg().locator('[name="'+n+'"]').fill(v);
  await dlg().getByText('추가로 적을 내용',{exact:true}).click();
  await dlg().locator('[name="afterWork"]').fill('옮긴 횟수 표시를 추가한 뒤 발생했습니다.');
  await dlg().locator('[name="steps"]').fill('물병 정렬 시작하기\n그만하기 버튼 누르기');
  await dlg().locator('[name="unchanged"]').fill('옮긴 횟수 표시와 되돌리기');
  await shot('08-manual');
  await dlg().getByRole('button',{name:'관련 변경 코드 찾기'}).click();
  await p.locator('[data-action="request-issue"][data-key^="manual:"]').click();
  assert.match(await dlg().locator('[name="request-text"]').inputValue(),/확인한 현상/);
  await shot('09-manual-request');
  await dlg().locator('[data-action="close-modal"]').first().click();
  await nav('recheck');
  await p.getByText('기존 문제 해결',{exact:true}).first().waitFor({timeout:60000});
  await p.getByText('추가 기능 유지',{exact:true}).first().waitFor();
  await p.locator('[data-change="recheck-fixed"]').selectOption({label:'C-1 · 일부 기능이 누락된 수정본'});
  await p.getByText('유지 파일 변경 · app.js',{exact:true}).waitFor({state:'attached',timeout:60000});
  await p.getByText('개발자용 상세 분석',{exact:true}).click();
  await p.getByText('유지 파일 변경 · app.js',{exact:true}).waitFor();
  await p.locator('[data-change="recheck-fixed"]').selectOption({label:'C-2 · 정상적으로 수정한 시험본'});
  await p.getByText('지정한 파일 조건에 해당하는 경고가 없습니다.',{exact:true}).waitFor({timeout:60000});
  await shot('07-recheck');
  await fs.writeFile(path.join(out,'repair-workflow.json'),JSON.stringify({origin,at:new Date().toISOString(),status:'pass',
    checks:['새 기능 분류','수정 범위 저장','관련 코드 확인','요청서 생성','기존 문제 해결','추가 기능 유지','파일 범위 확인']},null,2));
  console.log('수정 조건과 A·B·C 재검사 통과',out);
} finally {await ctx.close();await browser.close();if(server)await server.close();}
