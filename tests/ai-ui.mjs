import {navigate,routeLink} from './helpers/navigate.mjs';
import {preview} from 'vite';
import {chromium} from 'playwright';
import {zipSync,strToU8} from 'fflate';
import {createAiBridge} from '../runner/ai-bridge.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4180},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port;
let mode='normal',sent=[],aborted=false;
const send=async(_url,o)=>{
  if(mode==='invalid')return {status:401,data:{}};
  if(mode==='limit')return {status:429,data:{}};
  if(mode==='network')throw Error('mock network');
  if(o.method==='GET')return {status:200,data:{data:[{id:'gpt-test'},{id:'gpt-other'}]}};
  const prompt=JSON.parse(o.body).input;sent.push(prompt);
  const sources=JSON.parse(prompt.split('\n\n선택한 코드\n').at(-1));
  if(mode==='wait')return await new Promise((_,reject)=>o.signal.addEventListener('abort',()=>{aborted=true;reject(Error('stopped'));},{once:true}));
  const isMemora=sources.some(s=>s.path==='test-fault.js');
  const answer=isMemora?{answer:'그만하기 클릭을 가로채는 시험 코드부터 확인하세요.',
    facts:['test-fault.js에서 클릭 전파를 중단합니다.'],hypotheses:['그만하기 처리에 영향을 줄 수 있습니다.'],
    checks:['그만하기와 되돌리기를 각각 실행하세요.'],
    references:[{path:'test-fault.js',version:sources.find(s=>s.path==='test-fault.js').version,line:3,reason:'클릭 전파 중단'}],
    edits:[],request:'그만하기의 클릭 처리를 확인하고 옮긴 횟수와 되돌리기를 유지해 주세요.'}:
    {answer:'계산 함수의 연산자 변경을 확인하세요.',facts:['연산자 변경'],hypotheses:['결과가 달라질 수 있음'],
    checks:['입력값 4 확인'],references:[{path:'src/calc.js',version:sources[0].version,line:2,reason:'연산자'}],
    edits:[{path:'src/calc.js',content:'function calculate(x) {\n  return x + 1;\n}\n',reason:'덧셈 복구'}],
    request:'기존 기능을 유지하며 덧셈을 복구해 주세요.'};
  return {status:200,data:{output:[{content:[{type:'output_text',text:JSON.stringify(answer)}]}],usage:{input_tokens:100,output_tokens:80}}};
};
const bridge=await createAiBridge({origin:new URL(url).origin,port:0,send});
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const ctx=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
if(url.startsWith('https://'))await ctx.grantPermissions(['local-network-access'],{origin:new URL(url).origin});
const p=await ctx.newPage(),errors=[],checks=[],evidence=process.env.PATCHSCOPE_EVIDENCE;
if(evidence)await mkdir(evidence,{recursive:true});
p.on('pageerror',e=>errors.push(e.message));
const dlg=()=>p.locator('dialog[open]'),act=n=>p.locator('[data-action="'+n+'"]'),
  ai=n=>p.locator('[data-ai-action="'+n+'"]'),nav=n=>routeLink(p,n);
