import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { chromium } from 'playwright';
import { staticServer } from './cli.mjs';
import { scenarioSchema } from '../src/core/contracts.ts';

export async function startRecorder({root,browserPath,headless=false,captureValues=false,name='기록한 시나리오'}) {
  const server=await staticServer(root);let browser;
  try {
    browser=await chromium.launch({headless,chromiumSandbox:true,...(browserPath?{executablePath:browserPath}:{})});
    const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1366,height:768}});
    const page=await context.newPage(), steps=[{id:randomUUID(),action:'goto',target:'/',value:'',timeoutMs:3000}];
    await context.route('**/*',route=>{
      const url=route.request().url();
      return url.startsWith(server.origin+'/')||url.startsWith('data:')||url.startsWith('blob:')?route.continue():route.abort();
    });
    await context.routeWebSocket('**/*',socket=>socket.close());
    await context.exposeBinding('__patchscopeRecord',({frame},event)=>{
      if(frame!==page.mainFrame()||!frame.url().startsWith(server.origin+'/')||steps.length>=100)return;
      if(!['click','fill','select'].includes(event?.action)||typeof event.target!=='string'||event.target.length>500)return;
      const step={id:randomUUID(),action:event.action,target:event.target,
        value:captureValues&&typeof event.value==='string'?event.value.slice(0,2000):'',timeoutMs:3000};
      const last=steps.at(-1);
      if(step.action!=='click'&&last?.action===step.action&&last.target===step.target)steps[steps.length-1]=step;
      else steps.push(step);
    });
    await context.addInitScript(({captureValues})=>{
      function selector(el) {
        if(el.id){const s='#'+CSS.escape(el.id);if(document.querySelectorAll(s).length===1)return s;}
        for(const attr of ['data-action','name']) {
          const value=el.getAttribute(attr);if(!value)continue;
          const s=el.tagName.toLowerCase()+'['+attr+'="'+CSS.escape(value)+'"]';
          if(document.querySelectorAll(s).length===1)return s;
        }
        const parts=[];let node=el;
        while(node&&node.nodeType===1) {
          const tag=node.tagName.toLowerCase(),siblings=node.parentElement?[...node.parentElement.children].filter(x=>x.tagName===node.tagName):[node];
          parts.unshift(tag+':nth-of-type('+(siblings.indexOf(node)+1)+')');node=node.parentElement;
        }
        return parts.join(' > ');
      }
      const send=(action,el,value='')=>{const target=selector(el);if(target.length<=500)globalThis.__patchscopeRecord({action,target,value:captureValues?value:''}).catch(()=>{});};
      document.addEventListener('click',e=>{
        if(!e.isTrusted||!(e.target instanceof Element))return;
        const el=e.target.closest('button,a,[role="button"],input[type="checkbox"],input[type="radio"],input[type="submit"]');
        if(el)send('click',el);
      },true);
      document.addEventListener('change',e=>{
        if(!e.isTrusted)return;
        const el=e.target;
        if(el instanceof HTMLSelectElement)send('select',el,el.value);
        else if(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement &&
          !['password','file','checkbox','radio','submit','button','hidden'].includes(el.type))send('fill',el,el.value);
      },true);
    },{captureValues});
    await page.goto(server.origin+'/');
    const scenario=()=>scenarioSchema.parse({id:randomUUID(),name,steps,viewport:{width:1366,height:768}});
    return {page,browser,steps,scenario,close:async()=>{await browser.close();await server.close();}};
  } catch(e) {if(browser)await browser.close();await server.close();throw e;}
}
async function main() {
  const args=process.argv.slice(2),o={};
  for(let i=0;i<args.length;i++) {
    if(args[i]==='--trust')o.trust=true;
    else if(args[i]==='--capture-values')o.captureValues=true;
    else if(['--root','--out','--name','--browser-path'].includes(args[i]))o[args[i].slice(2)]=args[++i];
    else throw Error('알 수 없는 옵션 · '+args[i]);
  }
  if(!o.trust||!o.root||!o.out)throw Error('사용법 · npm run record -- --trust --root <정적 폴더> --out <시나리오.json> [--name <이름>]');
  const r=await startRecorder({root:o.root,browserPath:o['browser-path']||process.env.PATCHSCOPE_BROWSER,
    captureValues:!!o.captureValues,name:o.name||'기록한 시나리오'});
  const rl=createInterface({input:process.stdin,output:process.stdout});
  try {
    await Promise.race([rl.question('브라우저에서 조작한 뒤 Enter를 누르면 저장합니다. '),
      new Promise(resolve=>r.browser.once('disconnected',resolve))]);
    await fs.writeFile(o.out,JSON.stringify({schema:1,scenarios:[r.scenario()]},null,2));
    console.log('저장 · '+o.out+' · 입력값과 기대 결과를 검토하세요.');
  } finally {rl.close();await r.close().catch(()=>{});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e.message);process.exitCode=1;});
