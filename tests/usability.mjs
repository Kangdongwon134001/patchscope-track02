import {createServer} from 'vite';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
const checks=[];
try {
  for(const [id,key,expected,actual] of [
    ['onbit','q-stop','그만하기를 누르면','표시 여부를 확인하지 못했습니다'],
    ['tasks','t-clear','완료한 항목을 지우면','남은 일 1개'],
    ['calculator','c-zero','0으로 나누면','결과 Infinity']
  ]) {
    const page=await browser.newPage({viewport:{width:1440,height:960}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:'+server.httpServer.address().port);
    await page.locator('[data-action="preview-example"][data-id="'+id+'"]').last().click();
    await page.locator('dialog[open] [data-action="load-experience"]').click();
    await page.getByRole('heading',{name:'전체 검사 결과'}).waitFor({timeout:45000});
    await page.locator('nav [data-page="issues"]').click();
    const card=page.locator('.issue-card').filter({has:page.locator('[data-key="test:'+key+'"]')}).first();
    const content=await card.innerText();
    assert.ok(content.includes(expected),content);
    assert.ok(content.includes(actual),content);
    assert.ok(content.includes('수정 전')&&content.includes('수정 후')&&content.includes('확인할 부분'),content);
    if(id==='onbit') {
      assert.ok(!content.includes('버튼이 작동하지 않습니다'));
      await page.screenshot({path:'evidence/experience/06-issues.png'});
    }
    await card.getByRole('button',{name:'문제 발생 과정 보기'}).click();
    assert.ok((await page.locator('dialog[open]').innerText()).includes('문제를 발견한 이유'));
    await page.locator('dialog[open] [data-action="request-issue"]').click();
    const dialog=page.locator('dialog[open]');
    assert.ok((await dialog.locator('[name="request-text"]').inputValue()).includes(expected));
    assert.ok((await dialog.innerText()).includes('자동으로 전송되지 않습니다'));
    assert.deepEqual(errors,[]);
    checks.push({example:id,status:'pass'});
    await page.close();
  }
  await fs.mkdir('evidence/experience',{recursive:true});
  await fs.writeFile('evidence/experience/usability.json',JSON.stringify({at:new Date().toISOString(),checks},null,2));
  console.log(JSON.stringify(checks));
} finally {await browser.close();await server.close();}
