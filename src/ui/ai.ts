import type {ViewState} from './state.ts';
import {esc,button,field,input,select,heading} from './components.ts';
import {aiScopes,buildAiPreview,parseAiAnswer,cleanAiText,estimateCost,priceSources,
  type AiScope,type AiPreview,type AiAnswer} from '../core/ai-context.ts';
import {lineDiff} from '../core/diff.ts';
import {download} from '../core/store.ts';

type Provider='openai'|'gemini'|'anthropic'|'compatible';
const providers:[Provider,string][]=[['openai','OpenAI'],['gemini','Google Gemini'],
  ['anthropic','Anthropic Claude'],['compatible','OpenAI 호환 API']];
const docs:Record<Provider,string>={openai:priceSources.openai,gemini:priceSources.gemini,
  anthropic:priceSources.anthropic,compatible:''};
type Draft={version:string;scope:AiScope;files:string[];currentFile:string;question:string;
  messages:{question:string;answer:AiAnswer}[];preview?:AiPreview;consent:boolean;includeHistory:boolean;error:string};
type Task={name:string;prompt:string};
const drafts=new Map<string,Draft>();
let project='',provider:Provider='openai',port=4181,token='',models:string[]=[],model='',connected=false,base='';
let pending:AbortController|undefined,requestProject='',busy=false,taskName='',taskPrompt='';
const action=(label:string,id:string,attrs='')=>'<button type="button" class="btn secondary" data-ai-action="'+id+'" '+attrs+'>'+esc(label)+'</button>';
const panel=(title:string,body:string)=>'<section class="easy-panel ai-panel"><h2>'+esc(title)+'</h2>'+body+'</section>';
function tasks():Task[] {
  try{const a=JSON.parse(localStorage.getItem('patchscope-ai-tasks')??'[]');return Array.isArray(a)?a.filter(x=>typeof x.name==='string'&&typeof x.prompt==='string').slice(0,30):[];}catch{return [];}
}
function draft(s:ViewState):Draft|undefined {
  const id=s.bundle?.project.id??'';
  if(project!==id){pending?.abort();pending=undefined;requestProject='';busy=false;project=id;}
  if(!id)return undefined;
  let d=drafts.get(id);
  if(!d){d={version:s.settings.after,scope:'issue',files:[],currentFile:s.selectedFile,question:'',messages:[],consent:false,includeHistory:false,error:''};drafts.set(id,d);}
  if(!s.bundle?.versions.some(v=>v.id===d!.version)){d.version=s.settings.after;d.preview=undefined;d.consent=false;}
  return d;
}
export function syncAiProject(s:ViewState) {draft(s);}
function connectionView() {
  return panel('AI 연결 설정',
    '<p>기본 분석은 API 키 없이 이용할 수 있습니다. 심층 분석은 내 PC의 연결 프로그램을 통해 선택한 AI 서비스에 전송합니다.</p>'+
    '<p><a href="'+esc(new URL('runner/patchscope-ai-bridge.zip',document.baseURI).href)+'" download>AI 연결 프로그램 받기</a> · Node.js 22.18 이상</p>'+
    '<p class="muted">압축을 풀고 AI연결시작.cmd를 실행하세요. 표시된 포트와 연결 코드를 입력합니다. 브라우저가 기기 내 연결 권한을 요청하면 허용하세요.</p>'+
    (connected?'<p class="notice good">모델 목록 연결 확인 · '+esc(providers.find(p=>p[0]===provider)?.[1])+' · 생성 요청은 별도 확인이 필요합니다.</p>'+
      field('사용할 모델',select('ai-model',model,models.map(m=>[m,m]),'data-ai-field="model"'))+
      action('연결 해제 및 API 키 삭제','disconnect'):
      '<form data-ai-form="connect" class="settings-form">'+
      field('AI 서비스',select('ai-provider',provider,providers,'data-ai-field="provider"'))+
      (provider==='compatible'?field('호환 API 기본 주소',input('base',base,'type="url" required placeholder="https://서비스주소/v1" data-ai-field="base"')):'')+
      field('연결 프로그램 포트',input('port',String(port),'type="number" min="1024" max="65535" required'))+
      field('연결 코드',input('token','','type="password" autocomplete="off" required'))+
      field('개인 API 키',input('key','','type="password" autocomplete="off" required'))+
      '<button class="btn primary" type="submit">연결 테스트 및 연결</button></form>')+
    (docs[provider]?'<p class="muted"><a target="_blank" rel="noopener noreferrer" href="'+esc(docs[provider])+'">공식 요금 안내</a> · API 사용에 비용이 발생할 수 있습니다.</p>':
      '<p class="muted">호환 API 요금은 해당 서비스에서 확인하세요.</p>'));
}
function resultView(a:AiAnswer,index:number,s:ViewState) {
  const list=(title:string,items:string[])=>items.length?'<h4>'+title+'</h4><ul>'+items.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'';
  return '<article class="ai-message"><p><strong>AI 답변</strong></p><div class="ai-text">'+esc(a.answer)+'</div>'+
    list('확인된 사실로 제시한 내용',a.facts)+list('추정',a.hypotheses)+list('추가 검사',a.checks)+
    '<p class="muted">AI 설명은 실제 실행 결과로 확인하세요.</p>'+
    a.references.map((r,i)=>action(r.path+':'+r.line+' · '+r.reason,'source','data-index="'+index+'" data-item="'+i+'"')).join('')+
    a.edits.map((e,i)=>{
      const original=s.bundle?.versions.find(v=>v.id===e.version)?.files.find(f=>f.path===e.path)?.text??'';
      const diff=lineDiff(original,e.content);
      const parts=diff.limited?'비교 크기 제한을 넘었습니다.':diff.parts.slice(0,100).map(p=>
        '<span class="'+(p.added?'added':p.removed?'removed':'')+'">'+esc(p.value.slice(0,5000))+'</span>').join('');
      return '<details class="ai-edit"><summary>수정 코드 제안 · '+esc(e.path)+'</summary><p>'+esc(e.reason)+'</p>'+
        '<p>제안된 파일은 원본을 덮어쓰지 않습니다. 검토 후 별도 버전으로 등록하세요.</p><pre>'+parts+'</pre>'+
        action('코드 복사','copy-edit','data-index="'+index+'" data-item="'+i+'"')+
        action('수정 파일 받기','download-edit','data-index="'+index+'" data-item="'+i+'"')+'</details>';
    }).join('')+
    (a.request?action('다른 AI용 요청서 받기','download-request','data-index="'+index+'"'):'')+'</article>';
}
export function aiView(s:ViewState) {
  const d=draft(s);
  let html=heading('AI 심층 분석','등록한 프로그램에 대해 궁금한 점을 질문해 보세요. 선택한 코드와 수정 내역을 바탕으로 분석합니다.')+connectionView();
  if(!d||!s.bundle)return html+panel('프로젝트 등록','<p>먼저 비교할 프로그램을 등록하세요.</p>'+button('내 프로그램 비교하기','new-project','folder','primary'));
  const b=s.bundle,version=b.versions.find(v=>v.id===d.version), files=version?.files.filter(f=>f.text!==undefined)??[];
  const versionOpts=b.versions.map(v=>[v.id,v.label] as [string,string]);
  const current=d.currentFile&&files.some(f=>f.path===d.currentFile)?d.currentFile:files[0]?.path??'';
  d.currentFile=current;
  const fileSelect=(multiple:boolean)=>'<select data-ai-field="'+(multiple?'files':'currentFile')+'" '+(multiple?'multiple size="6"':'')+'>'+
    files.map(f=>'<option value="'+esc(f.path)+'" '+((multiple?d.files.includes(f.path):current===f.path)?'selected':'')+'>'+esc(f.path)+'</option>').join('')+'</select>';
  html+=panel('분석 대상','<p><strong>'+esc(b.project.name)+'</strong> · '+esc(connected?providers.find(p=>p[0]===provider)?.[1]+' / '+model:'AI 연결 안 됨')+'</p>'+
    field('분석할 버전',select('ai-version',d.version,versionOpts,'data-ai-field="version"'))+
    field('분석 범위',select('ai-scope',d.scope,aiScopes.map(([a,b])=>[a,b]),'data-ai-field="scope"'))+
    (d.scope==='current'?field('현재 파일',fileSelect(false)):d.scope==='selected'?field('직접 선택할 파일',fileSelect(true)):''));
  html+=panel('대화와 분석 결과',d.messages.length?d.messages.map((m,i)=>'<article class="ai-message"><p><strong>내 질문</strong></p><div class="ai-text">'+
    esc(m.question)+'</div></article>'+resultView(m.answer,i,s)).join(''):'<p class="muted">질문을 작성한 뒤 전송할 내용을 먼저 확인하세요.</p>');
  const saved=tasks();
  html+=panel('질문 작성',field('자유 질문','<textarea data-ai-field="question" maxlength="4000" rows="5" placeholder="확인할 문제와 원하는 결과를 적어 주세요.">'+esc(d.question)+'</textarea>')+
    '<label class="check-field"><input type="checkbox" data-ai-field="history" '+(d.includeHistory?'checked':'')+'> 이전 대화를 전송 내용에 포함</label>'+
    '<div class="inline-actions">'+action('전송 내용 미리보기','preview')+(pending?action('답변 생성 중지','stop'):'')+action('새 대화 시작','reset')+'</div>'+
    '<details><summary>저장한 분석 작업</summary>'+
    (saved.length?field('작업 선택',select('ai-task','',[['','선택하세요'],...saved.map((t,i)=>[String(i),t.name] as [string,string])],'data-ai-field="task"')):'<p>저장한 작업이 없습니다.</p>')+
    field('작업 이름',input('taskName',taskName,'data-ai-field="taskName" maxlength="80"'))+
    field('반복할 요청','<textarea data-ai-field="taskPrompt" maxlength="4000">'+esc(taskPrompt)+'</textarea>')+
    action('작업 저장','save-task')+(saved.length?action('선택한 작업 삭제','delete-task'): '')+'</details>');
  if(d.preview) {
    const p=d.preview,cost=estimateCost(provider,model,p.tokens);
    html+=panel('전송 내용 확인','<p data-ai-preview>포함 '+p.sources.length+'개 파일·버전 · 제외 '+p.omitted.length+'건 · 약 '+p.tokens.toLocaleString()+' 입력 토큰 추정. 출력은 최대 2,048 토큰입니다.</p>'+
      '<p class="muted">'+(cost?'표준 요금 기준 예상 약 $'+cost.usd.toFixed(5)+' · ':'')+
      '토큰과 비용은 추정값입니다. 실제 사용량과 요금은 서비스에서 확인하세요.</p>'+
      '<details><summary>포함·제외 목록</summary>'+p.sources.map(f=>'<p>'+esc(f.label+' · '+f.path)+(f.complete?'':' · 일부 제외')+'</p>').join('')+
      p.omitted.slice(0,100).map(f=>'<p>'+esc(f.path+' · '+f.reason)+'</p>').join('')+'</details>'+
      field('실제 전송할 내용','<textarea readonly rows="10">'+esc(p.prompt)+'</textarea>')+
      '<label class="check-field"><input type="checkbox" data-ai-field="consent" '+(d.consent?'checked':'')+'> 선택한 내용을 '+esc(providers.find(p=>p[0]===provider)?.[1])+'에 전송하는 데 동의합니다.</label>'+
      action(pending?'생성 중':'질문 전송','send',!connected||!d.consent||pending?'disabled':'' ));
  }
  if(d.error)html+='<p class="notice danger" role="alert">'+esc(d.error)+'</p>';
  return html;
}
async function request(route:string,body:unknown,signal?:AbortSignal,connection={port,token}) {
  let res:Response;
  try{res=await fetch('http://127.0.0.1:'+connection.port+route,{method:'POST',signal,
    headers:{'Content-Type':'application/json','X-PatchScope-Token':connection.token},body:JSON.stringify(body)});}
  catch{throw Error(signal?.aborted?'답변 생성을 중지했습니다.':'로컬 연결 프로그램, 포트와 브라우저의 기기 내 연결 권한을 확인하세요.');}
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw Error(typeof data.error==='string'?data.error:'연결 요청에 실패했습니다.');
  return data;
}
export function installAiUi(h:{state:()=>ViewState;render:()=>void;tell:(s:string,e?:boolean)=>void;
  source:(path:string,line:number,version:string)=>void}) {
  const rerender=()=>h.render();
  document.addEventListener('input',e=>{
    const el=e.target as HTMLInputElement|HTMLTextAreaElement,field=el.dataset.aiField,d=draft(h.state());
    if(field==='question'&&d){d.question=el.value;d.preview=undefined;d.consent=false;
      const marker=document.querySelector('[data-ai-preview]');if(marker)marker.closest('section')?.remove();}
    if(field==='taskName')taskName=el.value;if(field==='taskPrompt')taskPrompt=el.value;
    if(field==='base')base=el.value;
  });
  document.addEventListener('change',e=>{
    const el=e.target as HTMLInputElement|HTMLSelectElement,field=el.dataset.aiField,d=draft(h.state());
    if(!field)return;
    // Text inputs are handled on input. Replacing the form on blur would cancel the next click.
    if(['question','taskName','taskPrompt','base'].includes(field))return;
    if(field==='provider'){provider=el.value as Provider;rerender();return;}
    if(field==='model'){model=el.value;if(d){d.preview=undefined;d.consent=false;}rerender();return;}
    if(!d)return;
    if(field==='consent'){d.consent=(el as HTMLInputElement).checked;const btn=document.querySelector<HTMLButtonElement>('[data-ai-action="send"]');if(btn)btn.disabled=!connected||!d.consent||!!pending;return;}
    if(field==='history')d.includeHistory=(el as HTMLInputElement).checked;
    if(field==='version')d.version=el.value;
    if(field==='scope')d.scope=el.value as AiScope;
    if(field==='currentFile')d.currentFile=el.value;
    if(field==='files')d.files=Array.from((el as HTMLSelectElement).selectedOptions).map(o=>o.value);
    if(field==='task'&&el.value!==''){const t=tasks()[Number(el.value)];if(t){d.question=t.prompt;taskName=t.name;taskPrompt=t.prompt;}}
    d.preview=undefined;d.consent=false;rerender();
  });
  document.addEventListener('submit',e=>{
    const f=e.target as HTMLFormElement;if(f.dataset.aiForm!=='connect')return;e.preventDefault();
    const fd=new FormData(f),nextPort=Number(fd.get('port')),nextToken=String(fd.get('token')??''),key=String(fd.get('key')??'');
    const keyField=f.querySelector<HTMLInputElement>('[name="key"]');if(keyField)keyField.value='';
    if(!Number.isInteger(nextPort)||nextPort<1024||nextPort>65535)return;
    void request('/connect',{provider,key,base},undefined,{port:nextPort,token:nextToken}).then(r=>{
      port=nextPort;token=nextToken;models=Array.isArray(r.models)?r.models:[];model=models[0]??'';connected=!!model;
      h.tell('모델 목록 연결을 확인했습니다.');rerender();
    }).catch(e=>{h.tell(e.message,true);});
  });
  document.addEventListener('click',e=>{
    const el=(e.target as Element).closest<HTMLElement>('[data-ai-action]');if(!el)return;
    e.preventDefault();const a=el.dataset.aiAction,s=h.state(),d=draft(s),i=Number(el.dataset.index),j=Number(el.dataset.item);
    void (async()=>{
      if(a==='disconnect'){
        try{await request('/disconnect',{});}catch{throw Error('키 삭제를 확인하지 못했습니다. 연결 프로그램을 종료하거나 다시 시도하세요.');}
        connected=false;token='';models=[];model='';if(d){d.preview=undefined;d.consent=false;}rerender();
        h.tell('연결을 해제하고 키를 삭제했습니다.');return;
      }
      if(!d||!s.bundle)return;
      if(a==='preview'){
        if(!d.question.trim())throw Error('질문을 입력하세요.');
        d.preview=buildAiPreview({bundle:s.bundle,before:s.settings.before,after:s.settings.after,version:d.version,
          analysis:s.analysis,scope:d.scope,files:d.files,currentFile:d.currentFile,question:d.question,
          history:d.includeHistory||d.scope==='previous'?d.messages.flatMap(m=>[{role:'user',text:m.question},{role:'assistant',text:m.answer.answer}]):[]});
        d.consent=false;d.error='';rerender();return;
      }
      if(a==='send'){
        if(!connected||!d.preview||!d.consent||pending)throw Error('연결과 전송 동의를 확인하세요.');
        const p=d.preview,id=s.bundle.project.id,question=d.question,controller=new AbortController();
        pending=controller;requestProject=id;d.error='';rerender();
        try{
          const r=await request('/analyze',{model,prompt:p.prompt},controller.signal);
          if(project===id&&!controller.signal.aborted){d.messages.push({question:cleanAiText(question),
            answer:parseAiAnswer(String(r.text??''),p,s.bundle.versions)});d.question='';d.preview=undefined;d.consent=false;
            if(r.usage?.input!==undefined)h.tell('사용량 · 입력 '+r.usage.input+' / 출력 '+(r.usage.output??'확인 불가')+' 토큰');}
        }catch(err){if(project===id)d.error=err instanceof Error?err.message:'요청 실패';}
        finally{if(pending===controller){pending=undefined;requestProject='';}rerender();}return;
      }
      if(a==='stop'){pending?.abort();return;}
      if(a==='reset'){pending?.abort();d.messages=[];d.preview=undefined;d.consent=false;d.error='';d.question='';rerender();return;}
      if(a==='save-task'){
        if(!taskName.trim()||!taskPrompt.trim()||cleanAiText(taskPrompt)!==taskPrompt||cleanAiText(taskName)!==taskName)throw Error('이름과 요청을 입력하고 민감정보를 제거하세요.');
        const all=tasks().filter(t=>t.name!==taskName.trim());if(all.length>=30)throw Error('작업은 30개까지 저장합니다.');
        localStorage.setItem('patchscope-ai-tasks',JSON.stringify([...all,{name:taskName.trim(),prompt:taskPrompt.trim()}]));
        rerender();h.tell('분석 작업을 저장했습니다.');return;
      }
      if(a==='delete-task'){
        if(!taskName)throw Error('삭제할 작업을 먼저 선택하세요.');
        localStorage.setItem('patchscope-ai-tasks',JSON.stringify(tasks().filter(t=>t.name!==taskName)));
        taskName='';taskPrompt='';rerender();return;
      }
      const answer=d.messages[i]?.answer;if(!answer)return;
      if(a==='source'){const r=answer.references[j];if(r)h.source(r.path,r.line,r.version);return;}
      if(a==='download-request'&&answer.request)download('AI_수정요청서.txt',answer.request,'text/plain;charset=utf-8');
      const edit=answer.edits[j];if(!edit)return;
      if(a==='copy-edit'){await navigator.clipboard.writeText(edit.content);h.tell('코드를 복사했습니다.');}
      if(a==='download-edit')download(edit.path.split('/').at(-1)??'수정파일.txt',edit.content,'text/plain;charset=utf-8');
    })().catch(err=>{if(d)d.error=err instanceof Error?err.message:'요청 실패';h.tell(err instanceof Error?err.message:'요청 실패',true);});
  });
}
