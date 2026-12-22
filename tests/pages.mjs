import {navigate,routeLink} from './helpers/navigate.mjs';
import {skipGuide} from './helpers/preview.mjs';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { performance } from 'node:perf_hooks';
const root=path.resolve('dist'), prefix='/patchscope/';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.map':'application/json'};
const server=http.createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://127.0.0.1'), name=decodeURIComponent(url.pathname);
    if(!name.startsWith(prefix)){res.writeHead(404).end();return;}
    const file=path.resolve(root,name.slice(prefix.length)||'index.html');
    if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
    const data=await fs.readFile(file);
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'}).end(data);
  } catch {res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const started=performance.now(), errors=[];let browser;
try {
  browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.PATCHSCOPE_BROWSER?{executablePath:process.env.PATCHSCOPE_BROWSER}:{})});
  const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
  const url='http://127.0.0.1:'+server.address().port+prefix;
  await page.goto(url);await page.getByRole('heading',{name:/프로그램을 수정한 뒤/}).waitFor();
  await page.locator('[data-action="guided-experience"]').click();
  await skipGuide(page);
  await page.getByRole('heading',{name:'변경 내용',exact:true}).waitFor({timeout:60000});
  await page.locator('[data-action="content-tab"][data-id="files"]').click();
  await page.getByText(/test-fault.js/).first().waitFor();
  assert.equal(errors.length,0);
  const result={at:new Date().toISOString(),path:prefix,project:'Memora',passed:true,errors,ms:Math.round(performance.now()-started)};
  await fs.mkdir('evidence/verification',{recursive:true});
  await fs.writeFile('evidence/verification/pages.json',JSON.stringify(result,null,2));
  console.log(result);
} finally {if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