const check=async(name,fn)=>{await fn();checks.push({name,pass:true});console.log('통과 · '+name);};
const upload=async(name)=>{
  await act('new-project').first().click();await dlg().locator('[name="name"]').fill(name);
  for(const side of ['before','after']){
    const text='function calculate(x) {\n  return x '+(side==='before'?'+':'-')+' 1;\n}\n';
    const bytes=zipSync({'root/src/calc.js':strToU8(text),'root/.env':strToU8('API_KEY=private-value')});
    await dlg().locator('[data-pair-file="'+side+'"]').setInputFiles({name:side+'.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
  }
  await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).click();
  await p.locator('.progress-text').waitFor({state:'hidden',timeout:60000});
  await p.getByRole('heading',{name:'프로젝트 구조 분석'}).waitFor({timeout:60000});
};
async function connect() {
  const f=p.locator('[data-ai-form="connect"]');
  await f.locator('[name="port"]').fill(String(bridge.port));
  await f.locator('[name="token"]').fill(bridge.token);
  await f.locator('[name="key"]').fill('test-private-key');
  await f.getByRole('button',{name:'연결 테스트 및 연결'}).click();
}
try {
  await p.goto(url,{waitUntil:'networkidle'});
  await check('API 키 없는 독립 프로젝트 등록 및 기본 분석',async()=>{
    await upload('AI 시험 첫 프로젝트');await nav('plan').click();await p.locator('[data-feature-row]').first().waitFor();
    await nav('ai').click();await p.getByRole('heading',{name:'AI 연결 설정'}).waitFor();
    assert.equal(await ai('send').count(),0);assert.equal(sent.length,0);
  });
  await check('잘못된 키·한도 초과·네트워크 실패 표시',async()=>{
    for(const m of ['invalid','limit','network']){
      mode=m;await connect();
      await p.locator('.toast').filter({hasText:m==='invalid'?'API 키':m==='limit'?'한도':'네트워크'}).waitFor();
    }
  });
  await check('모의 연결·모델 변경·전송 범위 미리보기와 동의',async()=>{
    mode='normal';await connect();await p.getByText(/모델 목록 연결 확인/).waitFor();
    await p.locator('[data-ai-field="model"]').selectOption('gpt-other');
    await p.locator('[data-ai-field="scope"]').selectOption('selected');
    await p.locator('[data-ai-field="files"]').selectOption('src/calc.js');
    await p.locator('[data-ai-field="question"]').fill('계산 결과가 달라진 이유와 수정 방법을 알려 주세요.');
    await ai('preview').click();
    const preview=p.locator('textarea[readonly]');await preview.waitFor();
    const text=await preview.inputValue();assert.match(text,/src\/calc.js/);assert.doesNotMatch(text,/private-value|test-private-key/);
    assert.equal(await ai('send').isDisabled(),true);assert.equal(sent.length,0);
    if(evidence)await p.locator('section.ai-panel').filter({has:p.getByRole('heading',{name:'전송 내용 확인'})}).screenshot({path:path.join(evidence,'ai-preview.png')});
    await p.locator('[data-ai-field="consent"]').check();await ai('send').click();
    await p.getByText('계산 함수의 연산자 변경을 확인하세요.').waitFor();
    assert.equal(sent.length,1);assert.doesNotMatch(sent[0],/private-value|test-private-key/);
  });
  await check('근거 이동·수정 비교·파일 및 요청서 다운로드',async()=>{
    await p.locator('.ai-edit summary').click();assert.match(await p.locator('.ai-edit pre').innerText(),/return x/);
    const d=p.waitForEvent('download');await ai('download-edit').click();assert.equal((await d).suggestedFilename(),'calc.js');
    const q=p.waitForEvent('download');await ai('download-request').click();assert.match((await q).suggestedFilename(),/요청서/);
    if(evidence)await p.locator('.ai-message').last().screenshot({path:path.join(evidence,'ai-result.png')});
    await ai('source').click();await p.getByRole('heading',{name:'변경된 내용'}).waitFor();
    await nav('ai').click();
  });
  await check('답변 생성 중지와 연결 해제',async()=>{
    mode='wait';await p.locator('[data-ai-field="question"]').fill('추가 질문');await ai('preview').click();
    await p.locator('[data-ai-field="consent"]').check();await ai('send').click();await ai('stop').waitFor();
    for(let i=0;i<100&&sent.length<2;i++)await p.waitForTimeout(20);
    await ai('stop').click();for(let i=0;i<100&&!aborted;i++)await p.waitForTimeout(20);
    assert.equal(aborted,true);await ai('disconnect').click();await p.getByRole('button',{name:'연결 테스트 및 연결'}).waitFor();
    mode='normal';
  });
  await check('프로젝트별 대화 분리·저장소에 키 없음',async()=>{
    await p.locator('.ai-panel details').filter({hasText:'저장한 분석 작업'}).locator('summary').click();
    await p.locator('[data-ai-field="taskName"]').fill('변경 점검');
    await p.locator('[data-ai-field="taskPrompt"]').fill('변경된 기능을 설명해 주세요.');
    await ai('save-task').click();
    await act('toggle-mode').first().click();await act('go-home').first().click();
    await upload('AI 시험 둘째 프로젝트');await nav('ai').click();
    assert.doesNotMatch(await p.locator('.ai-message').allTextContents().then(a=>a.join(' ')),/계산 함수의 연산자/);
    await p.locator('.ai-panel details').filter({hasText:'저장한 분석 작업'}).locator('summary').click();
    await p.locator('[data-ai-field="task"]').selectOption('0');
    assert.equal(await p.locator('[data-ai-field="question"]').inputValue(),'변경된 기능을 설명해 주세요.');
    await p.locator('[data-ai-field="provider"]').selectOption('anthropic');
    assert.equal(await p.locator('[data-ai-field="provider"]').inputValue(),'anthropic');
    await p.locator('[data-ai-field="provider"]').selectOption('openai');
    const storage=await p.evaluate(async()=>{
      const out=[JSON.stringify({...localStorage})];
      for(const d of await indexedDB.databases()){if(!d.name)continue;const db=await new Promise((r,j)=>{const q=indexedDB.open(d.name);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});
        for(const name of db.objectStoreNames){const tx=db.transaction(name),q=tx.objectStore(name).getAll();out.push(JSON.stringify(await new Promise((r,j)=>{q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);})));}
        db.close();}
      return out.join('\n');
    });assert.doesNotMatch(storage,/test-private-key|private-value/);
  });
  await check('Memora 예시 질문과 모의 AI 근거 표시',async()=>{
    await act('go-home').first().click();
    await p.locator('[data-action="preview-example"][data-id="onbit"]').last().click();
    await dlg().locator('[data-action="load-experience"]').click();
    await p.getByRole('heading',{name:'전체 검사 결과'}).waitFor({timeout:60000});
    if(evidence){
      await nav('plan').click();await p.locator('[data-feature-row]').first().waitFor();
      await p.locator('section.easy-panel').filter({has:p.locator('[data-feature-row]')}).first()
        .screenshot({path:path.join(evidence,'memora-features.png')});
    }
    await nav('ai').click();await connect();await p.getByText(/모델 목록 연결 확인/).waitFor();
    await p.locator('[data-ai-field="scope"]').selectOption('selected');
    await p.locator('[data-ai-field="files"]').selectOption(['test-fault.js','app.js']);
    await p.locator('[data-ai-field="question"]').fill('되돌리기를 추가한 뒤 그만하기 버튼이 작동하지 않습니다. 새 기능을 유지하려면 어디를 확인해야 하나요?');
    await ai('preview').click();await p.locator('[data-ai-field="consent"]').check();await ai('send').click();
    await p.getByText('그만하기 클릭을 가로채는 시험 코드부터 확인하세요.').waitFor();
    assert.match(await ai('source').innerText(),/test-fault.js:3/);
    if(evidence)await p.locator('.ai-message').last().screenshot({path:path.join(evidence,'memora-ai-result.png')});
    await ai('disconnect').click();
  });
  assert.deepEqual(errors,[]);
  if(evidence)await writeFile(path.join(evidence,'ai-browser-results.json'),JSON.stringify({url,at:new Date().toISOString(),provider:'mock only',checks,errors},null,2));
} catch(e) {
  console.error('화면 진단', (await p.locator('body').innerText()).slice(-4000));
  if(evidence)await p.screenshot({path:path.join(evidence,'failure.png'),fullPage:true});
  throw e;
} finally {await browser.close();await bridge.close();if(server)await new Promise(r=>server.httpServer.close(r));}
