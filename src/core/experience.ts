import {unzipSync} from 'fflate';
import {importZip} from './import.ts';
import {newBundle, now, uid, scenarioSchema, runResultSchema, type Bundle, type ImportInventory} from './contracts.ts';
import {EXAMPLE_REVISION, markExample} from './example-version.ts';
import {suggestedPlan} from './review-plan.ts';

export type ExampleId='onbit'|'tasks'|'calculator';
export type ExampleVersion='before'|'fault'|'fixed'|'partial';
export type Experience={id:ExampleId;name:string;description:string;focus:string;focusName:string;minutes:number};
export const experiences:Experience[]=[
  {id:'onbit',name:'Memora',description:'고령층을 위한 물병 정렬과 그림 퀴즈',focus:'그만하기를 누르면 시작 화면으로 돌아오는지 확인합니다.',focusName:'그만하기 버튼',minutes:3},
  {id:'tasks',name:'일정 메모',description:'할 일을 추가하고 완료 항목을 정리하는 메모',focus:'완료한 항목을 지웠을 때 목록이 갱신되는지 확인합니다.',focusName:'완료 항목 삭제',minutes:2},
  {id:'calculator',name:'간단 계산기',description:'사칙연산과 입력 안내를 확인하는 계산기',focus:'0으로 나눌 때 안내 문구가 표시되는지 확인합니다.',focusName:'0 나눗셈',minutes:2},
];
export const versionLabels:Record<ExampleVersion,string>={before:'수정 전',fault:'오류가 포함된 버전',fixed:'수정 완료',partial:'일부 기능이 빠진 수정본'};
export const exampleVersions:ExampleVersion[]=['before','fault','fixed'];
export const versionsFor=(id:string):ExampleVersion[]=>id==='onbit'?[...exampleVersions,'partial']:exampleVersions;
export const exampleLabel=(id:string,v:ExampleVersion)=>id==='onbit'?
  ({before:'A · 기존 프로그램',fault:'B · 업데이트한 프로그램',partial:'C-1 · 일부 기능이 누락된 수정본',fixed:'C-2 · 정상적으로 수정한 시험본'}[v]):versionLabels[v];
export function exampleInfo(id:string):Experience {
  const item=experiences.find(x=>x.id===id);if(!item)throw Error('지원하지 않는 예시입니다.');return item;
}
export function experienceUrl(id:string,file:string) {
  const item=exampleInfo(id);
  if(!/^(?:(?:before|fault|fixed|partial)(?:-result\.json|\.zip)|scenarios\.json|expected\.json|guide\.md|cover\.png)$/.test(file)||
    (id!=='onbit'&&file.startsWith('partial')))throw Error('지원하지 않는 파일입니다.');
  const url=new URL('experience/'+item.id+'/'+file,document.baseURI);
  url.searchParams.set('v',EXAMPLE_REVISION);
  return url.href;
}
const files=new Map<string,Promise<ArrayBuffer>>();
async function fetchBytes(id:ExampleId,file:string) {
  const url=experienceUrl(id,file);
  if(!files.has(url)) files.set(url,fetch(url).then(r=>{if(!r.ok)throw Error('예시 파일을 읽지 못했습니다.');return r.arrayBuffer();}).catch(e=>{files.delete(url);throw e;}));
  return files.get(url)!;
}
export async function loadExperience(id:ExampleId):Promise<Bundle> {
  const item=exampleInfo(id), b=newBundle(item.name);b.project.exampleId=id;
  const scenarioDoc=JSON.parse(new TextDecoder().decode(await fetchBytes(id,'scenarios.json')));
  b.scenarios=scenarioDoc.scenarios.map((x:unknown)=>scenarioSchema.parse(x));
  for(const v of versionsFor(id)) {
    const bytes=await fetchBytes(id,v+'.zip');
    let inventory:ImportInventory|undefined;
    const source=await importZip(new File([bytes],v+'.zip'),false,()=>{},[],v=>{inventory=v;});
    const version={id:uid(),label:exampleLabel(id,v),createdAt:now(),origin:'준비된 예시 ZIP',files:source,inventory};
    b.versions.push(version);
    const result=runResultSchema.parse(JSON.parse(new TextDecoder().decode(await fetchBytes(id,v+'-result.json'))));
    result.versionId=version.id;b.runs.push(result);
  }
  b.scenarios=b.scenarios.map(s=>({...s,...(s.introducedIn==='fault'?{introducedIn:b.versions[1].id}:{})}));
  b.repairPlan=suggestedPlan(b,b.versions[0].id,b.versions[1].id);
  await markExample(b);
  return b;
}
function base64(bytes:Uint8Array) {
  let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s);
}
export async function previewHtml(id:ExampleId,version:ExampleVersion,token:string) {
  exampleInfo(id);if(!versionsFor(id).includes(version))throw Error('지원하지 않는 버전입니다.');
  const entries=unzipSync(new Uint8Array(await fetchBytes(id,version+'.zip'))), decoder=new TextDecoder();
  const read=(name:string)=>entries[name]?decoder.decode(entries[name]):'';
  let html=read('index.html');if(!html)throw Error('예시 시작 화면을 찾지 못했습니다.');
  html=html.replace(/<link\b[^>]*>/gi,tag=>{
    const href=tag.match(/href=["']([^"']+)["']/i)?.[1];
    if(!href||!(/stylesheet/i.test(tag)))return '';
    let css=read(href.replace(/^\.\//,''));
    css=css.replace(/url\(["']?([^)'"\s]+)["']?\)/gi,(_m:string,p:string)=>{
      const name=p.replace(/^\.\//,'');const data=entries[name];if(!data)return 'none';
      const mime=/\.woff2$/i.test(name)?'font/woff2':/\.ttf$/i.test(name)?'font/ttf':'application/octet-stream';
      return 'url(data:'+mime+';base64,'+base64(data)+')';
    });
    return '<style>'+css.replace(/<\/style/gi,'<\\/style')+'</style>';
  });
  html=html.replace(/<script\b[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi,(_m:string,p:string)=>{
    let js=read(p.replace(/^\.\//,''));
    // The sandbox has an opaque origin. Preview navigation stays within the frame.
    js=js.replace(/history\.replaceState\([^\n;]*\)/g,'void 0');
    return '<script>'+js.replace(/<\/script/gi,'<\\/script')+'</script>';
  });
  const policy="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'";
  const recorder=`<script>document.addEventListener('click',function(e){var b=e.target.closest('button,a,[role="button"]');if(!b)return;var label=(b.getAttribute('aria-label')||b.innerText||'').trim().slice(0,80);var sel=b.id?'#'+CSS.escape(b.id):'';if(b.dataset.action){sel='[data-action="'+CSS.escape(b.dataset.action)+'"]';for(var k of ['mode','index'])if(b.dataset[k]!==undefined)sel+='[data-'+k+'="'+CSS.escape(b.dataset[k])+'"]';}if(!sel&&label)sel='text='+JSON.stringify(label);if(sel)parent.postMessage({type:'patchscope-preview-click',token:${JSON.stringify(token)},label:label||sel,selector:sel},'*');},true);<\/script>`;
  const head='<meta http-equiv="Content-Security-Policy" content="'+policy+'">'+recorder;
  return html.replace(/<head[^>]*>/i,m=>m+head);
}
