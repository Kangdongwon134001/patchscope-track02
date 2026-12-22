import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';
import { scenarioSchema, scenarioSignature, runResultSchema } from '../src/core/contracts.ts';
import { z } from 'zod';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const scenarioList = z.array(scenarioSchema).min(1).max(200);
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg',
  '.jpeg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
const within = (root, p) => p === root || p.startsWith(root + path.sep);
export async function staticServer(root) {
  root = await fs.realpath(root);
  if (!(await fs.stat(root)).isDirectory()) throw Error('프로젝트 경로가 폴더가 아닙니다.');
  const server = http.createServer(async (req, res) => {
    try {
      if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405).end(); return;}
      const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      if(pathname.split('/').some(s=>/^(\.env(?:\.|$)|\.git$|\.ssh$|.*\.(?:pem|key|p12|pfx)$)/i.test(s))) {res.writeHead(403).end();return;}
      let p = path.resolve(root, '.' + pathname);
      if (!within(root,p)) {res.writeHead(403).end(); return;}
      if ((await fs.stat(p)).isDirectory()) p = path.join(p,'index.html');
      p = await fs.realpath(p);
      if (!within(root,p)) {res.writeHead(403).end(); return;}
      if((await fs.stat(p)).size>30*1024*1024){res.writeHead(413).end();return;}
      const body = await fs.readFile(p);
      res.writeHead(200, {'Content-Type':mime[path.extname(p).toLowerCase()] || 'application/octet-stream',
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; frame-src 'none'; object-src 'none'"});
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {res.writeHead(404).end('Not found');}
  });
  await new Promise((resolve,reject) => {server.once('error',reject); server.listen(0,'127.0.0.1',resolve);});
  return {origin:'http://127.0.0.1:' + server.address().port, close:() => new Promise(r => server.close(r))};
}
function incident(type, message, file = '', line = 0) {
  return {type, message:String(message).slice(0,1000), file:String(file).replace(/^https?:\/\/[^/]+\//,'').split(/[?#]/)[0].slice(0,500), line:Math.max(0,Number(line)||0)};
}
function sameOriginUrl(origin, target) {
  const url = new URL(target || '/', origin + '/');
  if (url.origin !== origin) throw Error('외부 주소는 실행할 수 없습니다.');
  return url.href;
}
async function stepRun(page, step, origin, snapshots) {
  const loc = () => page.locator(step.target);
  const timeout = step.timeoutMs;
  switch (step.action) {
    case 'goto': {const res = await page.goto(sameOriginUrl(origin,step.target),{waitUntil:'load',timeout}); if (!res || !res.ok()) throw Error('페이지 응답 실패'); break;}
    case 'click': await loc().click({timeout}); break;
    case 'fill': await loc().fill(step.value,{timeout}); break;
    case 'select': await loc().selectOption(step.value,{timeout}); break;
    case 'visible': {
      await loc().waitFor({state:'visible',timeout});
      const box=await loc().boundingBox();
      if (box && (box.x < -1 || box.x + box.width > page.viewportSize().width+1)) throw Error('가로 화면 밖으로 잘린 요소');
      break;
    }
    case 'text': {
      await loc().waitFor({state:'visible',timeout});
      const end = Date.now()+timeout; let actual='';
      do {actual = await loc().innerText({timeout:Math.max(100,Math.min(timeout,end-Date.now()))}); if (actual.includes(step.value)) return; await page.waitForTimeout(50);} while (Date.now()<end);
      throw Error('기대 문구 불일치 · 실제: ' + actual.slice(0,180));
    }
    case 'enabled': {
      await loc().waitFor({state:'visible',timeout});
      if(!await loc().isEnabled()) throw Error('버튼이 비활성 상태입니다.');
      break;
    }
    case 'snapshot': case 'changed': case 'same': {
      await loc().first().waitFor({state:'visible',timeout});
      const read=()=>loc().evaluateAll(els=>JSON.stringify(els.map(el=>el.outerHTML)));
      if(step.action==='snapshot') {snapshots.set(step.value,await read());break;}
      if(!snapshots.has(step.value)) throw Error('저장된 비교 상태가 없습니다.');
      const end=Date.now()+timeout;let matches=false;
      do {matches=(await read())===snapshots.get(step.value);
        if(matches===(step.action==='same'))return;
        await page.waitForTimeout(50);
      } while(Date.now()<end);
      throw Error(step.action==='same'?'처음 상태로 복원되지 않았습니다.':'상태 변경을 확인하지 못했습니다.');
    }
    case 'url': await page.waitForURL(url => url.pathname + url.search + url.hash === step.target,{timeout}); break;
    case 'wait': await page.waitForTimeout(Math.min(Number(step.value) || 100, timeout, 3000)); break;
  }
}
async function layoutChecks(page) {
  return page.evaluate(() => {
    const els = [...document.querySelectorAll('button,a,input,select,textarea')].slice(0,150);
    const boxes = els.map(el => ({el, r:el.getBoundingClientRect()})).filter(x => x.r.width > 0 && x.r.height > 0 && getComputedStyle(x.el).visibility !== 'hidden');
    const findings = [];
    const label = el => el.id ? '#' + el.id : el.getAttribute('data-action') ? '[data-action="' + el.getAttribute('data-action') + '"]' : el.tagName.toLowerCase();
    for (const {el,r} of boxes) {
      if (r.right > innerWidth + 1 || r.left < -1) findings.push('가로 화면 밖 · ' + label(el));
      if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) findings.push('텍스트 잘림 가능 · ' + label(el));
    }
    for (let i=0;i<boxes.length;i++) for (let j=i+1;j<boxes.length;j++) {
      const a=boxes[i], b=boxes[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w=Math.min(a.r.right,b.r.right)-Math.max(a.r.left,b.r.left), h=Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top);
      if (w>3 && h>3 && w*h>Math.min(a.r.width*a.r.height,b.r.width*b.r.height)*0.5) findings.push('요소 겹침 가능 · ' + label(a.el) + ' / ' + label(b.el));
    }
    return [...new Set(findings)].slice(0,40);
  });
}
async function captureElements(page) {
  return page.evaluate(()=>{
    const counts=new Map(),result=[];
    for(const el of document.querySelectorAll('button,a,input,select,textarea,[role="button"]')) {
      const r=el.getBoundingClientRect(),style=getComputedStyle(el);
      if(!r.width||!r.height||style.visibility==='hidden'||style.display==='none'||
        Math.abs(r.x)>100000||Math.abs(r.y)>100000||r.width>100000||r.height>100000)continue;
      const tag=el.tagName.toLowerCase(),id=el.id,action=el.getAttribute('data-action'),name=el.getAttribute('name');
      const base=tag+(id?'#'+id:action?'[data-action='+action+']':name?'[name='+name+']':'');
      const n=(counts.get(base)||0)+1;counts.set(base,n);
      const round=n=>Math.round(n*10)/10;
      result.push({key:(base+(n>1?'~'+n:'')).slice(0,250),x:round(r.x),y:round(r.y),width:round(r.width),height:round(r.height)});
      if(result.length>=150)break;
    }
    return result;
  });
}
export async function runProject({root, scenarios, versionId, browserPath, screenshotDir, repetitions=1}) {
  scenarioList.parse(scenarios);
  if (!/^[\w.:-]{1,120}$/.test(versionId)) throw Error('버전 ID 형식이 올바르지 않습니다.');
  if (!Number.isInteger(repetitions) || repetitions<1 || repetitions>10) throw Error('반복은 1~10회입니다.');
  const start = performance.now(), server = await staticServer(root);
  let browser;
  try {
    browser = await chromium.launch({headless:true, chromiumSandbox:true, ...(browserPath ? {executablePath:browserPath} : {})});
    if (screenshotDir) await fs.mkdir(screenshotDir,{recursive:true});
    let embedded=0;
    const cases=[];
    for (let repeat=0;repeat<repetitions;repeat++) for (const s of scenarios) {
      const context=await browser.newContext({viewport:s.viewport, serviceWorkers:'block', reducedMotion:'reduce', acceptDownloads:false});
      await context.route('**/*', route => {
        const u=route.request().url();
        return u.startsWith(server.origin + '/') || u.startsWith('data:') || u.startsWith('blob:') ? route.continue() : route.abort();
      });
      await context.routeWebSocket('**/*',socket=>socket.close());
      const page=await context.newPage(), incidents=[], steps=[]; let status='pass';
      const add = x => {if (incidents.length<200) incidents.push(x);};
      page.on('pageerror', e => add(incident('exception', e.message, e.stack?.match(/(https?:\/\/[^\s)]+?):(\d+):\d+/)?.[1], Number(e.stack?.match(/(https?:\/\/[^\s)]+?):(\d+):\d+/)?.[2]))));
      page.on('console', msg => {if (msg.type()==='error') {const l=msg.location(); add(incident('console',msg.text(),l.url,(l.lineNumber ?? 0)+1));}});
      page.on('response', r => {if (r.status()>=400) add(incident('request','HTTP ' + r.status(),r.url()));});
      page.on('requestfailed', r => add(incident('request',r.failure()?.errorText || '요청 실패',r.url())));
      const caseStart=performance.now(), snapshots=new Map();
      for (const sstep of s.steps) {
        if (status!=='pass') {steps.push({id:sstep.id,status:'unrun',durationMs:0,message:'앞 단계 실패'}); continue;}
        const t=performance.now();
        try {await stepRun(page,sstep,server.origin,snapshots); steps.push({id:sstep.id,status:'pass',durationMs:performance.now()-t,message:''});}
        catch (e) {status='fail'; steps.push({id:sstep.id,status:'fail',durationMs:performance.now()-t,message:String(e.message).slice(0,1000)});}
      }
      try {for (const msg of await layoutChecks(page)) add(incident('layout',msg));} catch { /* page may not have loaded */ }
      if (incidents.some(i => ['exception','console','request'].includes(i.type))) status='fail';
      let screenshot,elements;
      try {elements=await captureElements(page);} catch { /* page may not have loaded */ }
      try {
        const png=await page.screenshot({animations:'disabled',timeout:5000});
        if (png.length<5_000_000 && embedded+png.length<20_000_000) {
          screenshot='data:image/png;base64,' + png.toString('base64');embedded+=png.length;
        }
        if (screenshotDir) await fs.writeFile(path.join(screenshotDir,s.id + '-' + (repeat+1) + '.png'),png);
      } catch { /* screenshot is optional */ }
      cases.push({id:s.id,name:s.name,signature:scenarioSignature(s),status,durationMs:performance.now()-caseStart,steps,incidents,
        ...(elements?{elements}:{}),...(screenshot ? {screenshot} : {})});
      await context.close();
    }
    return runResultSchema.parse({schema:1,kind:'patchscope-run',versionId,createdAt:new Date().toISOString(),
      environment:'Chromium ' + browser.version() + ' · local static server',durationMs:performance.now()-start,cases});
  } finally {if (browser) await browser.close(); await server.close();}
}
async function main() {
  const args=process.argv.slice(2), options={};
  for (let i=0;i<args.length;i++) {
    if (args[i]==='--trust') options.trust=true;
    else if (['--root','--scenarios','--version','--out','--browser-path','--repeat','--screenshots'].includes(args[i])) options[args[i].slice(2)]=args[++i];
    else throw Error('알 수 없는 옵션 · ' + args[i]);
  }
  if (!options.trust || !options.root || !options.scenarios || !options.version || !options.out) {
    console.log('사용법 · npm run runner -- --trust --root <정적 폴더> --scenarios <tests.json> --version <버전 ID> --out <결과.json> [--browser-path <Chromium 경로>] [--repeat 1~10] [--screenshots <폴더>]');
    process.exitCode=2; return;
  }
  const raw=JSON.parse(await fs.readFile(options.scenarios,'utf8'));
  const result=await runProject({root:options.root,scenarios:Array.isArray(raw)?raw:raw.scenarios,versionId:options.version,
    browserPath:options['browser-path'] || process.env.PATCHSCOPE_BROWSER,screenshotDir:options.screenshots,repetitions:Number(options.repeat || 1)});
  await fs.writeFile(options.out,JSON.stringify(result,null,2));
  console.log(result.cases.length + '개 실행 · ' + result.cases.filter(c=>c.status==='fail').length + '개 실패 · ' + options.out);
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) main().catch(e => {console.error(e.message); process.exitCode=1;});
