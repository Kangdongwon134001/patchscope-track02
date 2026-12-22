import {navigate,routeLink} from './helpers/navigate.mjs';
import {chromium} from 'playwright';
import {preview} from 'vite';
import {zipSync,strToU8} from 'fflate';
import {fixtureFiles,fixtures} from './universal-fixtures.ts';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const server=process.env.PATCHSCOPE_URL?undefined:await preview({preview:{host:'127.0.0.1',port:4179},logLevel:'error'});
const url=process.env.PATCHSCOPE_URL??'http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({headless:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const ctx=await browser.newContext({viewport:{width:1440,height:1000}}),p=await ctx.newPage(),errors=[],results=[];
const evidence=process.env.PATCHSCOPE_EVIDENCE;
if(evidence)await mkdir(evidence,{recursive:true});
const dlg=()=>p.locator('dialog[open]'),act=(name)=>p.locator('[data-action="'+name+'"]');
const zip=(f,v,root)=>Buffer.from(zipSync(Object.fromEntries(Object.entries(fixtureFiles(f,v)).map(([n,t])=>[root+'/'+n,strToU8(t)]))));
const upload=async(f,v,side)=>dlg().locator('[data-pair-file="'+side+'"]').setInputFiles({name:v+'.zip',mimeType:'application/zip',buffer:zip(f,v,side+'-different-root')});
const wait=async()=>p.locator('.progress-text').waitFor({state:'hidden',timeout:60000});
const nav=page=>navigate(p,page);
const check=async(name,fn)=>{await fn();results.push({name,pass:true});console.log('통과 · '+name);};
const showProfile=async()=>{
  await p.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  const summary=p.getByText('프로젝트 구조 상세 보기',{exact:true});
  if(!await summary.locator('xpath=..').evaluate(e=>e.open))await summary.click();
  await p.getByRole('heading',{name:'프로젝트 구조 분석'}).waitFor();
};
p.on('pageerror',e=>errors.push(e.message));
try {
  await p.goto(url,{waitUntil:'networkidle'});
  for(const f of fixtures) {
    if(f!==fixtures[0])await act('go-home').first().click();
    await check(f.id+' 등록과 실제 소스 분석',async()=>{
      await act('new-project').first().click();await dlg().locator('[name="name"]').fill('독립 검증 '+f.id);
      await upload(f,'A','before');await upload(f,'B','after');
      await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).click();await wait();
      await showProfile();
      if(evidence)await p.locator('.toast').waitFor({state:'hidden',timeout:10000});
      assert.match(await p.locator('.project-profile').innerText(),new RegExp(f.language.replace('+','\\+')));
      if(evidence)await p.locator('.project-profile').screenshot({path:path.join(evidence,f.id+'-profile.png')});
      await nav('plan');await p.locator('[data-feature-row]').first().waitFor();
      if(evidence)await p.locator('section.easy-panel').filter({has:p.locator('[data-feature-row]')}).first()
        .screenshot({path:path.join(evidence,f.id+'-features.png')});
      assert.ok(await p.locator('[data-feature-row]').count()>=2);
      const text=await p.locator('[data-form="repair-plan"]').innerText();
      assert.doesNotMatch(text,/Memora|물병 정렬|그만하기/);
    });
    await check(f.id+' 선택·문제 입력·수정 요청서',async()=>{
      const row=p.locator('[data-feature-row]').first();await row.locator('select').selectOption('both');
      await row.locator('[data-action="feature-code"]').click();assert.match(await dlg().innerText(),/수정 전/);
      await dlg().locator('[data-action="close-modal"]').first().click();
      await act('manual-issue').first().click();
      await dlg().locator('[name="feature-choice"]').selectOption({index:1});
      await dlg().locator('[name="part"]').fill('결과 표시');
      await dlg().locator('[name="expected"]').fill('입력한 값에 1을 더합니다.');
      await dlg().locator('[name="actual"]').fill('입력한 값에서 1을 뺍니다.');
      await dlg().locator('[name="steps"]').fill('4 입력\n결과 확인');
      await dlg().locator('[name="errorMessage"]').fill('계산값 불일치');
      await dlg().getByRole('button',{name:'관련 변경 코드 찾기'}).click();
      await act('request-issue').first().click();
      const prompt=await dlg().locator('[name="request-text"]').inputValue();
      if(evidence)await dlg().screenshot({path:path.join(evidence,f.id+'-request.png')});
      assert.match(prompt,new RegExp('독립 검증 '+f.id));
      assert.match(prompt,/계산값 불일치/);assert.doesNotMatch(prompt,/Memora|물병 정렬|그만하기/);
      await dlg().locator('[data-action="close-modal"]').first().click();
    });
    await check(f.id+' C 등록과 수동 검사 기록',async()=>{
      await nav('recheck');await act('add-version').first().click();
      await dlg().locator('[name="label"]').fill('수정 완료 C');
      await dlg().locator('[name="method"]').selectOption('zip');
      await dlg().locator('[data-input="source"]').setInputFiles({name:'C.zip',mimeType:'application/zip',buffer:zip(f,'C','another-root')});
      await dlg().getByRole('button',{name:'버전 저장'}).click();await wait();
      await nav('plan');await p.locator('[data-feature-row]').first().locator('[data-action="feature-check"]').click();
      await dlg().locator('[name="version"]').selectOption({label:'수정 완료 C'});
      await dlg().locator('[name="result"]').selectOption('pass');
      await dlg().locator('[name="note"]').fill('4 입력 후 기대한 결과 5 확인');
      await dlg().getByRole('button',{name:'검사 기록 저장'}).click();
      await nav('recheck');await p.locator('#recheck-results').getByText('정상',{exact:true}).first().waitFor();
    });
  }
  await check('프로젝트 전환과 새로고침 후 기능·문제 분리',async()=>{
    const selectProject=async name=>{
      await act('projects').first().click();
      await dlg().locator('[data-action="select-project"]').filter({hasText:name}).click();
      await navigate(p,'overview');await showProfile();
      await nav('plan');await p.locator('[data-feature-row]').first().waitFor();
    };
    await selectProject('독립 검증 '+fixtures[0].id);
    const first=await p.locator('[data-feature-row]').allTextContents();
    assert.ok(first.join(' ').includes(fixtures[0].labels[0]));
    await p.reload({waitUntil:'networkidle'});
    await selectProject('독립 검증 '+fixtures[3].id);
    const other=await p.locator('[data-feature-row]').allTextContents();
    assert.ok(other.join(' ').includes(fixtures[3].names[0]));
    assert.doesNotMatch(other.join(' '),/결제 금액 계산|쿠폰 적용/);
    await selectProject('독립 검증 '+fixtures[0].id);
    assert.ok((await p.locator('[data-feature-row]').allTextContents()).join(' ').includes(fixtures[0].labels[0]));
  });
  await check('소스 직접 붙여넣기 등록',async()=>{
    await act('go-home').first().click();await act('new-project').first().click();
    await dlg().locator('[name="name"]').fill('붙여넣기 계산 시험');
    for(const side of ['before','after']){
      await dlg().locator('[name="method-'+side+'"]').selectOption('paste');
      await dlg().locator('[name="paste-path-'+side+'"]').fill('src/math.js');
      await dlg().locator('[name="paste-text-'+side+'"]').fill('function calculateValue(x) { return x '+(side==='before'?'+':'-')+' 1; }');
      await dlg().locator('[data-action="pair-paste-load"][data-side="'+side+'"]').click();
    }
    await dlg().getByRole('button',{name:'변경된 부분 확인하기'}).click();await wait();
    await showProfile();
    await nav('plan');assert.match(await p.locator('[data-feature-row]').first().innerText(),/calculate|계산/);
  });
  assert.deepEqual(errors,[]);
  const out=process.env.PATCHSCOPE_EVIDENCE;
  if(out){await mkdir(out,{recursive:true});await writeFile(path.join(out,'browser-results.json'),JSON.stringify({url,at:new Date().toISOString(),results,errors},null,2));
    await p.screenshot({path:path.join(out,'recheck.png'),fullPage:true});}
} finally {await browser.close();if(server)await new Promise(r=>server.httpServer.close(r));}
