import {openPreview} from './helpers/preview.mjs';
import {zipSync,strToU8} from 'fflate';
import {navigate} from './helpers/navigate.mjs';
import {preview} from 'vite';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4192},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port;
const out=path.resolve(process.env.PATCHSCOPE_EVIDENCE??'evidence/quality');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const ctx=await browser.newContext({viewport:{width:1440,height:900},permissions:['clipboard-read','clipboard-write'],acceptDownloads:true});
const p=await ctx.newPage(),checks=[],errors=[];
p.on('pageerror',e=>errors.push(e.message));
const act=n=>p.locator('[data-action="'+n+'"]').first(),dlg=()=>p.locator('dialog[open]');
const nav=n=>navigate(p,n),idle=()=>p.locator('.progress-text').waitFor({state:'hidden',timeout:60000});
const sizes=[[1920,1080],[1440,900],[1366,768],[1280,720],[768,1024],[390,844]];
async function shot(screen){
  for(const [width,height] of sizes){
    await p.setViewportSize({width,height});await p.evaluate(()=>{window.scrollTo(0,0);const d=document.querySelector('dialog[open]');if(d)d.scrollTop=0;});
    const overflow=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
    assert.equal(overflow,false,screen+' '+width+' 가로 넘침');
    await p.screenshot({path:path.join(out,screen+'-'+width+'.png'),animations:'disabled'});
  }
  await p.setViewportSize({width:1440,height:900});checks.push({screen,sizes:sizes.length});
}
try {
  await p.goto(url,{waitUntil:'networkidle'});await shot('01-home');
  await act('new-project').click();await shot('02-register');await dlg().locator('[data-action="close-modal"]').first().click();
  await openPreview(p);
  await dlg().locator('[data-preview-version="1"]').selectOption('partial');
  const left=p.frameLocator('[data-preview-frame="0"]'),right=p.frameLocator('[data-preview-frame="1"]');
  await left.locator('[data-action="start"]').click();await left.locator('[data-action="stop"]').click();await left.locator('[data-action="start"]').waitFor();
  await right.locator('[data-action="start"]').click();await right.locator('[data-action="stop"]').click();
  await shot('03-preview');
  await dlg().locator('[data-action="load-experience"]').click();await idle();
  await p.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await p.setViewportSize({width:768,height:1024});
  const menu=p.locator('.mobile-menu');await menu.click();
  assert.equal(await menu.getAttribute('aria-expanded'),'true');
  await p.keyboard.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false');
  await p.setViewportSize({width:1440,height:900});checks.push({tabletMenu:'pass'});
  const selected=await p.locator('[data-change="after"] option:checked').innerText();
  assert.match(selected,/C-1/);checks.push({selected});
  await shot('04-results');await nav('code');await shot('05-code');
  await nav('issues');await shot('06-issues');
  await act('manual-issue').click();await shot('07-manual-issue');await dlg().locator('[data-action="close-modal"]').first().click();
  await nav('recheck');
  await p.getByText(/기존 문제는 해결됐지만/).waitFor({timeout:60000});
  assert.match(await p.locator('[data-change="recheck-fixed"] option:checked').innerText(),/C-1/);
  const row=()=>p.locator('#recheck-results tr').filter({hasText:'한 수 되돌리기'});
  assert.match(await row().innerText(),/오류/);
  await act('recheck-show-missing').click();await shot('08-recheck-c1');
  const fixed=p.locator('[data-change="recheck-fixed"]');
  await fixed.selectOption({label:'C-2 · 정상적으로 수정한 시험본'});
  await p.getByText('검사한 기능이 모두 정상적으로 작동했습니다.',{exact:true}).waitFor({timeout:60000});
  assert.match(await row().innerText(),/정상/);await shot('09-recheck-c2');
  await p.reload({waitUntil:'networkidle'});await idle();
  await p.getByText('검사한 기능이 모두 정상적으로 작동했습니다.',{exact:true}).waitFor({timeout:60000});
  assert.match(await fixed.locator('option:checked').innerText(),/C-2/);checks.push({reload:'pass'});
  await act('go-home').click();await openPreview(p);
  await dlg().locator('[data-action="load-example-default"]').click();await idle();
  await nav('plan');await shot('10-plan');await nav('issues');
  await p.locator('[data-action="request-issue"][data-key="test:q-stop"]').first().click();
  if(await dlg().getByText('유지할 기능을 확인하시겠어요?').isVisible())await dlg().locator('[data-action="confirm-no-keep"]').click();
  if(!await dlg().locator('[data-change="request-code"]').isVisible()){
    const details=dlg().locator('[data-change="request-code"]').locator('xpath=ancestor::details[1]');
    if(await details.count()&&!await details.evaluate(e=>e.open))await details.locator('summary').click();
  }
  await dlg().locator('[data-change="request-code"]').check();
  await dlg().locator('[data-action="regenerate-request"]').click();
  const prompt=await dlg().locator('[name="request-text"]').inputValue();
  assert.match(prompt,/관련|확인된 변경 사항/);assert.match(prompt,/유지할 기존 기능/);assert.match(prompt,/새롭게 추가한 기능/);
  await shot('11-request');await dlg().locator('[data-action="copy-request"]').click();
  assert.equal((await p.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n'),prompt);
  const save=dlg().locator('[data-action="save-request-txt"]');
  if(!await save.isVisible()){const details=save.locator('xpath=ancestor::details[1]');await details.locator('summary').click();}
  const [download]=await Promise.all([p.waitForEvent('download'),save.click()]);
  assert.match(download.suggestedFilename(),/\.txt$/);checks.push({copyAndDownload:'pass'});
  await dlg().locator('[data-action="close-modal"]').first().click();
  await nav('ai');await shot('12-ai');await nav('report');await shot('13-report');
  await act('theme').click();await shot('14-dark-report');await act('theme').click();
  // A new, independently supplied project verifies names and the no-keep prompt.
  await act('go-home').click();await act('new-project').click();await dlg().locator('[name="name"]').fill('상품 합계 시험');
  const files={
    before:'export function calculateTotal(price, quantity) {\n  return price * quantity;\n}',
    after:'export function calculateTotal(price, quantity) {\n  return price + quantity;\n}\nexport function applyCoupon(total) { return total * 0.9; }'
  };
  for(const side of ['before','after']){
    const bytes=Buffer.from(zipSync({'cart.js':strToU8(files[side])}));
    await dlg().locator('[data-pair-file="'+side+'"]').setInputFiles({name:side+'.zip',mimeType:'application/zip',buffer:bytes});
  }
  await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).click();await idle();await nav('plan');
  if(await p.locator('[data-action="advanced-plan"]').isVisible())await p.locator('[data-action="advanced-plan"]').click();
  await p.getByRole('button',{name:'기능 직접 추가'}).waitFor({timeout:15000});
  await act('add-feature').click();await dlg().locator('[name="name"]').fill('장바구니 합계 계산');
  await dlg().getByRole('button',{name:'저장',exact:true}).click();
  await act('manual-issue').click();await dlg().locator('[name="feature-choice"]').selectOption({label:'장바구니 합계 계산'});
  for(const [n,v] of Object.entries({part:'합계 표시',expected:'2개에 100원씩이면 200원',actual:'102원이 표시됨',steps:'수량 2 입력\n합계 확인'}))
    await dlg().locator('[name="'+n+'"]').fill(v);
  await dlg().getByRole('button',{name:'관련 변경 코드 찾기'}).click();
  await act('request-issue').click();await dlg().getByText('유지할 기능을 확인하시겠어요?').waitFor();
  await dlg().locator('[data-action="confirm-no-keep"]').click();
  const custom=await dlg().locator('[name="request-text"]').inputValue();
  assert.match(custom,/장바구니 합계 계산/);assert.match(custom,/별도로 지정하지 않았습니다/);
  await dlg().locator('[data-action="close-modal"]').first().click();
  await p.reload({waitUntil:'networkidle'});await idle();await nav('plan');
  assert.ok((await p.locator('[data-feature-row]').allTextContents()).some(t=>t.includes('장바구니 합계 계산')));
  checks.push({customProject:'pass',renamedFeature:'pass',noKeepPrompt:'pass'});assert.deepEqual(errors,[]);
  console.log('통과 · 버전 선택, C-1/C-2, 새로고침, 복사·저장, 화면 크기별 렌더링');
} finally {
  await writeFile(path.join(out,'quality.json'),JSON.stringify({url,at:new Date().toISOString(),checks,errors},null,2));
  await browser.close();if(server)await new Promise(r=>server.httpServer.close(r));
}
