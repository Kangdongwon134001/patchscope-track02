import {navigate,routeLink} from './helpers/navigate.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

const phase=process.argv[2],url=process.env.PATCHSCOPE_URL,profile=process.env.PATCHSCOPE_PROFILE;
assert.ok(['seed','verify'].includes(phase)&&url&&profile,'단계, 공개 주소, 시험용 브라우저 경로가 필요합니다.');
const context=await chromium.launchPersistentContext(profile,{headless:true,
  ...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const page=context.pages()[0]??await context.newPage(),errors=[],checks=[];
page.on('pageerror',e=>errors.push(e.message));
const action=n=>page.locator('[data-action="'+n+'"]'),dialog=()=>page.locator('dialog[open]');
const nav=n=>routeLink(page,n);
const wait=()=>page.locator('.progress-text').waitFor({state:'hidden',timeout:60000});
const names=['배포 전 시험 알파','배포 전 시험 베타'];
try {
  await page.goto(url,{waitUntil:'networkidle'});
  if(phase==='seed') {
    for(const [i,name] of names.entries()) {
      if(i)await action('go-home').first().click();
      await action('new-project').first().click();await dialog().locator('[name="name"]').fill(name);
      for(const side of ['before','after']) {
        await dialog().locator('[name="method-'+side+'"]').selectOption('paste');
        await dialog().locator('[name="paste-path-'+side+'"]').fill('src/seed.js');
        await dialog().locator('[name="paste-text-'+side+'"]').fill('function calculateSeed'+(i?'Beta':'Alpha')+'(x) { return x '+(side==='before'?'+':'-')+' 1; }');
        await dialog().locator('[data-action="pair-paste-load"][data-side="'+side+'"]').click();
      }
      await dialog().getByRole('button',{name:'변경된 부분 확인하기'}).click();await wait();
      await nav('plan').click();await page.locator('[data-feature-row] select').first().selectOption(i?'none':'keep');
      await page.getByRole('button',{name:'수정 조건 저장'}).click();
      await page.getByText('수정 조건을 저장했습니다.').waitFor();
      checks.push(name+' 등록 및 유지 조건 저장');
    }
  } else {
    const meta=page.locator('meta[name="patchscope-version"]');
    const initial=await meta.count()?await meta.getAttribute('content'):null;
    await page.reload({waitUntil:'networkidle'});
    await page.locator('meta[name="patchscope-version"]').waitFor({state:'attached'});
    if(process.env.PATCHSCOPE_EXPECT_VERSION)assert.equal(await page.locator('meta[name="patchscope-version"]').getAttribute('content'),process.env.PATCHSCOPE_EXPECT_VERSION);
    checks.push('기존 브라우저 첫 접근 버전 '+(initial??'이전 버전')+'에서 새로고침 확인');
    await action('go-home').first().click();await action('projects').first().click();
    for(const [i,name] of names.entries()) {
      if(i)await action('projects').first().click();
      await dialog().locator('[data-action="select-project"]').filter({hasText:name}).click();await wait();
      await nav('plan').click();await page.locator('[data-feature-row]').first().waitFor();
      const text=(await page.locator('[data-feature-row]').allTextContents()).join(' ');
      assert.match(text,i?/calculateSeedBeta/:/calculateSeedAlpha/);
      assert.doesNotMatch(text,i?/calculateSeedAlpha/:/calculateSeedBeta/);
      assert.equal(await page.locator('[data-feature-row] select').first().inputValue(),i?'none':'keep');
      checks.push(name+' 기존 기능과 유지 조건 분리 확인');
    }
    await page.reload({waitUntil:'networkidle'});
    await page.getByRole('button',{name:'작업 계속하기'}).click();await nav('plan').click();
    assert.equal(await page.locator('[data-feature-row] select').first().inputValue(),'none');
    checks.push('새로고침 후 저장 상태 확인');
  }
  assert.deepEqual(errors,[]);
  if(process.env.PATCHSCOPE_AUDIT_OUT){
    const out=process.env.PATCHSCOPE_AUDIT_OUT;await mkdir(path.dirname(out),{recursive:true});
    await writeFile(out,JSON.stringify({phase,url,at:new Date().toISOString(),checks,errors},null,2));
  }
  console.log('통과 · '+checks.join(' · '));
} finally {await context.close();}
