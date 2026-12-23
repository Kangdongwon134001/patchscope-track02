import {reviewRows,planFor} from './core/review-plan.ts';
import './style.css';
import {checkDeployment} from './core/deployment.ts';
import { bundleSchema, newBundle, now, uid, versionSchema, scenarioSchema, runResultSchema, repairPlanSchema, safePath, conditionCategories, repairOptions, pairKey, featureReviewSchema, type ImportInventory, type Bundle, type Version, type Scenario, type Step, type RecordSource, type VisualPair } from './core/contracts.ts';
import { importFiles, importZip, importGithub, githubRefs, makeFile, isText, excluded, parseExcludes, LIMITS } from './core/import.ts';
import { analyzeAsync } from './core/worker-client.ts';
import { projectInfo } from './core/project-info.ts';
import { lineDiff, alignDiff } from './core/diff.ts';
import { db, initializeStorage, settings, saveSettings, saveProject, restoreProject, download, readText, type Settings } from './core/store.ts';
import { importTrace, makeDemoEvents, toCsv, latestRun } from './core/results.ts';
import { compareVisual, readImage } from './core/visual.ts';
import { issuesFor } from './core/issues.ts';
import { makeReport } from './core/report.ts';
import { aiSuggestionSchema, reviewPrompt } from './core/ai-review.ts';
import { shell, blankScenario } from './ui/views.ts';
import { currentVersions, activeVisual, pages, type ViewState, type Page, type Example } from './ui/state.ts';
import { esc, icon, button, field, input, select, number, date } from './ui/components.ts';
import {experiences, exampleInfo, experienceUrl, versionsFor, exampleLabel, loadExperience, previewHtml, type ExampleId, type ExampleVersion} from './core/experience.ts';
import {EXAMPLE_REVISION, isCurrentExample} from './core/example-version.ts';
import {makeFixRequest,explainIssue,redact,needsKeepConfirmation} from './core/requests.ts';
import {reviewsFor} from './core/feature-reviews.ts';
import {featureLabels} from './core/review-plan.ts';
import {userError} from './core/messages.ts';
import {installAiUi,syncAiProject} from './ui/ai.ts';

const app=document.querySelector<HTMLDivElement>('#app')!, overlay=document.querySelector<HTMLDivElement>('#overlay')!;
const toast=document.querySelector<HTMLDivElement>('#toast')!;
if(!await initializeStorage())document.querySelector<HTMLElement>('#storage-warning')!.hidden=false;
let state:ViewState={settings:await settings(),projects:[],page:'home',progress:null,busy:'',error:'',selectedFile:'',
  diffMode:'split',diffPage:0,ignoreWhitespace:false,search:'',changeFilter:'all',scenarioId:'',issueFilter:'all',source:'user',feature:'',level:'',
  traceProject:'',traceBefore:'',traceAfter:'',traceFrom:'',traceTo:'',
  bridgeConnected:false,
  visualId:'',visualThreshold:0.1,visualMode:'slider',slider:50};
let analysisToken=0, visualToken=0, recheckToken=0, toastTimer:ReturnType<typeof setTimeout>, modal:HTMLDialogElement|undefined;
let renderedPage:Page|undefined;
let analysisController:AbortController|undefined;
let recheckController:AbortController|undefined;
let historyReady=false,restoringHistory=false,lastHistoryKey='',lastHistorySnapshot='';
type RouteState={page:Page;project:string;before:string;after:string};
function syncHistory() {
  if(!historyReady||restoringHistory)return;
  const route:RouteState={page:state.page,project:state.bundle?.project.id??'',before:state.settings.before,after:state.settings.after};
  const key=route.page+'|'+route.project, snapshot=JSON.stringify(route);
  if(snapshot===lastHistorySnapshot)return;
  const url=new URL(location.href);url.hash=route.page;
  try {
    if(!lastHistoryKey)history.replaceState({patchscope:route},'',url);
    else if(key!==lastHistoryKey)history.pushState({patchscope:route},'',url);
    else history.replaceState({patchscope:route},'',url);
    lastHistoryKey=key;lastHistorySnapshot=snapshot;
  } catch {
    // Some embedded browsers restrict history. In-app navigation still works.
    historyReady=false;
  }
}
let stagedFiles:Version['files']|undefined, stagedOrigin='', stagedInventory:ImportInventory|undefined, draft:Scenario|undefined, refs:Awaited<ReturnType<typeof githubRefs>>|undefined;
let catalog:Example[]|undefined;
let bridge:{port:number;token:string;versions:string[]}|undefined, bridgeRunning=false;
let timerStart:number|undefined, timerInterval:ReturnType<typeof setInterval>|undefined, timerActions=0;
let guide: {started:Set<number>;stopped:Set<number>}|undefined;
let previewId:ExampleId|undefined, previewChoices:[ExampleVersion,ExampleVersion]=['before','fault'];
let recording:{side:number;token:string;steps:{label:string;target:string}[]}|undefined;
let requestKeys:string[]=[], guidedSteps:{action:'click'|'visible'|'text'|'goto';label:string;target?:string}[]=[];
type PairSide='before'|'after';
let pairStaged:Partial<Record<PairSide,{files:Version['files'];origin:string;inventory?:ImportInventory}>>={};
const pairTokens:Record<PairSide,number>={before:0,after:0};
const pairLoading:Record<PairSide,boolean>={before:false,after:false};
let requestTemplate='';
let requestHistoryId='';
let requestPair:{before:string;after:string}|undefined;
const errText=userError;
function tell(message:string, error=false) {
  toast.className=error?'toast error-toast':'toast'; toast.textContent=message; clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{toast.textContent='';toast.className='';},4500);
}
type PlanControl={key:string;value:string;checked?:boolean};
function planControls(form:HTMLFormElement) {
  const seen=new Map<string,number>();
  return Array.from(form.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea')).filter(x=>x.type!=='hidden'&&x.type!=='search'&&!!x.name).map(el=>{
    const base=el.name+(el instanceof HTMLInputElement&&el.type==='checkbox'?':'+el.value:'')+
      (el.name==='file-rule'?':'+(el.closest('.plan-file-row')?.querySelector<HTMLInputElement>('[name="file-path"]')?.value??''):'');
    const n=seen.get(base)??0;seen.set(base,n+1);
    return {el,key:base+'#'+n,value:el.value,checked:el instanceof HTMLInputElement&&el.type==='checkbox'?el.checked:undefined};
  });
}
function planDraftKey() {
  const id=state.bundle?.project.id;return id?'patchscope-plan-draft:'+id+':'+pairKey(state.settings.before,state.settings.after):'';
}
function savePlanDraft() {
  const form=app.querySelector<HTMLFormElement>('[data-form="repair-plan"]'),key=planDraftKey();if(!form||!key)return;
  try{sessionStorage.setItem(key,JSON.stringify(planControls(form).map(({key,value,checked})=>({key,value,checked}))));}catch{/* Storage may be unavailable. */}
}
function restorePlanDraft(form:HTMLFormElement,values:PlanControl[]) {
  const byKey=new Map(values.map(v=>[v.key,v]));
  for(const {el,key} of planControls(form)){const v=byKey.get(key);if(!v)continue;
    if(el instanceof HTMLInputElement&&el.type==='checkbox')el.checked=!!v.checked;else el.value=v.value;}
}
function render() {
  syncAiProject(state);
  syncHistory();
  // Keep expanded sections open when background analysis refreshes the same page.
  const detailStates=new Map<string,boolean[]>();
  if(renderedPage===state.page)app.querySelectorAll<HTMLDetailsElement>('details').forEach(detail=>{
    const key=detail.querySelector(':scope > summary')?.textContent?.trim()??'';
    const values=detailStates.get(key)??[];values.push(detail.open);detailStates.set(key,values);
  });
  // Background analysis can finish while the user is editing the plan.
  // Preserve the live form across that render so entered conditions are not lost.
  const previous=state.page==='plan'?app.querySelector<HTMLFormElement>('[data-form="repair-plan"]'):null;
  const controls:PlanControl[]=previous?planControls(previous).map(({key,value,checked})=>({key,value,checked})):[];
  const open=new Map(previous?Array.from(previous.querySelectorAll<HTMLDetailsElement>('[data-persist-detail]')).map(d=>[d.dataset.persistDetail!,d.open]):[]);
  const focus=previous&&previous.contains(document.activeElement)?planControls(previous).find(c=>c.el===document.activeElement):undefined;
  const recheckDetailOpen=state.page==='recheck'?app.querySelector<HTMLDetailsElement>('.recheck-detail')?.open:undefined;
  document.documentElement.dataset.theme=state.settings.theme;
  app.innerHTML=shell(state);
  if(renderedPage===state.page) {
    const positions=new Map<string,number>();
    app.querySelectorAll<HTMLDetailsElement>('details').forEach(detail=>{
      const key=detail.querySelector(':scope > summary')?.textContent?.trim()??'';
      const index=positions.get(key)??0;positions.set(key,index+1);
      const open=detailStates.get(key)?.[index];if(open!==undefined)detail.open=open;
    });
  }
  renderedPage=state.page;
  if(recheckDetailOpen!==undefined){const detail=app.querySelector<HTMLDetailsElement>('.recheck-detail');if(detail)detail.open=recheckDetailOpen;}
  const current=state.page==='plan'?app.querySelector<HTMLFormElement>('[data-form="repair-plan"]'):null;
  if(current) {
    if(previous) {
      restorePlanDraft(current,controls);
      current.querySelectorAll<HTMLDetailsElement>('[data-persist-detail]').forEach(d=>{if(open.has(d.dataset.persistDetail!))d.open=open.get(d.dataset.persistDetail!)!;});
      if(focus){const next=planControls(current).find(c=>c.key===focus.key)?.el;next?.focus({preventScroll:true});}
    } else {
      try{const raw=sessionStorage.getItem(planDraftKey());if(raw)restorePlanDraft(current,JSON.parse(raw));}catch{/* Ignore unavailable or invalid drafts. */}
    }
  }
  updatePlanSummary();
}
function updatePlanSummary() {
  const form=app.querySelector<HTMLFormElement>('[data-form="repair-plan"]'), target=form?.querySelector<HTMLElement>('[data-plan-summary]');
  if(!form||!target)return;
  const selected=Array.from(form.querySelectorAll<HTMLInputElement>('[name="plan-issue"]:checked')).map(x=>x.closest('label')?.querySelector('strong')?.textContent??'');
  const roles=Array.from(form.querySelectorAll<HTMLSelectElement>('[name^="feature-role:"]')).map(el=>({role:el.value,name:el.closest<HTMLElement>('[data-feature-row]')?.dataset.featureName??''}));
  const items=(title:string,values:string[])=>'<div class="summary-group"><strong>'+esc(title)+'</strong>'+(values.length?'<ul>'+values.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul>':'<small>선택 없음</small>')+'</div>';
  const data=new FormData(form), scope=form.querySelector<HTMLSelectElement>('[name="scope"]');
  target.innerHTML=items('수정할 문제',selected)+items('수정할 기능',roles.filter(r=>r.role==='fix'||r.role==='both').map(r=>r.name))+
    items('유지할 기능',roles.filter(r=>r.role==='keep'||r.role==='both').map(r=>r.name))+
    items('수정 범위',[scope?.selectedOptions[0]?.textContent??'문제가 발생한 부분 중심'])+
    (String(data.get('notes')??'').trim()?items('추가 요청',[String(data.get('notes'))]):'');
}
async function listProjects() {
  state.projects=(await db.projects.toArray()).filter(b=>b?.project?.id).map(b=>({...b.project,stage:b.requestHistory?.length?'수정 요청 작성':b.manualIssues?.length?'문제 확인':(b.versions?.length??0)>=2?'버전 비교':'등록 중'})).sort((a,b)=>String(b.updatedAt??"").localeCompare(String(a.updatedAt??"")));
}
async function persist() {
  if (state.bundle) await saveProject(state.bundle);
  await saveSettings(state.settings); await listProjects();
}
function closeModal() {guide=undefined;clearInterval(timerInterval);timerStart=undefined;timerActions=0;recording=undefined;
  ++pairTokens.before;++pairTokens.after;pairLoading.before=false;pairLoading.after=false;
  if (modal) {modal.close();modal.remove();modal=undefined;} overlay.innerHTML='';}
function showModal(title:string, body:string, wide=false) {
  closeModal();
  overlay.innerHTML='<dialog class="modal '+(wide?'wide':'')+'" aria-labelledby="modal-title"><div class="modal-head"><h2 id="modal-title">'+esc(title)+'</h2>'+
    '<button type="button" class="icon-btn" data-action="close-modal" aria-label="닫기">'+icon('close')+'</button></div>'+body+'</dialog>';
  modal=overlay.querySelector('dialog')!;
  const openedModal=modal;
  openedModal.addEventListener('close',()=>{if (modal===openedModal && !openedModal.open) {clearInterval(timerInterval);timerStart=undefined;timerActions=0;
    ++pairTokens.before;++pairTokens.after;pairLoading.before=false;pairLoading.after=false;openedModal.remove();modal=undefined;overlay.innerHTML='';}});
  modal.showModal();
}
const modalBody=(body:string,footer='')=>'<div class="modal-body">'+body+'</div>'+(footer?'<div class="modal-foot">'+footer+'</div>':'');
const submit=(label:string)=>'<button type="submit" class="btn primary">'+esc(label)+'</button>';
const cancel=()=>button('취소','close-modal',undefined,'quiet');
const form=(name:string,body:string,foot:string)=>'<form data-form="'+name+'">'+modalBody(body,foot)+'</form>';
function modalMessage(message:string, error=false) {
  const box=modal?.querySelector<HTMLElement>('[data-modal-message]');
  if (box) {box.textContent=message;box.className='notice '+(error?'danger':'');}
  else tell(message,error);
}
const messageBox='<div data-modal-message role="status" class="modal-message"></div>';
async function loadProject(id:string) {
  recheckController?.abort();state.recheckBusy=false;
  const stored=await db.projects.get(id); if (!stored) throw Error('프로젝트를 찾지 못했습니다.');
  const b=bundleSchema.parse(stored);
  state.bundle=b; state.settings.selected=id;
  const pair=b.comparisonSelection;
  state.settings.before=pair&&b.versions.some(v=>v.id===pair.before)?pair.before:b.versions[0]?.id??'';
  state.settings.after=pair&&b.versions.some(v=>v.id===pair.after)?pair.after:b.versions[1]?.id??'';
  state.selectedFile='';state.scenarioId='';state.visualId='';state.visualResult=undefined;state.error='';state.page='project';
  state.recheck=b.reviewSelection;state.recheckAnalysis=undefined;state.analysis=undefined;
  bridge=undefined;state.bridgeConnected=false;++analysisToken;++recheckToken;++visualToken;
  closeModal(); await saveSettings(state.settings); await analyze(); render();
}
async function analyze() {
  analysisController?.abort();const controller=new AbortController();analysisController=controller;
  const token=++analysisToken; state.analysis=undefined;state.error='';state.progress=null;
  const {before,after}=currentVersions(state);
  if (!before || !after) {render();return;}
  state.progress=0; render();
  try {
    const result=await analyzeAsync(before,after,n=>{if(token===analysisToken) {
      state.progress=n; const p=app.querySelector('.progress-text'); if(p) p.textContent=n<0?'코드 구조 분석 중':'파일 비교 '+n+'%';
    }},state.bundle?.project.name,controller.signal);
    if(token!==analysisToken)return;
    state.analysis=result; state.selectedFile=result.changes[0]?.path??'';
  } catch(e) {if(token===analysisToken&&!(e instanceof DOMException&&e.name==='AbortError'))state.error=errText(e);}
  finally {if(token===analysisToken){state.progress=null;analysisController=undefined;render();}}
}
async function refreshRecheck() {
  const b=state.bundle;if(!b)return;
  recheckController?.abort();const controller=new AbortController();recheckController=controller;
  const v=b.versions;
  state.recheck??={normal:v[0]?.id??'',fault:v[1]?.id??'',fixed:v[2]?.id??''};
  const {normal,fault,fixed}=state.recheck, key=[normal,fault,fixed].join('|');
  const a=v.find(x=>x.id===normal),m=v.find(x=>x.id===fault),c=v.find(x=>x.id===fixed);
  const token=++recheckToken;state.recheckAnalysis=undefined;state.recheckBusy=!!a&&!!m&&!!c&&new Set([normal,fault,fixed]).size===3;render();
  if(!a||!m||!c||!state.recheckBusy)return;
  try {
    const [ab,bc,ac]=await Promise.all([analyzeAsync(a,m,()=>{},b.project.name,controller.signal),analyzeAsync(m,c,()=>{},b.project.name,controller.signal),analyzeAsync(a,c,()=>{},b.project.name,controller.signal)]);
    if(token!==recheckToken||state.bundle!==b)return;
    state.recheckAnalysis={key,ab,bc,ac};
  } catch(e) {if(token===recheckToken&&!(e instanceof DOMException&&e.name==='AbortError'))state.error=errText(e);}
  if(token===recheckToken){state.recheckBusy=false;recheckController=undefined;render();}
}
function projectModal() {
  const rows=state.projects.map(p=>'<div class="project-row"><button class="project-entry" data-action="select-project" data-id="'+esc(p.id)+'">'+icon('folder')+
    '<span><strong>'+esc(p.name)+'</strong><small>'+esc(date(p.updatedAt))+'</small></span></button>'+
    button('이름 변경','rename-project',undefined,'quiet','data-id="'+esc(p.id)+'"')+
    button('내보내기','export-by-id','download','quiet','data-id="'+esc(p.id)+'"')+
    button('삭제','delete-project','trash','quiet','data-id="'+esc(p.id)+'"')+'</div>').join('');
  showModal('프로젝트 관리',modalBody(rows||'<p class="muted">저장된 프로젝트가 없습니다.</p>',

    (state.bundle?button('버전 관리','manage-versions','branch'):'')+
    button('백업 복원','restore-project','upload')+button('내 프로그램 검사하기','new-project','plus','primary')));
}
function versionsModal() {
  if(!state.bundle){newProjectModal();return;}
  const rows=state.bundle.versions.map(v=>'<div class="project-row"><div class="project-entry">'+icon('branch')+'<span><strong>'+esc(v.label)+
    '</strong><small>'+esc(v.id)+' · '+v.files.length+'개 파일</small></span></div>'+
    button('이름 변경','rename-version',undefined,'quiet','data-id="'+esc(v.id)+'"')+
    button('삭제','delete-version','trash','quiet','data-id="'+esc(v.id)+'"')+'</div>').join('');
  showModal('버전 관리',modalBody(rows||'<p class="muted">등록된 버전이 없습니다.</p>',button('버전 등록','add-version','plus','primary')));
}
function renameVersion(id:string) {
  const v=state.bundle?.versions.find(v=>v.id===id);if(!v)return;
  showModal('버전 이름 변경',form('rename-version','<input type="hidden" name="id" value="'+esc(id)+'">'+
    field('버전 이름',input('label',v.label,'required maxlength="120"')),cancel()+submit('저장')));
}
function bridgeModal() {
  showModal('로컬 실행기 연결',form('bridge',field('실행기 포트 번호',input('port',String(bridge?.port??4178),'type="number" min="1024" max="65535" required'))+
    field('연결 코드',input('token','','type="password" required autocomplete="off" placeholder="로컬 실행기에 표시된 코드"'))+
    '<p><a href="'+esc(new URL('runner/patchscope-local-runner.zip',document.baseURI).href)+'" download>로컬 실행기 받기</a> · Node.js 22.18 이상이 필요합니다.</p>'+
    '<p class="muted">실행기를 내려받아 압축을 푼 폴더에서 npm ci를 실행하세요. 이어서 npx playwright install chromium으로 검사 브라우저를 준비합니다. 신뢰할 수 있는 정적 웹 프로그램에만 실행하세요. 아래 명령의 폴더를 바꿔 실행한 뒤 포트 번호와 연결 코드를 입력하세요. 브라우저가 이 기기 또는 로컬 네트워크 접근 권한을 물으면 허용하세요. 연결 코드는 이 화면에서만 유지됩니다.</p>'+
    '<pre>'+esc('npm run bridge -- --trust --before-root "이전폴더" --after-root "이후폴더" --before-id '+(state.settings.before||'이전ID')+
      ' --after-id '+(state.settings.after||'이후ID')+' --origin '+location.origin)+'</pre>'+messageBox,
    (bridge?button('연결 해제','disconnect-bridge','close','quiet'):'')+cancel()+submit('연결 확인')));
}
async function bridgeRequest(route:string, method='GET', body?:unknown, connection=bridge) {
  if(!connection)throw Error('로컬 실행기를 먼저 연결하세요.');
  let r:Response;
  try {r=await fetch('http://127.0.0.1:'+connection.port+route,{method,headers:{'Content-Type':'application/json','X-PatchScope-Token':connection.token},
    ...(body?{body:JSON.stringify(body)}:{})});}
  catch {throw Error('로컬 실행기에 연결하지 못했습니다. 실행기가 켜져 있는지, 포트 번호와 사이트 주소가 맞는지 확인해 주세요. 브라우저의 로컬 네트워크 접근 권한도 확인해 주세요.');}
  const json=await r.json();if(!r.ok)throw Error(json.error||'실행기 응답 오류');return json;
}
async function runBridge(repeat=1) {
  const b=state.bundle,{before,after}=currentVersions(state);
  if(!b||!before||!after||!b.scenarios.length)throw Error('프로젝트와 두 버전, 검사할 동작을 먼저 등록해 주세요.');
  if(!bridge || ![before.id,after.id].every(id=>bridge!.versions.includes(id)))throw Error('실행기에 연결한 버전이 현재 선택한 버전과 다릅니다. 실행기 연결 안내에서 버전 값을 확인해 주세요.');
  if(bridgeRunning)return;bridgeRunning=true;
  try {
    for(const v of [before,after]) {
      state.busy=v.label+' 버전의 브라우저 테스트 실행 중';render();
      const run=runResultSchema.parse(await bridgeRequest('/run','POST',{versionId:v.id,scenarios:b.scenarios,repetitions:repeat}));
      if(b.runs.length>=100)throw Error('실행 이력은 100개까지 저장합니다.');
      b.runs.push(run);await saveProject(b);
    }
    tell('두 버전의 테스트 결과를 저장했습니다.');
  } finally {bridgeRunning=false;state.busy='';await listProjects();render();}
}
function newProjectModal() {
  showModal('새 프로젝트',form('new-project',field('프로젝트 이름',input('name','','required maxlength="120" autofocus placeholder="예: 물병 퀴즈 웹앱"'))+
    '<p class="muted">등록 후 업데이트 이전과 이후 버전을 추가합니다.</p>',cancel()+submit('프로젝트 생성')));
}
function pairArea(side:PairSide,method:string) {
  ++pairTokens[side];
  pairLoading[side]=false;
  const area=modal?.querySelector<HTMLElement>('[data-pair-area="'+side+'"]');if(!area)return;
  delete pairStaged[side];
  if(method==='paste')area.innerHTML=field('상대 파일 경로',input('paste-path-'+side,'','placeholder="src/app.js"'))+
    field('소스코드','<textarea name="paste-text-'+side+'" rows="7" placeholder="소스코드를 붙여넣으세요."></textarea>')+
    button('붙여넣은 코드 불러오기','pair-paste-load','code','secondary','data-side="'+side+'"');
  else if(method==='github')area.innerHTML=field('공개 GitHub 저장소',input('repo-'+side,'','type="url" placeholder="https://github.com/소유자/저장소"'))+
    field('브랜치·태그·커밋',input('ref-'+side,'','placeholder="비우면 기본 브랜치"'))+button('공개 저장소 불러오기','pair-github-load','download','secondary','data-side="'+side+'"');
  else area.innerHTML='<div class="dropzone" data-pair-drop="'+side+'"><span>파일을 고르거나 이곳에 끌어 놓으세요.</span><label class="btn secondary">'+
    (method==='folder'?'폴더 선택':'파일 선택')+'<input class="sr-only" type="file" data-pair-file="'+side+'" '+
    (method==='folder'?'webkitdirectory multiple':method==='files'?'multiple':'accept=".zip,application/zip"')+'></label></div>';
  updatePairStatus(side,'아직 불러온 파일이 없습니다.');
}
function updatePairStatus(side:PairSide,message:string) {
  const status=modal?.querySelector<HTMLElement>('[data-pair-status="'+side+'"]');if(status)status.textContent=message;
  const submit=modal?.querySelector<HTMLButtonElement>('[data-form="pair"] button[type="submit"]');
  if(submit)submit.disabled=!(pairStaged.before&&pairStaged.after);
  const swap=modal?.querySelector<HTMLButtonElement>('[data-action="pair-swap"]');
  if(swap)swap.disabled=!(pairStaged.before&&pairStaged.after);
  const cancel=modal?.querySelector<HTMLButtonElement>('[data-action="pair-cancel"][data-side="'+side+'"]');
  if(cancel)cancel.disabled=!pairStaged[side]&&!pairLoading[side];
  const note=modal?.querySelector<HTMLElement>('[data-pair-note]');
  if(note) {
    const a=pairStaged.before?.files,b=pairStaged.after?.files;
    const same=!!a&&!!b&&a.length===b.length&&a.every(f=>b.some(g=>g.path===f.path&&g.hash===f.hash));
    note.textContent=same?'두 버전의 파일 내용이 같습니다. 의도한 버전인지 확인하세요.':'';
  }
}
function pairDescription(files:Version['files'],origin:string,inventory?:ImportInventory) {
  const bytes=files.reduce((n,f)=>n+f.bytes,0), info=projectInfo(files);
  const size=bytes>=1048576?(bytes/1048576).toFixed(1)+' MiB':Math.max(1,Math.ceil(bytes/1024))+' KiB';
  return origin+' · '+files.length+'개 파일 · '+size+' · '+(info.languages.map(([l,n])=>l+' '+n).slice(0,4).join(', ')||'언어 확인 필요')+
    ' · 원문 분석 가능 '+(files.length-info.unreadable)+'개 · 제외 '+(inventory?.excluded.length??0)+'개'+
    (info.entries.length?' · 시작 파일 '+info.entries[0]:'');
}
function pairModal() {
  pairStaged={};++pairTokens.before;++pairTokens.after;
  const sides=(['before','after'] as const).map((side,i)=>'<section class="easy-panel"><h2>'+(i?'수정 후 프로그램':'수정 전 프로그램')+
    '</h2><p>'+(i?'새롭게 수정한 파일을 넣어주세요.':'업데이트하기 전의 파일을 넣어주세요.')+'</p>'+
    field('파일 가져오기',select('method-'+side,'zip',[['zip','ZIP 파일'],['folder','폴더 선택'],['files','개별 파일'],['github','공개 GitHub 저장소'],['paste','소스코드 붙여넣기']],'data-pair-method="'+side+'"'))+
    '<div data-pair-area="'+side+'"></div><p data-pair-status="'+side+'" role="status">아직 불러온 파일이 없습니다.</p>'+
    button('불러오기 취소','pair-cancel','close','quiet','data-side="'+side+'" disabled')+'</section>').join('');
  showModal('내 프로그램 검사하기',form('pair',field('프로그램 이름',input('name','','required maxlength="120" placeholder="예: 나의 퀴즈 앱"'))+
    '<div class="preview-grid">'+sides+'</div><div class="inline-actions">'+button('수정 전후 바꾸기','pair-swap','refresh','secondary','disabled')+'</div><p data-pair-note role="status" class="notice warn"></p>'+messageBox,cancel()+'<button class="btn primary" type="submit" disabled>변경된 부분 확인하기</button>'),true);
  pairArea('before','zip');pairArea('after','zip');
}
async function stagePair(side:PairSide,files:File[],method:string) {
  if(!files.length)return;const token=++pairTokens[side];pairLoading[side]=true;delete pairStaged[side];updatePairStatus(side,'파일을 읽는 중입니다.');
  try {
    const patterns=parseExcludes(state.settings.excludePatterns);
    let inventory:ImportInventory|undefined;const audit=(v:ImportInventory)=>{inventory=v;};
    const source=method==='zip'?await importZip(files[0],state.settings.includeGenerated,()=>{},patterns,audit):await importFiles(files,state.settings.includeGenerated,()=>{},patterns,audit);
    if(token!==pairTokens[side])return;
    if(!source.some(f=>f.text!==undefined))throw Error('확인 가능한 소스 파일이 없습니다. HTML, CSS, JavaScript 등이 포함된 파일을 선택하세요.');
    const origin=method==='zip'?'ZIP · '+files[0].name:method==='folder'?'폴더':'개별 파일';pairStaged[side]={files:source,inventory,origin};
    pairLoading[side]=false;updatePairStatus(side,pairDescription(source,origin,inventory));
  } catch(e){if(token===pairTokens[side]){pairLoading[side]=false;updatePairStatus(side,'불러오지 못했습니다. '+errText(e));}}
}
async function stagePairGithub(side:PairSide) {
  const form=modal?.querySelector('form');if(!form)return;const fd=new FormData(form);
  const token=++pairTokens[side];
  pairLoading[side]=true;
  const repo=String(fd.get('repo-'+side)??'').trim(),ref=String(fd.get('ref-'+side)??'').trim();
  delete pairStaged[side];updatePairStatus(side,'공개 저장소를 읽는 중입니다.');
  try {let inventory:ImportInventory|undefined;const refs=await githubRefs(repo),files=await importGithub(repo,ref||refs.defaultBranch,state.settings.includeGenerated,()=>{},parseExcludes(state.settings.excludePatterns),v=>{inventory=v;});
    if(token!==pairTokens[side])return;
    if(!files.some(f=>f.text!==undefined))throw Error('확인 가능한 소스 파일이 없습니다.');
    const origin='GitHub · '+repo+' @ '+(ref||refs.defaultBranch);pairStaged[side]={files,inventory,origin};pairLoading[side]=false;
    updatePairStatus(side,pairDescription(files,origin,inventory));
  }catch(e){if(token===pairTokens[side]){pairLoading[side]=false;updatePairStatus(side,'불러오지 못했습니다. '+errText(e));}}
}
async function pastedFile(path:string,text:string) {
  if(!safePath(path)||excluded(path)||!text.trim())throw Error('상대 파일 경로와 소스코드를 입력하세요.');
  const data=new TextEncoder().encode(text);if(data.length>LIMITS.text)throw Error('소스코드는 2 MiB 이하여야 합니다.');
  const f=await makeFile(path,data);f.text=text;return f;
}
async function stagePairPaste(side:PairSide) {
  const form=modal?.querySelector('form');if(!form)return;const fd=new FormData(form);const token=++pairTokens[side];delete pairStaged[side];
  try {const f=await pastedFile(String(fd.get('paste-path-'+side)??'').trim(),String(fd.get('paste-text-'+side)??''));
    if(token!==pairTokens[side])return;
    pairStaged[side]={files:[f],origin:'직접 붙여넣기',inventory:{total:1,excluded:[]}};
    updatePairStatus(side,f.path+' · 소스 1개');}
  catch(e){if(token===pairTokens[side])updatePairStatus(side,errText(e));}
}
async function savePair(name:string) {
  if(!pairStaged.before||!pairStaged.after)throw Error('수정 전과 수정 후 파일을 모두 불러오세요.');
  const b=newBundle(name);for(const side of ['before','after'] as const) {
    const p=pairStaged[side]!;b.versions.push({id:uid(),label:side==='before'?'수정 전':'수정 후',createdAt:now(),...p});
  }
  await saveProject(b);await listProjects();state.bundle=b;state.settings.selected=b.project.id;state.settings.before=b.versions[0].id;
  state.settings.after=b.versions[1].id;state.recheck=undefined;state.page='overview';await saveSettings(state.settings);closeModal();await analyze();
  if(state.analysis)tell('두 버전의 변경 내용을 확인했습니다. 기능 검사는 아직 실행하지 않았습니다.');
}
function versionModal() {
  if (!state.bundle) {newProjectModal();return;}
  stagedFiles=undefined;stagedOrigin='';refs=undefined;
  showModal('버전 등록',form('version',
    field('버전 이름',input('label','','required maxlength="120" placeholder="예: v1.2.0"'))+
    field('가져올 방식',select('method','folder',[['folder','프로젝트 폴더'],['zip','ZIP 파일'],['files','개별 파일'],['github','공개 GitHub 저장소'],['paste','소스코드 붙여넣기']],'data-change="import-method"'))+
    '<div data-import-area><div class="dropzone" data-drop="source">'+icon('upload',23)+'<span>폴더를 선택하거나 파일을 끌어 놓으세요.</span>'+
    '<label class="btn secondary">폴더 선택<input class="sr-only" type="file" name="source" webkitdirectory multiple data-input="source"></label></div></div>'+
    '<div data-staged></div>'+messageBox,cancel()+'<button class="btn primary" type="submit" data-version-save disabled>버전 저장</button>'),true);
}
function versionReady(ready:boolean) {
  const save=modal?.querySelector<HTMLButtonElement>('[data-version-save]');if(save)save.disabled=!ready;
}
function importArea(method:string) {
  const area=modal?.querySelector<HTMLElement>('[data-import-area]'); if(!area)return;
  stagedFiles=undefined;stagedOrigin='';stagedInventory=undefined;refs=undefined;versionReady(false);
  const staged=modal?.querySelector('[data-staged]');if(staged)staged.innerHTML='';
  if(method==='paste') area.innerHTML=field('상대 파일 경로',input('paste-path','','placeholder="src/app.js"'))+
    field('소스코드','<textarea name="paste-text" rows="7"></textarea>')+button('코드 불러오기','version-paste-load','code');
  else if(method==='github') area.innerHTML=field('저장소 URL',input('repo','','type="url" placeholder="https://github.com/owner/repo"'))+
    button('버전 목록 조회','github-refs','branch')+'<div data-refs></div>';
  else {
    const attr=method==='folder'?'webkitdirectory multiple':method==='files'?'multiple':'accept=".zip,application/zip"';
    area.innerHTML='<div class="dropzone" data-drop="source">'+icon('upload',23)+'<span>파일을 선택하거나 끌어 놓으세요.</span><label class="btn secondary">'+
      (method==='folder'?'폴더 선택':'파일 선택')+'<input class="sr-only" type="file" '+attr+' data-input="source"></label></div>';
  }
}
async function stageSource(files:File[], method:string) {
  if (!files.length)return;
  stagedFiles=undefined;versionReady(false);modalMessage('파일을 읽는 중입니다.');
  try {
    const progress=(n:number)=>modalMessage(n+'개 파일 처리 중');
    const patterns=parseExcludes(state.settings.excludePatterns);
    stagedInventory=undefined;const audit=(v:ImportInventory)=>{stagedInventory=v;};
    stagedFiles=method==='zip'?await importZip(files[0],state.settings.includeGenerated,progress,patterns,audit):await importFiles(files,state.settings.includeGenerated,progress,patterns,audit);
    if(!stagedFiles.some(f=>f.text!==undefined)){stagedFiles=undefined;throw Error('읽을 수 있는 소스가 없습니다. EXE·APK 대신 소스 파일을 선택하세요.');}
    stagedOrigin=method==='zip'?'ZIP · '+files[0].name:method==='folder'?'폴더 · '+(files[0].webkitRelativePath.split('/')[0]||'선택 폴더'):'개별 파일';
    showStaged();
  } catch(e) {modalMessage(errText(e),true);}
}
function showStaged() {
  if(!stagedFiles)return;
  versionReady(true);
  const info=projectInfo(stagedFiles), box=modal?.querySelector<HTMLElement>('[data-staged]');
  if(box)box.innerHTML='<div class="import-summary"><strong>'+icon('check',16)+' '+stagedFiles.length+'개 파일 준비</strong><p>'+
    esc(info.languages.slice(0,5).map(([l,n])=>l+' '+n).join(' · '))+'</p><small>진입점 '+esc(info.entries.slice(0,4).join(', ')||'확인되지 않음')+
    ' · 의존성 '+info.dependencies.length+'개'+(info.name?' · '+esc(info.name)+' '+esc(info.version):'')+
    ' · 원문 확인 불가 '+info.unreadable+'개</small><p>등록 후 언어별 구문과 화면 연결을 분석합니다. 미지원 텍스트는 줄 단위로 비교합니다.</p></div>';
  modalMessage('버전 이름을 확인하고 저장하세요.');
}
async function lookupGithub() {
  const repo=String(new FormData(modal!.querySelector('form')!).get('repo')??'').trim();
  modalMessage('GitHub 버전 목록을 조회합니다.');
  try {
    refs=await githubRefs(repo);
    const box=modal!.querySelector<HTMLElement>('[data-refs]')!;
    const options:[string,string][]=[[refs.defaultBranch,'기본 브랜치 · '+refs.defaultBranch],...refs.tags.map(t=>[t,'태그 · '+t] as [string,string]),
      ...refs.commits.map(c=>[c.id,'커밋 · '+c.id.slice(0,7)+' '+c.label] as [string,string])];
    box.innerHTML=field('버전 또는 커밋',select('ref',options[0][0],options))+button('선택 버전 읽기','github-load','download');
    modalMessage('공개 저장소의 최근 커밋과 태그를 불러왔습니다.');
  }catch(e){modalMessage(errText(e),true);}
}
async function loadGithub() {
  const fd=new FormData(modal!.querySelector('form')!), repo=String(fd.get('repo')??''), ref=String(fd.get('ref')??'');
  stagedFiles=undefined;versionReady(false);modalMessage('공개 파일을 읽는 중입니다.');
  try {stagedInventory=undefined;stagedFiles=await importGithub(repo,ref,state.settings.includeGenerated,n=>modalMessage(n+'개 파일 처리 중'),parseExcludes(state.settings.excludePatterns),v=>{stagedInventory=v;});
    if(!stagedFiles.some(f=>f.text!==undefined)){stagedFiles=undefined;throw Error('읽을 수 있는 소스가 없습니다.');}
    stagedOrigin='GitHub · '+repo+' @ '+ref;showStaged();}
  catch(e){modalMessage(errText(e),true);}
}
async function exampleModal() {
  showModal('시험 프로젝트',modalBody('<p>시험용 복사본과 실제 실행 결과를 작업 공간에 불러옵니다.</p><div data-catalog>목록을 읽는 중입니다.</div>'));
  try {
    if(!catalog) {const r=await fetch(new URL('examples/catalog.json',document.baseURI));if(!r.ok)throw Error('시험 목록을 읽지 못했습니다.');catalog=await r.json();}
    const box=modal!.querySelector<HTMLElement>('[data-catalog]')!;
    box.innerHTML=catalog!.filter(c=>c.id==='onbit').map(c=>'<button class="catalog-row" data-action="load-example" data-id="'+esc(c.id)+'">'+icon('folder')+
      '<span><strong>'+esc(c.name)+'</strong><small>'+esc(c.description)+'</small></span>'+icon('arrow')+'</button>').join('');
  }catch(e){modalMessage(errText(e),true);}
}
async function loadExample(id:string) {
  const c=catalog?.find(x=>x.id===id);if(!c)return;
  closeModal();state.busy='시험 프로젝트 파일을 읽는 중';render();
  try {
    const b=newBundle(c.name);
    for(const ver of c.versions) {
      const files:Version['files']=[];
      let i=0;
      async function worker() {
        while(i<c!.files[ver].length) {
          const f=c!.files[ver][i++];
          if(isText(f.path)) {
            const r=await fetch(new URL('examples/'+id+'/'+ver+'/'+f.path.split('/').map(encodeURIComponent).join('/'),document.baseURI));
            if(!r.ok)throw Error('시험 파일 읽기 실패 · '+f.path);
            const parsed=await makeFile(f.path,new Uint8Array(await r.arrayBuffer()));
            if(parsed.hash!==f.hash)throw Error('시험 파일 무결성 불일치 · '+f.path);
            files.push(parsed);
          } else files.push({...f});
        }
      }
      await Promise.all(Array.from({length:4},worker));
      b.versions.push({id:uid(),label:(ver==='before'?'기준 · before':ver==='fault'?'시험 변경 · fault':id==='quiz'?'기준 · after':'시험 변경 · after'),
        createdAt:now(),origin:'시험 프로젝트 · '+id,files:files.sort((a,b)=>a.path.localeCompare(b.path))});
    }
    b.scenarios=c.scenarios.map(x=>scenarioSchema.parse(x));
    for(const [index,ver] of c.versions.entries()) {
      try {
        const r=await fetch(new URL('examples/'+id+'/'+ver+'-result.json',document.baseURI));
        if(r.ok) {const run=runResultSchema.parse(await r.json());run.versionId=b.versions[index].id;b.runs.push(run);}
      }catch{/* source remains usable without bundled results */}
    }
    await saveProject(b);await listProjects();state.bundle=b;state.settings.selected=b.project.id;
    state.settings.before=b.versions[0].id;state.settings.after=b.versions[1].id;
    state.page='overview';state.source='synthetic';await saveSettings(state.settings);
    await analyze();tell('시험 프로젝트를 불러왔습니다.');
  } finally {state.busy='';render();}
}
type ExperienceMode='selected'|'default'|'full';
async function openExperience(id:ExampleId,mode:ExperienceMode='default',choices:[ExampleVersion,ExampleVersion]=['before','fault']) {
  exampleInfo(id);
  if(mode==='selected'&&choices[0]===choices[1]){modalMessage('서로 다른 두 버전을 선택하세요.',true);return;}
  const savedExamples=(await db.projects.toArray()).filter(b=>b?.project?.exampleId===id).sort((a,b)=>b.project.updatedAt.localeCompare(a.project.updatedAt));
  const candidates=savedExamples.filter(b=>b.project.exampleRevision===EXAMPLE_REVISION);
  let found=false;
  for(const candidate of candidates) {
    const parsed=bundleSchema.safeParse(candidate);
    if(!parsed.success||!await isCurrentExample(parsed.data))continue;
    if(state.bundle?.project.id!==candidate.project.id)await loadProject(candidate.project.id);
    else closeModal();
    found=true;break;
  }
  if(!found) {
    closeModal();state.busy='예시 파일과 검사 결과를 불러오는 중';render();
    try {
      const b=await loadExperience(id);await saveProject(b);await listProjects();state.bundle=b;state.settings.selected=b.project.id;
    } finally {state.busy='';}
  }
  const b=state.bundle!;const versions=versionsFor(id);
  const version=(v:ExampleVersion)=>b.versions[versions.indexOf(v)]?.id??'';
  const pair=mode==='selected'?{before:version(choices[0]),after:version(choices[1])}:{before:version('before'),after:version('fault')};
  if(!pair.before||!pair.after||!b.runs.some(r=>r.versionId===pair.before)||!b.runs.some(r=>r.versionId===pair.after)){
    tell('선택한 두 버전의 검사 기록이 없습니다.',true);return;
  }
  state.settings.before=pair.before;state.settings.after=pair.after;b.comparisonSelection=pair;
  if(id==='onbit'&&(mode==='full'||choices.some(v=>v==='partial'||v==='fixed'))) {
    const selected=choices.find(v=>v==='partial'||v==='fixed')??'fixed';
    b.reviewSelection={normal:version('before'),fault:version('fault'),fixed:version(selected)};
    state.recheck=b.reviewSelection;
  } else {state.recheck=b.reviewSelection;}
  state.page=mode==='full'?'recheck':'overview';
  await saveProject(b);await saveSettings(state.settings);await listProjects();await analyze();
  if(mode==='full')await refreshRecheck();
  tell('선택한 버전과 저장된 검사 결과를 불러왔습니다.');
}
function manualIssueModal(id='') {
  const b=state.bundle,{before,after}=currentVersions(state);
  if(!b||!before||!after){tell('수정 전후 버전을 먼저 등록하세요.',true);return;}
  const saved=b.manualIssues.find(x=>x.id===id);
  const features=reviewsFor(b,before.id,after.id,state.analysis?.universal).filter(f=>!f.excluded);
  const area=(name:string,value:string|undefined,placeholder:string,max=500,required=false)=>'<textarea name="'+name+'" maxlength="'+max+'" '+(required?'required ':'')+
    'placeholder="'+esc(placeholder)+'">'+esc(value??'')+'</textarea>';
  showModal('어떤 문제가 발생했나요?',form('manual-issue',
    '<p>직접 확인한 현상을 기록합니다. 코드에서 관련 변경 줄을 찾아 보여 주며 실제 동작은 자동으로 검증하지 않습니다.</p>'+
    '<input type="hidden" name="id" value="'+esc(saved?.id??'')+'">'+
    field('분석한 기능에서 선택',select('feature-choice',saved?.featureId??'',[['','직접 입력'],...features.map(f=>[f.id,f.name] as [string,string])],'data-feature-choice'))+
    field('문제가 발생한 기능',input('feature',saved?.feature??'','required maxlength="120" placeholder="기능 이름"'))+
    field('문제가 발생한 화면이나 버튼',input('part',saved?.part??'','required maxlength="120" placeholder="화면 또는 버튼 이름"'))+
    field('이전에는 어떻게 작동했나요?',area('expected',saved?.expected,'기대하는 동작을 적어 주세요.',500,true))+
    field('지금은 어떻게 작동하나요?',area('actual',saved?.actual,'실제로 확인한 현상을 적어 주세요.',500,true))+
    field('문제 재현 순서',area('steps',saved?.steps.join('\n'),'한 줄에 한 단계씩 적어 주세요.',4000))+
    field('오류 메시지',area('errorMessage',saved?.errorMessage,'표시된 메시지가 있으면 입력하세요.',1000))+
    '<details><summary>추가로 적을 내용</summary>'+
    field('문제가 생기기 전 작업',area('afterWork',saved?.afterWork,'예: 이동 횟수 표시를 추가한 뒤부터 발생했습니다.'))+
    field('변경하지 않았으면 하는 부분',area('unchanged',saved?.unchanged,'예: 다른 놀이의 규칙과 화면'))+
    field('문제 화면 첨부','<input type="file" name="screenshot" accept="image/png,image/jpeg,image/webp">','선택 사항입니다. 화면은 로컬에 저장하며 자동으로 분석하지 않습니다.')+
    (saved?.screenshot?'<img class="issue-screenshot" alt="저장한 문제 화면" src="'+esc(saved.screenshot)+'"><label class="check-field"><input type="checkbox" name="remove-image"> 저장한 화면 삭제</label>':'')+'</details>'+
    '<p class="muted">비교 버전 · '+esc(before.label)+' → '+esc(after.label)+'</p>'+messageBox,
    cancel()+submit(saved?'문제 수정 저장':'관련 변경 코드 찾기')),true);
}
function captureFeatures() {
  const b=state.bundle,{before,after}=currentVersions(state),form=app.querySelector<HTMLFormElement>('[data-form="repair-plan"]');
  if(!b||!before||!after||!form||!state.analysis?.universal)return;
  const fd=new FormData(form), list=reviewsFor(b,before.id,after.id,state.analysis.universal).map(f=>({
    ...f,role:(String(fd.get('feature-role:'+f.id)??f.role)) as typeof f.role,
    confirmed:f.confirmed||String(fd.get('feature-role:'+f.id)??'none')!=='none'
  }));
  b.featureReviews[pairKey(before.id,after.id)]=list;
}
function featureModal(id='') {
  const b=state.bundle,{before,after}=currentVersions(state);if(!b||!before||!after)return;
  captureFeatures();const list=reviewsFor(b,before.id,after.id,state.analysis?.universal), f=list.find(x=>x.id===id);
  showModal(f?'기능 후보 수정':'기능 직접 추가',form('feature-edit','<input type="hidden" name="id" value="'+esc(f?.id??'')+'">'+
    field('기능 이름',input('name',f?.name??'','required maxlength="120"'))+
    field('기능 설명','<textarea name="description" maxlength="500">'+esc(f?.description??'')+'</textarea>')+
    field('분류',select('category',f?.category??'review',Object.entries(featureLabels)))+messageBox,cancel()+submit('저장')));
}
function featureCode(id:string) {
  const {before,after}=currentVersions(state), c=state.analysis?.universal?.features.find(f=>f.id===id);
  if(!before||!after||!c)return;
  const side=(v:Version,locs:typeof c.before,label:string)=>'<h3>'+label+'</h3>'+
    (locs.length?locs.slice(0,8).map(l=>{const text=v.files.find(f=>f.path===l.path)?.text??'';
      const start=Math.max(0,l.line-2), lines=text.split('\n').slice(start,Math.min(l.endLine+1,start+18));
      return '<p><strong>'+esc(l.path)+':'+l.line+'</strong> · '+esc(l.symbol??l.kind)+'</p><pre>'+esc(redact(lines.map((s,i)=>(start+i+1)+'  '+s).join('\n')))+'</pre>';
    }).join(''):'<p>이 버전에서 연결 근거를 찾지 못했습니다.</p>');
  showModal('기능 관련 코드',modalBody('<p>'+esc(c.name)+' · '+esc(c.confidence)+'</p>'+side(before,c.before,'수정 전')+
    side(after,c.after,'수정 후'),button('닫기','close-modal',undefined,'primary')),true);
}
function featureCheckModal(id:string) {
  const b=state.bundle,{before,after}=currentVersions(state);if(!b||!before||!after)return;
  captureFeatures();const f=reviewsFor(b,before.id,after.id,state.analysis?.universal).find(x=>x.id===id);if(!f)return;
  const versions=b.versions.filter(v=>v.id===before.id||v.id===after.id||v.id===state.recheck?.fixed||b.versions.indexOf(v)>1);
  showModal('기능 직접 검사 기록',form('feature-check','<input type="hidden" name="id" value="'+esc(id)+'"><p>'+esc(f.name)+'</p>'+
    field('확인한 버전',select('version',after.id,versions.map(v=>[v.id,v.label])))+
    field('직접 확인한 결과',select('result','unknown',[['unknown','판단하지 못함'],['pass','정상 작동 확인'],['fail','문제 발생 확인'],['absent','해당 버전에 없음'],['unsupported','검사 방식 미지원']]))+
    field('확인한 동작과 결과','<textarea name="note" maxlength="1000" required></textarea>')+
    '<p class="muted">직접 확인한 결과로 저장합니다. 코드 분석 결과와 구분됩니다.</p>'+messageBox,cancel()+submit('검사 기록 저장')));
}
function experienceChooser(downloads=false) {
  showModal(downloads?'예시 파일 받기':'예시로 체험하기',modalBody('<div class="download-list">'+experiences.filter(x=>x.id==='onbit').map(x=>
    button(x.name,downloads?'download-example':'preview-example',downloads?'download':'play','secondary','data-id="'+x.id+'"')).join(' ')+'</div>'));
}
function downloadExample(id:string) {
  if(!id){experienceChooser(true);return;}
  const x=exampleInfo(id);
  const links=[...versionsFor(id).map(v=>[v+'.zip',exampleLabel(id,v)+' 프로그램 ZIP']),['scenarios.json','검사할 동작 정보'],['expected.json','예상 검사 결과'],['guide.md','사용 안내'],
    ['before-result.json','수정 전 실제 검사 결과'],['fault-result.json','오류 포함 버전 실제 검사 결과'],['fixed-result.json','수정 완료 실제 검사 결과']];
  showModal(x.name+' 예시 파일',modalBody('<p>'+esc(x.focus)+'</p><div class="download-list">'+links.map(([f,label])=>
    '<a href="'+esc(experienceUrl(x.id,f))+'" download="'+esc(x.name+'_'+label.replaceAll(' ','_')+('.'+f.split('.').at(-1)))+'"><span>'+esc(label)+'</span>'+icon('download')+'</a>').join('')+
    '</div><p class="muted">ZIP은 버전 등록에서 선택하세요. 검사 결과는 기능 검사의 저장된 검사 결과 불러오기로 연결합니다.</p>'));
}
async function refreshPreview(side:number) {
  if(!previewId||!modal)return;
  const d=modal, frame=d.querySelector<HTMLIFrameElement>('[data-preview-frame="'+side+'"]');if(!frame)return;
  const token=uid();frame.dataset.token=token;
  const pane=frame.closest('.guide-pane');pane?.classList.add('is-loading');
  frame.onload=()=>{if(frame.dataset.token===token)pane?.classList.remove('is-loading');};
  try {const html=await previewHtml(previewId,previewChoices[side],token);if(frame.isConnected&&frame.dataset.token===token)frame.srcdoc=guide?html.replace('</head>','<style> .header{min-height:48px!important;padding:6px 14px!important} .header nav,.footer,.pagehead,.game-library,.feature-note{display:none!important} #main{padding:10px 12px!important;margin:0!important;max-width:none!important} .game-shell{gap:0!important} .play-feature{display:grid!important;grid-template-columns:100px minmax(0,1fr)!important;min-height:0!important;padding:12px!important;gap:12px!important;align-items:start!important} .feature-visual{min-height:0!important;height:88px!important} .feature-visual svg{width:100%!important;height:100%!important} .feature-copy h2{font-size:1.25rem!important} .feature-copy p{font-size:.9rem!important} .feature-actions{display:flex!important;flex-wrap:wrap!important;gap:7px!important;margin-top:8px!important} .play-board{padding:12px!important} .controlbar{display:flex!important;flex-wrap:wrap!important} @media(max-width:360px){.play-feature{grid-template-columns:1fr!important}.feature-visual{display:none!important}} </style></head>'):html;}
  catch(e){pane?.classList.remove('is-loading');modalMessage(errText(e),true);}
}
function updateGuide() {
  if(!guide||!modal)return;
  const message=modal.querySelector<HTMLElement>('[data-guide-status]'),next=modal.querySelector<HTMLButtonElement>('[data-action="guide-next"]');
  const started=guide.started.size, stopped=guide.stopped.size;
  if(message)message.textContent=started<2?'두 화면에서 시작하기를 눌러 보세요. ('+started+'/2)':
    stopped<2?'이제 양쪽에서 그만하기를 눌러 보세요. ('+stopped+'/2)':
    '아래의 ‘문제 확인하기’를 누르면 확인한 문제를 입력할 수 있습니다.';
  if(next)next.disabled=stopped<2;
}
async function guidedExperience() {
  previewId='onbit';previewChoices=['before','fault'];
  const panes=[0,1].map(side=>'<section class="guide-pane"><div class="guide-pane-head"><span class="guide-version">'+(side===0?'A':'B')+
    '</span><div><strong>'+(side===0?'기존 프로그램':'업데이트한 프로그램')+'</strong><small>'+(side===0?'수정 전':'새 기능을 추가한 뒤')+'</small></div></div>'+
    '<iframe title="Memora '+(side===0?'기존 프로그램':'업데이트한 프로그램')+'" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" data-preview-frame="'+side+'"></iframe></section>').join('');
  showModal('Memora 비교 체험',modalBody('<p class="guide-intro">물병 정렬에 기능을 추가한 뒤 그만하기가 작동하지 않는 상황을 준비했습니다. 두 화면에서 같은 버튼을 눌러 보세요.</p>'+
    '<div class="guide-instruction" role="status"><span>'+icon('play',18)+'</span><strong data-guide-status>두 화면에서 시작하기를 눌러 보세요.</strong></div>'+
    '<div class="guide-grid">'+panes+'</div><details class="product-details"><summary>Memora 시험용 파일</summary><div class="download-list">'+
      [['before.zip','A · 기존 프로그램'],['fault.zip','B · 업데이트한 프로그램'],['partial.zip','C-1 · 일부 기능 누락'],['fixed.zip','C-2 · 수정 완료'],
       ['scenarios.json','검사할 동작'],['expected.json','기대 결과'],['guide.md','사용 안내']].map(([file,label])=>
        '<a href="'+esc(experienceUrl('onbit',file))+'" download><span>'+esc(label)+'</span>'+icon('download')+'</a>').join('')+
      '</div></details><p class="muted">직접 조작한 내용은 이 체험의 진행 안내에만 사용됩니다.</p>',
    button('다시 시작','guide-restart','refresh','quiet')+button('안내 건너뛰기','guide-skip','arrow','secondary')+
    '<button type="button" class="btn primary" data-action="guide-next" disabled>문제 확인하기</button>'),true);
  modal?.classList.add('guided-modal');guide={started:new Set(),stopped:new Set()};
  await Promise.all([refreshPreview(0),refreshPreview(1)]);
}
async function guideProblem() {
  await openExperience('onbit');
  manualIssueModal();
  const form=modal?.querySelector<HTMLFormElement>('[data-form="manual-issue"]');if(!form)return;
  const values:Record<string,string>={feature:'물병 정렬',part:'그만하기 버튼',expected:'그만하기를 누르면 시작 화면으로 돌아갑니다.',
    actual:'그만하기를 눌러도 게임 화면에 그대로 남습니다.',steps:'물병 정렬에서 시작하기를 누릅니다.'+String.fromCharCode(10)+'그만하기를 누릅니다.'};
  for(const [key,value] of Object.entries(values)){
    const el=form.elements.namedItem(key);if(el instanceof HTMLInputElement||el instanceof HTMLTextAreaElement)el.value=value;
  }
  const detail=form.querySelector('p');if(detail)detail.textContent='체험용 문제 내용을 채웠습니다. 직접 확인한 현상에 맞게 수정한 뒤 저장하세요.';
}
async function previewExample(id:string) {
  const item=exampleInfo(id);previewId=item.id;previewChoices=['before','fault'];
  const panes=[0,1].map(side=>'<section class="preview-pane"><div class="preview-head"><strong>'+ (side===0?'왼쪽':'오른쪽')+'</strong>'+
    select('preview-'+side,previewChoices[side],versionsFor(item.id).map(v=>[v,exampleLabel(item.id,v)]),'data-preview-version="'+side+'"')+'</div>'+
    '<iframe title="'+esc(item.name)+' '+(side===0?'왼쪽':'오른쪽')+' 직접 체험" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" data-preview-frame="'+side+'"></iframe>'+
    '<div class="preview-head">'+button('이 화면 동작 기록','start-record','play','quiet','data-side="'+side+'"')+'</div></section>').join('');
  showModal(item.name+' 직접 체험',modalBody('<p>'+esc(item.focus)+'</p><p class="muted">'+(item.id==='onbit'?'기능 차이를 보여 주기 위해 만든 독립 시험용 사본입니다. ':'')+'두 화면을 직접 조작해 보세요. 아래 검사 결과는 별도 자동 실행으로 저장된 자료입니다.</p>'+
    '<div class="preview-grid">'+panes+'</div><div data-record-status class="modal-message" role="status"></div>',
    button('직접 확인 결과 기록','observe-example','file','secondary')+
    button('기존·업데이트 비교','load-example-default','branch','secondary','data-id="'+item.id+'"')+
    button('수정 전후 전체 과정 확인','load-example-full','refresh','secondary','data-id="'+item.id+'"')+
    button('저장된 검사 결과 보기','load-experience','arrow','primary','data-id="'+item.id+'"')),true);
  modal?.classList.add('preview-modal');
  await Promise.all([refreshPreview(0),refreshPreview(1)]);
}
function observationModal() {
  if(!state.bundle)return;
  const b=state.bundle;
  showModal('직접 확인 결과 기록',form('observation',
    field('확인한 버전',select('version',state.settings.after,b.versions.map(v=>[v.id,v.label])) )+
    field('확인한 기능',select('scenario',b.scenarios[0]?.id??'',b.scenarios.map(s=>[s.id,s.name])))+
    field('직접 확인한 결과',select('result','unknown',[['pass','정상 작동'],['fail','작동하지 않음'],['unknown','판단하지 못함']]))+
    field('확인 내용','<textarea name="note" maxlength="1000" placeholder="화면이 어떻게 바뀌었는지 적어 주세요."></textarea>')+
    '<p class="muted">수동 확인 기록으로 저장합니다. 자동 검사 결과는 변경하지 않습니다.</p>'+messageBox,cancel()+submit('직접 확인 저장')));
}
let pendingRequest:string[]=[];
function requestModal(keys:string[],includeCode=false,confirmed=false) {
  const b=state.bundle;if(!b)return;
  const list=issuesFor(b,state.settings.before,state.settings.after,state.analysis).filter(i=>keys.includes(i.key));
  if(!list.length){tell('수정 요청에 넣을 문제를 선택하세요.',true);return;}
  if(!confirmed&&needsKeepConfirmation(b,state.settings.before,state.settings.after,state.analysis)) {
    pendingRequest=list.map(i=>i.key);
    showModal('유지할 기능을 확인하시겠어요?',modalBody('<p>아직 수정 후에도 유지할 기능을 선택하지 않았습니다. 기존 기능이나 새롭게 추가한 기능을 선택하면 수정 요청서에 반영할 수 있습니다.</p>',
      button('유지할 기능 선택하기','open-plan','sliders','secondary')+button('현재 상태로 요청서 만들기','confirm-no-keep','copy','primary')));
    return;
  }
  requestKeys=list.map(i=>i.key);requestHistoryId='';requestPair={before:state.settings.before,after:state.settings.after};
  const text=makeFixRequest(b,state.settings.before,state.settings.after,list,includeCode,state.analysis);
  requestEditor(text,true,includeCode);
}
function requestEditor(text:string,generated:boolean,includeCode=false) {
  requestTemplate=text;
  showModal('AI 수정 요청서',modalBody('<p>내용을 확인하고 필요한 부분을 편집하세요. 요청서는 AI에 자동으로 전송되지 않습니다.</p>'+
    '<textarea class="request-text" name="request-text" aria-label="수정 요청 내용">'+esc(text)+'</textarea>'+
    '<p class="muted">공유 전에 코드와 개인정보를 확인하세요.</p>'+
    (generated?'<details class="product-details"><summary>요청서 설정</summary><div class="request-options"><label class="check-field"><input type="checkbox" data-change="request-code" '+(includeCode?'checked':'')+'> 관련 코드 발췌 포함</label>'+
      field('코드 범위',select('request-radius','2',[['2','관련 위치 주변 2줄'],['12','관련 위치 주변 12줄']],'data-change="request-radius"'))+
      button('선택한 범위로 다시 만들기','regenerate-request','refresh','secondary')+
      button('수정 조건 조정','open-plan','sliders','quiet')+'</div></details>':'')+
    '<details class="product-details"><summary>파일 및 기록 저장</summary><div class="inline-actions">'+
      button('요청서 기록 저장','store-request','clock','secondary')+button('TXT 저장','save-request-txt','download','secondary')+
      button('Markdown 저장','save-request-md','download','secondary')+'</div></details>'+
    '<div data-modal-message role="status"></div>',
    button('닫기','close-modal',undefined,'quiet')+button('요청서 복사','copy-request','copy','primary')),true);
}
function regenerateRequest(force=false) {
  const b=state.bundle, el=modal?.querySelector<HTMLTextAreaElement>('[name="request-text"]');if(!b||!el||!requestKeys.length)return;
  if(el.value!==requestTemplate&&!force){modalMessage('편집한 내용이 있습니다. 다시 만들기를 누르면 현재 편집 내용이 바뀝니다.',true);return;}
  if(el.value!==requestTemplate&&force&&!window.confirm('현재 편집 내용을 새 요청서로 바꿀까요?'))return;
  const list=issuesFor(b,state.settings.before,state.settings.after,state.analysis).filter(i=>requestKeys.includes(i.key));
  const code=!!modal?.querySelector<HTMLInputElement>('[data-change="request-code"]')?.checked;
  const radius=Number(modal?.querySelector<HTMLSelectElement>('[name="request-radius"]')?.value??2);
  el.value=requestTemplate=makeFixRequest(b,state.settings.before,state.settings.after,list,code,state.analysis,radius);
  const preview=modal?.querySelector('[data-request-preview]');if(preview)preview.textContent=el.value;
  modalMessage('선택한 코드 범위를 반영했습니다.');
}
async function copyRequest() {
  const el=modal?.querySelector<HTMLTextAreaElement>('[name="request-text"]');if(!el)return;
  try {await navigator.clipboard.writeText(el.value);modalMessage('수정 요청을 복사했습니다.');}
  catch {el.focus();el.select();if(document.execCommand('copy'))modalMessage('수정 요청을 복사했습니다.');else modalMessage('선택한 내용을 직접 복사해 주세요.',true);}
}
function guidedModal(steps?:typeof guidedSteps,name='') {
  if(!state.bundle){tell('프로그램을 먼저 등록하세요.',true);return;}
  guidedSteps=steps??[{action:'goto',label:'/'},{action:'click',label:''}];
  const rows=guidedSteps.map((s,i)=>'<div class="guide-row" data-guide-index="'+i+'">'+
    select('guide-action-'+i,s.action,[['goto','시작 화면 열기'],['click','버튼 누르기'],['visible','화면에서 보이는지 확인'],['text','문구 확인']],'data-guide-action')+
    input('guide-label-'+i,s.label,'data-guide-label placeholder="화면에 보이는 버튼이나 문구" '+(s.action==='goto'?'readonly':''))+
    button('삭제','guide-remove','trash','quiet','data-index="'+i+'" '+(i===0?'disabled':''))+'</div>').join('');
  showModal('검사할 동작 만들기',form('guided',field('기능 이름',input('name',name,'required maxlength="120" placeholder="예: 저장 버튼 확인"'))+
    '<p class="muted">화면에서 누를 버튼이나 확인할 문구를 순서대로 적어 주세요. 화면 요소를 직접 지정하려면 상세 모드에서 수정할 수 있습니다.</p>'+
    field('기대한 결과 (선택)',input('expectation','','maxlength="300" placeholder="예: 저장한 항목이 목록에 표시됩니다."'))+
    '<div data-guide-rows>'+rows+'</div>'+button('동작 추가','guide-add','plus','secondary')+messageBox,cancel()+submit('동작 저장')),true);
}
function readGuide() {
  if(!modal)return;
  modal.querySelectorAll<HTMLElement>('[data-guide-index]').forEach(row=>{
    const i=Number(row.dataset.guideIndex), action=row.querySelector<HTMLSelectElement>('select')!.value as typeof guidedSteps[number]['action'];
    const label=row.querySelector<HTMLInputElement>('input')!.value.trim(), old=guidedSteps[i];
    guidedSteps[i]={action,label,...(old?.label===label&&old.action===action&&old.target?{target:old.target}:{})};
  });
}
function saveGuided() {
  if(!state.bundle||!modal)return;
  readGuide();const name=String(new FormData(modal.querySelector('form')!).get('name')??'').trim();
  const steps=guidedSteps.map(s=>{
    if(s.action!=='goto'&&!s.label)throw Error('동작마다 화면의 이름이나 문구를 입력하세요.');
    const target=s.action==='goto'?'/':s.target??'text='+JSON.stringify(s.label);
    return {id:uid(),action:s.action,target,value:s.action==='text'?s.label:'',timeoutMs:3000,...(s.label&&s.action!=='goto'?{label:s.label}:{})};
  });
  const expectation=String(new FormData(modal.querySelector('form')!).get('expectation')??'').trim();
  const sc=scenarioSchema.parse({id:uid(),name,steps,viewport:{width:1366,height:768},...(expectation?{expectation}:{})});
  state.bundle.scenarios.push(sc);state.scenarioId=sc.id;
}
function readDraft():Scenario|undefined {
  if(!draft || !modal)return draft;
  const f=modal.querySelector('form')!, fd=new FormData(f);
  draft.name=String(fd.get('name')??'').trim();
  draft.viewport={width:Number(fd.get('width')),height:Number(fd.get('height'))};
  draft.steps=draft.steps.map((s,i)=>({...s,action:String(fd.get('action-'+i)??s.action) as Step['action'],
    target:String(fd.get('target-'+i)??''),value:String(fd.get('value-'+i)??''),timeoutMs:Number(fd.get('timeout-'+i))}));
  return draft;
}
function scenarioModal(id?:string) {
  if(!state.bundle){newProjectModal();return;}
  draft=structuredClone(state.bundle.scenarios.find(s=>s.id===id)??blankScenario());renderScenarioModal();
}
function renderScenarioModal() {
  if(!draft)return;
  const s=draft;
  const steps=s.steps.map((st,i)=>'<div class="step-editor"><div class="step-head"><b>단계 '+(i+1)+'</b><span class="bar-spacer"></span>'+
    button('위','step-up','up','quiet','data-index="'+i+'"')+button('아래','step-down','down','quiet','data-index="'+i+'"')+
    button('삭제','step-delete','trash','quiet','data-index="'+i+'"')+'</div><div class="step-fields">'+
    field('동작',select('action-'+i,st.action,[['goto','페이지 이동'],['click','클릭'],['fill','입력'],['select','선택'],['text','문구 확인'],['visible','요소 확인'],['url','주소 확인'],['wait','대기']]))+
    field('CSS 선택자 / 경로',input('target-'+i,st.target,'maxlength="500"'))+
    field('값 / 기대 문구',input('value-'+i,st.value,'maxlength="2000"'))+
    field('제한 시간(ms)',input('timeout-'+i,String(st.timeoutMs),'type="number" min="100" max="10000" required'))+'</div></div>').join('');
  showModal('검사할 동작 편집',form('scenario',field('검사 이름',input('name',s.name,'required maxlength="120"'))+
    '<div class="two-fields">'+field('화면 너비',input('width',String(s.viewport.width),'type="number" min="320" max="3840" required'))+
    field('화면 높이',input('height',String(s.viewport.height),'type="number" min="320" max="2160" required'))+'</div>'+
    '<div class="step-list">'+steps+'</div>'+button('단계 추가','step-add','plus')+messageBox,
    (state.bundle?.scenarios.some(x=>x.id===s.id)?button('복제','duplicate-scenario','copy','quiet')+button('삭제','delete-scenario','trash','quiet'):'')+cancel()+submit('동작 저장')),true);
}
function scenarioImportModal() {
  if(!state.bundle){newProjectModal();return;}
  showModal('검사할 동작 불러오기',form('import-scenarios',
    field('검사 동작 파일 (JSON)','<input type="file" name="file" accept=".json,application/json" required>')+
    '<p class="muted">저장한 검사 동작이나 기록기로 만든 파일을 추가합니다. 기존 항목은 유지합니다.</p>'+messageBox,cancel()+submit('가져오기')));
}
function uploadRunModal() {
  if(!state.bundle){newProjectModal();return;}
  const opts:[string,string][]=state.bundle.versions.map(v=>[v.id,v.label]);
  showModal('저장된 검사 결과 불러오기',form('run',field('결과를 연결할 버전',select('version',state.settings.after,opts))+
    field('검사 결과 파일 (JSON)','<input type="file" name="file" accept=".json,application/json" required>')+
    '<p class="muted">파일의 버전 이름과 관계없이 선택한 버전에 연결됩니다. 같은 동작과 실행 환경으로 검사한 파일인지 확인해 주세요.</p>'+messageBox,cancel()+submit('가져오기')));
}
function traceModal() {
  if(!state.bundle){newProjectModal();return;}
  showModal('행동 기록 가져오기',form('trace',field('자료 출처',select('source',state.source,Object.entries({user:'실제 이용',automated:'자동 시험',manual:'수동 재현',synthetic:'가상 자료'})))+
    field('JSON 또는 CSV','<input name="file" type="file" accept=".json,.csv,application/json,text/csv" required>')+
    '<p class="muted">PatchScope SDK 기록과 기존 퀴즈 schema 2 기록을 지원합니다. 출처를 확인해 선택하세요.</p>'+messageBox,cancel()+submit('기록 가져오기')));
}
function visualModal() {
  if(!state.bundle){newProjectModal();return;}
  showModal('화면 비교 추가',form('visual',field('비교 이름',input('name','','required maxlength="120" placeholder="예: 시작 화면"'))+
    field('이전 이미지','<input name="before" type="file" accept="image/png,image/jpeg,image/webp" required>')+
    field('이후 이미지','<input name="after" type="file" accept="image/png,image/jpeg,image/webp" required>')+messageBox,cancel()+submit('비교 추가')));
}
function visualRunModal() {
  if(!state.bundle)return;
  const a=latestRun(state.bundle,state.settings.before),b=latestRun(state.bundle,state.settings.after);
  const pairs=(b?.cases??[]).filter(c=>c.screenshot&&a?.cases.some(x=>x.id===c.id&&x.signature===c.signature&&x.screenshot));
  showModal('실행 화면 가져오기',form('visual-run',field('같은 순서로 확인한 동작',select('id','',pairs.map(c=>[c.id,c.name])))+
    (pairs.length?'':'<p class="muted">두 버전에서 같은 동작을 확인할 때 저장한 화면 이미지가 필요합니다.</p>')+messageBox,cancel()+(pairs.length?submit('비교 추가'):'')));
}
async function showVisual() {
  const token=++visualToken,pair=activeVisual(state);state.visualResult=undefined;
  if(!pair){render();return;}
  render();
  try {const r=await compareVisual(pair,state.visualThreshold);if(token===visualToken){state.visualResult=r;render();}}
  catch(e){tell(errText(e),true);}
}
function issueModal(key:string) {
  if(!state.bundle)return;
  const i=issuesFor(state.bundle,state.settings.before,state.settings.after,state.analysis).find(x=>x.key===key);if(!i)return;
  const saved=state.bundle.issues[key], after=currentVersions(state).after;
  const ai=state.bundle.aiReviews[key];
  const explanation=explainIssue(state.bundle,state.settings.before,state.settings.after,i);
  const before=currentVersions(state).before,change=state.analysis?.changes.find(c=>c.path===i.file);
  const text=i.candidates?.[0]?.side==='before'?before?.files.find(f=>f.path===(change?.oldPath??i.file))?.text:
    after?.files.find(f=>f.path===i.file)?.text;
  const snippet=text&&i.line?text.split('\n').slice(Math.max(0,i.line-4),i.line+3).map((l,n)=>String(Math.max(1,i.line-3)+n).padStart(4)+'  '+l).join('\n'):'';
  const candidate=i.candidates?.[0],changeText=candidate?.change;
  showModal('문제 발생 과정',form('issue','<input type="hidden" name="key" value="'+esc(key)+'"><h3>'+esc(explanation.headline)+'</h3>'+
    '<p><strong>기대한 동작</strong> '+esc(explanation.expected)+'</p><p><strong>문제를 발견한 이유</strong> '+esc(explanation.reason)+'</p>'+
    (explanation.steps.length?'<h4>같은 순서로 확인하기</h4><ol>'+explanation.steps.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol>':'')+
    '<p><strong>확인할 부분</strong> '+esc(explanation.check)+'</p>'+
    (candidate?'<div class="notice"><strong>관련 코드 후보 · '+esc(candidate.path+':'+candidate.line)+'</strong>'+
      (changeText?'<h4>실제 변경된 코드</h4><div class="code-evidence-grid"><div><small>변경 전 '+changeText.beforeLine+'행</small><pre>'+esc(changeText.before)+'</pre></div><div><small>변경 후 '+changeText.afterLine+'행</small><pre>'+esc(changeText.after)+'</pre></div></div>'+
        '<h4>변경 내용 설명</h4><p>'+esc(changeText.explanation)+'</p>':'')+
      (i.manual?'<h4>사용자가 입력한 현상</h4><p>'+esc(i.manual.actual)+'</p>':'')+
      '<h4>관련 근거</h4><p>'+esc(candidate.reason)+'</p><p class="muted">원인으로 확정하려면 실제 동작을 확인하세요.</p></div>':'')+
    '<details><summary>문제가 발생했을 가능성이 있는 부분</summary><p>파일 위치 '+esc(i.file||'확인되지 않음')+(i.line?':'+i.line:'')+'</p>'+
    (i.candidate?'<p>관련 변경 위치 '+esc(i.candidate)+'. 원인은 추가로 확인해야 합니다.</p>':'')+
    (i.candidates&&i.candidates.length>1?'<ul>'+i.candidates.slice(1).map(c=>'<li>'+esc(c.path+':'+c.line+' · '+c.reason)+'</li>').join('')+'</ul>':'')+
    '<p>검사 기록 '+esc(i.evidence)+'</p>'+(snippet?'<pre>'+esc(snippet)+'</pre>':'')+'</details>'+
    (ai?'<p class="notice warn">AI 검토 제안 · 미확인</p><p>'+esc(ai.hypothesis)+'</p><p>재시험 · '+esc(ai.test)+'</p>':'')+
    button('AI 수정 요청서 만들기','request-issue','copy','primary','data-key="'+esc(key)+'"')+
    button('AI 검토 결과 추가','ai-review','issue','secondary','data-key="'+esc(key)+'"')+
    (i.file?button('관련 코드 보기','issue-code','code','secondary','data-path="'+esc(i.file)+'" data-line="'+i.line+'" data-side="'+esc(i.candidates?.[0]?.side??'after')+'"'):'')+
    (i.scenario?button('검사할 동작 보기','issue-test','test','secondary','data-id="'+esc(i.scenario)+'"'):'')+
    (i.manual?button('입력한 문제 삭제','delete-manual-issue','trash','quiet','data-id="'+esc(i.manual.id)+'"'):'')+
    (i.manual?button('입력한 문제 수정','edit-manual-issue','file','secondary','data-id="'+esc(i.manual.id)+'"'):'')+
    (i.manual?.screenshot?'<details><summary>사용자가 첨부한 화면</summary><img class="issue-screenshot" alt="사용자 첨부 화면" src="'+esc(i.manual.screenshot)+'"></details>':'')+
    field('검토 상태',select('status',saved?.status??'open',[['open','미검토'],['review','검토 중'],['fixed','수정 확인']]))+
    field('메모','<textarea name="note" maxlength="1000">'+esc(saved?.note??'')+'</textarea>'),cancel()+submit('검토 저장')),true);
}
function codeComparisonModal(path:string,line=0,side='after') {
  const {before,after}=currentVersions(state);
  const change=state.analysis?.changes.find(c=>c.path===path);
  if(!before||!after||(!change&&!before.files.some(f=>f.path===path)&&!after.files.some(f=>f.path===path)))return;
  const old=before.files.find(f=>f.path===(change?.oldPath??path))?.text??'';
  const next=after.files.find(f=>f.path===path)?.text??'';
  const diff=lineDiff(old,next);
  const rows=alignDiff(diff.parts);
  const index=line?rows.findIndex(r=>(side==='before'?r.old?.line:r.next?.line)===line):rows.findIndex(r=>r.old?.kind==='removed'||r.next?.kind==='added');
  const start=Math.max(0,index-4), visible=rows.slice(start,start+16);
  const cell=(c:typeof visible[number]['next'],which:string)=>'<div class="code-evidence-cell '+(c?.kind??'blank')+(c&&c.line===line&&side===which?' focus-line':'')+'">'+
    '<small>'+ (c?.line??'')+'</small><code>'+esc(c?.text.slice(0,220)??'')+'</code></div>';
  showModal('변경된 코드 비교',modalBody('<p><strong>'+esc(path)+'</strong>'+(line?' · 우선 확인할 위치 '+line+'행':'')+'</p>'+
    '<p class="muted">'+(change?.kind==='added'?'수정 후에 추가된 파일입니다. ':'')+'왼쪽은 수정 전, 오른쪽은 수정 후입니다. 강조한 줄의 역할과 주변 코드를 함께 확인하세요.</p>'+
    (diff.limited?'<p>파일이 커서 줄 비교를 생략했습니다.</p>':
      '<div class="code-evidence-grid"><div class="code-evidence-head">수정 전</div><div class="code-evidence-head">수정 후</div>'+
      visible.map(r=>cell(r.old,'before')+cell(r.next,'after')).join('')+'</div>'),
    button('상세 코드 화면','detail-file','code','secondary','data-path="'+esc(path)+'"')+button('닫기','close-modal',undefined,'primary')),true);
  modal?.classList.add('code-comparison-modal');
}
function aiReviewModal(key:string,includeCode=false) {
  if(!state.bundle)return;
  const i=issuesFor(state.bundle,state.settings.before,state.settings.after,state.analysis).find(x=>x.key===key);if(!i)return;
  const source=currentVersions(state).after?.files.find(f=>f.path===i.file)?.text;
  const code=includeCode&&source&&i.line?source.split('\n').slice(Math.max(0,i.line-4),i.line+3).join('\n').slice(0,1500):'';
  showModal('AI 검토 제안',form('ai-review','<input type="hidden" name="key" value="'+esc(key)+'">'+
    '<p class="muted">자료를 확인한 뒤 원하는 AI 도구에 직접 전달하세요. 코드와 오류 내용에 민감한 정보가 없는지 확인하세요.</p>'+
    field('전달할 검토 자료','<textarea name="prompt" readonly rows="8">'+esc(reviewPrompt(i,code))+'</textarea>')+
    button(includeCode?'코드 제외':'관련 코드 포함','ai-toggle-code','code','secondary','data-key="'+esc(key)+'"')+
    field('AI 응답 JSON','<textarea name="response" required rows="5" maxlength="5000" placeholder="{&quot;hypothesis&quot;:&quot;원인 가설&quot;,&quot;test&quot;:&quot;재시험 방법&quot;}"></textarea>')+
    '<p class="muted">저장한 제안은 미확인으로 표시됩니다. 외부 전송은 자동으로 실행되지 않습니다.</p>'+messageBox,
    (state.bundle.aiReviews[key]?button('제안 삭제','delete-ai-review','trash','quiet','data-key="'+esc(key)+'"'):'')+cancel()+submit('제안 저장')),true);
}
function confirmDelete(kind:string,id:string) {
  showModal('삭제 확인',form('delete','<input type="hidden" name="kind" value="'+esc(kind)+'"><input type="hidden" name="id" value="'+esc(id)+'">'+
    '<p>'+(kind==='version'?'버전과 연결된 실행 결과 및 해당 버전 ID의 행동 기록을 삭제합니다.':'선택한 항목을 로컬 작업 공간에서 삭제합니다.')+
    ' 필요한 자료는 먼저 내보내세요.</p>',cancel()+submit('삭제')));
}
function measurementModal() {
  if(!state.bundle){newProjectModal();return;}
  showModal('업무 시간 기록',form('measurement',field('검증 범위',input('scope','','required maxlength="120"'))+
    field('방식',select('method','manual',[['manual','수동 작업'],['automated','자동화 적용 작업']]))+
    field('직접 측정한 시간(초)',input('seconds','','type="number" min="0.1" max="86400" step="0.1" required'))+
    field('사용자 조작 횟수',input('actions','0','type="number" min="0" max="10000" required'))+
    '<div class="inline-actions">'+button('측정 시작','timer-start','clock')+button('조작 +1','timer-action','plus')+
    button('측정 종료','timer-stop','check')+'</div><p data-timer-status role="status" class="muted">측정값을 직접 입력하거나 타이머를 사용하세요.</p>',cancel()+submit('기록 저장')));
}
async function exportById(id?:string) {
  const b=id?await db.projects.get(id):state.bundle;if(b)download('patchscope-'+b.project.id+'.json',JSON.stringify(b,null,2));
}
function reportHtml() {
  if(!state.bundle)throw Error('프로젝트가 없습니다.');
  return makeReport(state.bundle,state.settings.before,state.settings.after,state.analysis,
    state.recheck?{...state.recheck,bc:state.recheckAnalysis?.bc}:undefined);
}
async function handleAction(el:HTMLElement) {
  const a=el.dataset.action, id=el.dataset.id??'';
  if(a==='toggle-sidebar') {
    const shell=app.querySelector('.product-shell'),open=shell?.classList.toggle('nav-open')??false;
    app.querySelector('.mobile-menu')?.setAttribute('aria-expanded',String(open));
    const workspace=app.querySelector<HTMLElement>('.product-workspace');if(workspace)workspace.inert=open;
    if(open)app.querySelector<HTMLElement>('.sidebar-close')?.focus();
    else app.querySelector<HTMLElement>('.mobile-menu')?.focus();return;
  }
  app.querySelector('.product-shell')?.classList.remove('nav-open');
  app.querySelector('.mobile-menu')?.setAttribute('aria-expanded','false');
  const workspace=app.querySelector<HTMLElement>('.product-workspace');if(workspace)workspace.inert=false;
  if(a==='content-tab') {
    const tab=el.dataset.id;if(tab==='features'||tab==='files'||tab==='code'){state.contentTab=tab;render();}return;
  }
  if(a==='advanced-plan'||a==='simple-plan'){state.advancedPlan=a==='advanced-plan';render();return;}
  if(a==='navigate') {const p=el.dataset.page as Page;if(pages.some(x=>x[0]===p)){
    if(p!=='recheck'&&state.recheckBusy){recheckController?.abort();++recheckToken;state.recheckBusy=false;}
    state.page=p;render();
    if(p==='overview'&&state.bundle&&!state.analysis&&state.progress===null)await analyze();
    if(p==='recheck')await refreshRecheck();}return;}
  if(a?.startsWith('go-')) {
    const map:Record<string,Page>={'go-report':'report','go-code':'code','go-tests':'tests','go-issues':'issues','go-home':'home','go-settings':'settings'};
    if(map[a]) {state.page=map[a];render();}return;
  }
  switch(a) {
    case 'close-modal':closeModal();break;
    case 'clear-error':state.error='';render();break;
    case 'theme':state.settings.theme=state.settings.theme==='light'?'dark':'light';await saveSettings(state.settings);render();break;
    case 'projects':await listProjects();projectModal();break;
    case 'rename-project': {
      const p=state.projects.find(x=>x.id===id);if(!p)break;
      showModal('프로젝트 이름 변경',form('rename-project','<input type="hidden" name="id" value="'+esc(id)+'">'+
        field('프로젝트 이름',input('name',p.name,'required maxlength="120"'))+messageBox,cancel()+submit('저장')));break;
    }
    case 'cancel-analysis':analysisController?.abort();tell('분석을 취소했습니다. 저장된 프로젝트는 유지됩니다.');break;
    case 'recheck-show-missing': {
      const row=app.querySelector<HTMLElement>('[data-recheck-problem]');row?.scrollIntoView({behavior:'smooth',block:'center'});row?.focus({preventScroll:true});break;
    }
    case 'recheck-request': {
      const b=state.bundle,sel=state.recheck;if(!b||!sel)break;
      const row=reviewRows(b,sel.normal,sel.fault,sel.fixed).find(r=>r.tone==='danger');
      if(!row){tell('추가 수정할 검사 문제가 없습니다.');break;}
      state.settings.before=sel.fault;state.settings.after=sel.fixed;
      b.comparisonSelection={before:sel.fault,after:sel.fixed};await persist();await analyze();
      if(issuesFor(b,sel.fault,sel.fixed,state.analysis).some(i=>i.key==='test:'+row.id))requestModal(['test:'+row.id]);
      else {state.page='plan';render();tell('문제가 있는 기능의 현상을 직접 기록해 주세요.');}
      break;
    }
    case 'recheck-preset': {
      const b=state.bundle;if(!b||b.project.exampleId!=='onbit')break;
      const fixed=b.versions.find(v=>v.label.startsWith(id==='partial'?'C-1':'C-2'));
      if(!fixed)break;
      state.recheck={normal:b.versions[0].id,fault:b.versions[1].id,fixed:fixed.id};
      b.reviewSelection=state.recheck;await persist();await refreshRecheck();break;
    }
    case 'cancel-recheck':recheckController?.abort();++recheckToken;state.recheckBusy=false;render();tell('재검사를 취소했습니다.');break;
    case 'refresh-recheck':await refreshRecheck();break;
    case 'pair-swap': {
      if(!pairStaged.before||!pairStaged.after)break;
      [pairStaged.before,pairStaged.after]=[pairStaged.after,pairStaged.before];
      modal?.querySelectorAll<HTMLInputElement>('[data-pair-file]').forEach(x=>x.value='');
      for(const side of ['before','after'] as const)updatePairStatus(side,pairDescription(pairStaged[side]!.files,pairStaged[side]!.origin,pairStaged[side]!.inventory));
      break;
    }
    case 'pair-cancel': {
      const side=el.dataset.side as PairSide;if(!['before','after'].includes(side))break;
      ++pairTokens[side];pairLoading[side]=false;delete pairStaged[side];
      const file=modal?.querySelector<HTMLInputElement>('[data-pair-file="'+side+'"]');if(file)file.value='';
      updatePairStatus(side,'불러오기를 취소했습니다.');break;
    }
    case 'new-project':if(state.settings.mode==='simple')pairModal();else newProjectModal();break;
    case 'manual-issue':captureFeatures();manualIssueModal();break;
    case 'add-feature':featureModal();break;
    case 'edit-feature':featureModal(id);break;
    case 'feature-code':captureFeatures();featureCode(id);break;
    case 'feature-check':featureCheckModal(id);break;
    case 'feature-all':case 'feature-clear': {
      app.querySelectorAll<HTMLSelectElement>('[name^="feature-role:"]').forEach(s=>s.value=a==='feature-all'?'keep':'none');
      captureFeatures();savePlanDraft();updatePlanSummary();break;
    }
    case 'exclude-feature':case 'restore-feature': {
      captureFeatures();const {before,after}=currentVersions(state), b=state.bundle;
      if(!b||!before||!after)break;const f=b.featureReviews[pairKey(before.id,after.id)]?.find(x=>x.id===id);
      if(f){f.excluded=a==='exclude-feature';await persist();render();}break;
    }
    case 'edit-manual-issue':manualIssueModal(id);break;
    case 'open-plan':closeModal();state.advancedPlan=false;state.page='plan';render();break;
    case 'delete-manual-issue':confirmDelete('manual',id);break;
    case 'guided-experience':case 'examples-home':case 'guide-restart':await guidedExperience();break;
    case 'guide-next':await guideProblem();break;
    case 'guide-skip':await openExperience('onbit');state.page='overview';render();break;
    case 'preview-example':await previewExample(id);break;
    case 'download-example':downloadExample(id||'onbit');break;
    case 'load-experience':await openExperience(exampleInfo(id).id,'selected',[...previewChoices]);break;
    case 'load-example-default':await openExperience(exampleInfo(id).id,'default');break;
    case 'load-example-full':await openExperience(exampleInfo(id).id,'full');break;
    case 'observe-example':if(previewId){await openExperience(previewId);observationModal();}break;
    case 'start-record': {
      const side=Number(el.dataset.side),status=modal?.querySelector<HTMLElement>('[data-record-status]');
      if(recording?.side===side) {
        const captured=recording.steps,example=previewId;if(!example)break;
        if(!captured.length){tell('체험 화면에서 버튼을 먼저 눌러 주세요.',true);break;}
        await openExperience(example);guidedModal([{action:'goto',label:'/'},...captured.map(x=>({action:'click' as const,label:x.label,target:x.target})),{action:'visible',label:''}],exampleInfo(example).name+' 동작 확인');
      } else {
        recording=undefined;await refreshPreview(side);
        const frame=modal?.querySelector<HTMLIFrameElement>('[data-preview-frame="'+side+'"]');if(!frame)break;
        recording={side,token:frame.dataset.token!,steps:[]};
        modal?.querySelectorAll<HTMLElement>('[data-action="start-record"]').forEach(b=>b.textContent=Number(b.dataset.side)===side?'기록 마치기':'이 화면 동작 기록');
        if(status)status.textContent='선택한 화면의 버튼 누르기를 기록합니다. 마친 뒤 확인할 문구를 추가하세요.';
      }break;
    }
    case 'pair-github-load':await stagePairGithub(el.dataset.side as PairSide);break;
    case 'pair-paste-load':await stagePairPaste(el.dataset.side as PairSide);break;
    case 'version-paste-load': {
      const fd=new FormData(modal!.querySelector('form')!);stagedFiles=undefined;
      try {const f=await pastedFile(String(fd.get('paste-path')??'').trim(),String(fd.get('paste-text')??''));
        stagedFiles=[f];stagedInventory={total:1,excluded:[]};stagedOrigin='직접 붙여넣기';showStaged();}
      catch(e){modalMessage(errText(e),true);}break;
    }
    case 'confirm-no-keep': {const keys=[...pendingRequest];pendingRequest=[];requestModal(keys,false,true);break;}
    case 'request-issue':requestModal([el.dataset.key??'']);break;
    case 'request-selected':requestModal(Array.from(app.querySelectorAll<HTMLInputElement>('[data-select-issue]:checked')).map(x=>x.dataset.selectIssue!));break;
    case 'request-plan': {
      const b=state.bundle;if(b)requestModal(b.repairPlans[pairKey(state.settings.before,state.settings.after)]?.issueKeys??[]);break;
    }
    case 'open-request': {
      const r=state.bundle?.requestHistory.find(x=>x.id===id);if(!r)break;
      requestHistoryId=r.id;requestKeys=[];requestPair={before:r.before,after:r.after};requestEditor(r.text,false);break;
    }
    case 'delete-request': {
      const b=state.bundle;if(!b||!b.requestHistory.some(x=>x.id===id))break;
      showModal('요청서 기록 삭제',form('delete-request','<input type="hidden" name="id" value="'+esc(id)+'"><p>선택한 요청서 기록을 삭제할까요?</p>'+messageBox,cancel()+submit('삭제')));break;
    }
    case 'store-request': {
      const b=state.bundle,text=modal?.querySelector<HTMLTextAreaElement>('[name="request-text"]')?.value.trim();
      if(!b||!text||!requestPair)break;
      if(text.length>100000){modalMessage('요청서는 100,000자 이하여야 합니다.',true);break;}
      const cleaned=redact(text), existing=b.requestHistory.find(x=>x.id===requestHistoryId);
      const record={id:existing?.id??uid(),...requestPair,title:existing?.title??(b.project.name+' 수정 요청서').slice(0,120),text:cleaned,createdAt:now()};
      if(existing)Object.assign(existing,record);else {b.requestHistory.push(record);if(b.requestHistory.length>50)b.requestHistory.shift();}
      await persist();requestHistoryId=record.id;modalMessage(cleaned===text?'요청서 기록을 저장했습니다.':'인증정보로 보이는 내용을 가려 저장했습니다.');break;
    }
    case 'regenerate-request':regenerateRequest(true);break;
    case 'copy-request':await copyRequest();break;
    case 'save-request-txt':case 'save-request-md': {
      const text=modal?.querySelector<HTMLTextAreaElement>('[name="request-text"]')?.value;
      const name=(state.bundle?.project.name??'PatchScope').replace(/[^\p{L}\p{N}_.-]+/gu,'_').slice(0,80);
      if(text)download(name+'_수정요청서.'+(a==='save-request-txt'?'txt':'md'),text,'text/plain;charset=utf-8');break;
    }
    case 'guided-scenario':if(!state.bundle)pairModal();else guidedModal();break;
    case 'guide-add':case 'guide-remove': {
      if(!modal)break;const name=String(new FormData(modal.querySelector('form')!).get('name')??'');readGuide();
      if(a==='guide-add'&&guidedSteps.length<100)guidedSteps.push({action:'visible',label:''});
      if(a==='guide-remove'&&Number(el.dataset.index)>0)guidedSteps.splice(Number(el.dataset.index),1);
      guidedModal(guidedSteps,name);break;
    }
    case 'toggle-mode':state.settings.mode=state.settings.mode==='simple'?'detail':'simple';
      if(state.page==='home'&&state.settings.mode==='detail')state.page='overview';await saveSettings(state.settings);render();break;
    case 'detail-code':case 'detail-file':state.settings.mode='detail';state.page='code';
      if(a==='detail-file'){state.selectedFile=el.dataset.path??'';state.diffPage=0;closeModal();}await saveSettings(state.settings);render();break;
    case 'help':showModal('사용 방법',modalBody(
      '<h3>Memora 예시 체험</h3><ol class="help-steps"><li>첫 화면에서 예시로 체험하기를 누르고 양쪽의 시작하기와 그만하기를 눌러 봅니다.</li>'+
      '<li>문제 확인하기에서 실제 현상과 기대한 결과를 확인하고 저장합니다.</li>'+
      '<li>수정 요청에서 유지할 기능을 고른 뒤 AI 수정 요청서 만들기를 누릅니다.</li>'+
      '<li>요청서를 복사해 원하는 AI에 직접 전달합니다. 결과 확인에서 C-1과 C-2의 저장된 검사 결과를 비교합니다.</li></ol>'+
      '<h3>내 프로그램 비교</h3><ol class="help-steps"><li>내 프로그램 비교하기에서 수정 전후 폴더나 ZIP을 선택합니다. 예시 파일 받기에서 시험 파일도 받을 수 있습니다.</li>'+
      '<li>변경된 부분 확인하기를 눌러 파일과 줄을 살펴봅니다. 발견된 문제에서 문제 직접 입력으로 현상과 재현 순서를 기록할 수 있습니다.</li>'+
      '<li>관련 변경 코드와 근거를 검토한 뒤 수정 요청서를 복사합니다. 직접 입력한 현상은 미검증으로 표시됩니다.</li>'+
      '<li>검사 결과 보고서에서 HTML을 저장합니다. 새 자동 검사는 로컬 실행기를 연결하거나 실행 결과를 불러와야 합니다.</li></ol>'+
      '<p class="muted">예시 체험과 코드 비교에는 설치가 필요 없습니다. 업로드한 코드는 사이트에서 실행하지 않으며 요청서도 AI에 자동 전송하지 않습니다.</p>',
      button('확인','close-modal','check','primary')));break;
    case 'add-version':versionModal();break;
    case 'manage-versions':versionsModal();break;
    case 'rename-version':renameVersion(id);break;
    case 'delete-version':confirmDelete('version',id);break;
    case 'connect-bridge':bridgeModal();break;
    case 'disconnect-bridge':bridge=undefined;state.bridgeConnected=false;closeModal();render();tell('실행기 연결을 해제했습니다.');break;
    case 'run-bridge':await runBridge();break;
    case 'repeat-bridge':await runBridge(2);break;
    case 'select-project':await loadProject(id);break;
    case 'delete-project':confirmDelete('project',id);break;
    case 'export-by-id':await exportById(id);break;
    case 'export-project':await exportById();break;
    case 'restore-project':
      showModal('프로젝트 백업 복원',form('restore',field('PatchScope 프로젝트 JSON','<input type="file" name="file" accept=".json,application/json" required>')+
        '<p class="muted">같은 ID가 있으면 새 프로젝트로 복원합니다.</p>'+messageBox,cancel()+submit('복원')));break;
    case 'examples':await exampleModal();break;
    case 'load-example':await loadExample(id);break;
    case 'analyze':await analyze();break;
    case 'github-refs':await lookupGithub();break;
    case 'github-load':await loadGithub();break;
    case 'file':state.selectedFile=el.dataset.path??'';state.diffPage=0;render();break;
    case 'diff-prev':state.diffPage=Math.max(0,state.diffPage-1);render();break;
    case 'diff-next':state.diffPage++;render();break;
    case 'split':case 'unified':state.diffMode=a;render();break;
    case 'new-scenario':scenarioModal();break;
    case 'edit-scenario':state.scenarioId=id;scenarioModal(id);render();break;
    case 'step-add':case 'step-delete':case 'step-up':case 'step-down': {
      const s=readDraft();if(!s)break;const n=Number(el.dataset.index);
      if(a==='step-add'&&s.steps.length<100)s.steps.push({id:uid(),action:'click',target:'',value:'',timeoutMs:3000});
      if(a==='step-delete'&&s.steps.length>1)s.steps.splice(n,1);
      if(a==='step-up'&&n>0)[s.steps[n-1],s.steps[n]]=[s.steps[n],s.steps[n-1]];
      if(a==='step-down'&&n<s.steps.length-1)[s.steps[n+1],s.steps[n]]=[s.steps[n],s.steps[n+1]];
      renderScenarioModal();break;
    }
    case 'duplicate-scenario': {
      const s=readDraft();if(!s||!state.bundle)break;
      draft={...structuredClone(s),id:uid(),name:(s.name+' 복사').slice(0,120),steps:s.steps.map(x=>({...x,id:uid()}))};
      renderScenarioModal();break;
    }
    case 'delete-scenario':if(draft)confirmDelete('scenario',draft.id);break;
    case 'export-scenarios':
      if(state.bundle)download('patchscope-tests.json',JSON.stringify({schema:1,scenarios:state.bundle.scenarios},null,2));break;
    case 'import-scenarios':scenarioImportModal();break;
    case 'import-run':uploadRunModal();break;
    case 'import-trace':traceModal();break;
    case 'new-visual':visualModal();break;
    case 'visual-from-run':if(!state.bundle)newProjectModal();else visualRunModal();break;
    case 'visual-slider':case 'visual-diff':state.visualMode=a==='visual-slider'?'slider':'diff';render();break;
    case 'approve-visual':case 'review-visual': {
      const v=activeVisual(state);if(v){v.decision=a==='approve-visual'?'approved':'review';await persist();render();tell('검토 상태를 저장했습니다.');}break;
    }
    case 'delete-visual':confirmDelete('visual',state.visualId);break;
    case 'open-issue':issueModal(el.dataset.key??'');break;
    case 'ai-review':aiReviewModal(el.dataset.key??'');break;
    case 'ai-toggle-code':aiReviewModal(el.dataset.key??'',el.textContent?.includes('포함')??false);break;
    case 'delete-ai-review':if(state.bundle){delete state.bundle.aiReviews[el.dataset.key??''];await persist();closeModal();render();tell('AI 제안을 삭제했습니다.');}break;
    case 'issue-code':codeComparisonModal(el.dataset.path??'',Number(el.dataset.line)||0,el.dataset.side);break;
    case 'simple-file':codeComparisonModal(el.dataset.path??'');break;
    case 'issue-test':state.scenarioId=id;state.page='tests';closeModal();render();break;
    case 'save-report':download('patchscope-report.html',reportHtml(),'text/html;charset=utf-8');break;
    case 'print-report': {
      const blob=new Blob([reportHtml()],{type:'text/html'}),url=URL.createObjectURL(blob);
      const w=window.open(url,'_blank');if(w){w.addEventListener('load',()=>w.print(),{once:true});setTimeout(()=>URL.revokeObjectURL(url),60000);}
      else {URL.revokeObjectURL(url);tell('새 창을 허용하거나 HTML을 저장해 인쇄하세요.',true);}break;
    }
    case 'export-issues': {
      if(!state.bundle){newProjectModal();break;}
      const rows=issuesFor(state.bundle,state.settings.before,state.settings.after,state.analysis);
      download('patchscope-issues.csv',toCsv([['분류','문제','근거','파일','줄'],...rows.map(i=>[i.state,i.title,i.evidence,i.file,i.line])]),'text/csv;charset=utf-8');break;
    }
    case 'new-measurement':measurementModal();break;
    case 'timer-start': {
      clearInterval(timerInterval);timerStart=performance.now();timerActions=0;
      const update=()=>{const p=modal?.querySelector<HTMLElement>('[data-timer-status]');if(p&&timerStart!==undefined)p.textContent=((performance.now()-timerStart)/1000).toFixed(1)+'초 · 조작 '+timerActions+'회';};
      update();timerInterval=setInterval(update,100);break;
    }
    case 'timer-action':if(timerStart!==undefined){timerActions++;const p=modal?.querySelector<HTMLElement>('[data-timer-status]');
      if(p)p.textContent=((performance.now()-timerStart)/1000).toFixed(1)+'초 · 조작 '+timerActions+'회';}break;
    case 'timer-stop':if(timerStart!==undefined&&modal) {
      const seconds=Math.max(0.1,Math.round((performance.now()-timerStart)/100)/10);
      modal.querySelector<HTMLInputElement>('[name="seconds"]')!.value=String(seconds);
      modal.querySelector<HTMLInputElement>('[name="actions"]')!.value=String(timerActions);
      clearInterval(timerInterval);timerStart=undefined;
      modal.querySelector<HTMLElement>('[data-timer-status]')!.textContent='측정을 종료했습니다.';
    }break;
    case 'demo-trace': {
      if(!state.bundle)break;
      const {before,after}=currentVersions(state);if(!before||!after){tell('두 버전을 먼저 등록하세요.',true);break;}
      const b=state.bundle;b.events.push(...makeDemoEvents(b.project.id,before.id,12,2),...makeDemoEvents(b.project.id,after.id,12,6));
      state.source='synthetic';state.traceProject=b.project.id;state.traceBefore=before.id;state.traceAfter=after.id;
      await persist();render();tell('가상 행동 기록 24세션을 추가했습니다.');break;
    }
  }
}
document.addEventListener('click',e=>{
  const el=(e.target as Element).closest<HTMLElement>('[data-action]');if(!el)return;
  e.preventDefault();void handleAction(el).catch(e=>{tell(errText(e),true);modalMessage(errText(e),true);});
});
document.addEventListener('change',e=>{
  const el=e.target as HTMLInputElement|HTMLSelectElement;
  if(el.closest('[data-form="repair-plan"]')){updatePlanSummary();savePlanDraft();}
  if(el.hasAttribute('data-feature-choice')&&state.bundle){
    const {before,after}=currentVersions(state);if(!before||!after)return;
    const f=reviewsFor(state.bundle,before.id,after.id,state.analysis?.universal).find(f=>f.id===el.value);
    const target=modal?.querySelector<HTMLInputElement>('[name="feature"]');if(target&&f)target.value=f.name;return;
  }
  if(el.dataset.pairMethod){pairArea(el.dataset.pairMethod as PairSide,el.value);return;}
  if(el.dataset.pairFile&&el instanceof HTMLInputElement){
    const side=el.dataset.pairFile as PairSide,method=String(new FormData(modal!.querySelector('form')!).get('method-'+side));
    void stagePair(side,Array.from(el.files??[]),method);return;
  }
  if(el.dataset.previewVersion!==undefined){const side=Number(el.dataset.previewVersion);previewChoices[side]=el.value as ExampleVersion;recording=undefined;void refreshPreview(side);return;}
  if(el.hasAttribute('data-guide-action')){const row=el.closest('[data-guide-index]');const label=row?.querySelector<HTMLInputElement>('input');if(label)label.readOnly=el.value==='goto';return;}
  if(el.dataset.input==='source' && el instanceof HTMLInputElement) {void stageSource(Array.from(el.files??[]),String(new FormData(modal!.querySelector('form')!).get('method')));return;}
  const change=el.dataset.change;if(!change)return;
  void (async()=>{
    if(change==='content-file'){state.selectedFile=el.value;render();return;}
    if(change==='request-code'||change==='request-radius'){regenerateRequest();return;}
    if(change==='recheck-normal'||change==='recheck-fault'||change==='recheck-fixed'){
      const v=state.bundle?.versions??[];state.recheck??={normal:v[0]?.id??'',fault:v[1]?.id??'',fixed:v[2]?.id??''};
      state.recheck[change.slice(8) as 'normal'|'fault'|'fixed']=el.value;
      if(state.bundle){state.bundle.reviewSelection={...state.recheck};await persist();}
      await refreshRecheck();return;}
    if(change==='import-method'){importArea(el.value);return;}
    if(change==='before'||change==='after') {
      state.settings[change]=el.value;state.selectedFile='';
      if(state.bundle){state.bundle.comparisonSelection={before:state.settings.before,after:state.settings.after};await saveProject(state.bundle);}
      await saveSettings(state.settings);await analyze();return;
    }
    if(change==='whitespace'){state.ignoreWhitespace=(el as HTMLInputElement).checked;state.diffPage=0;render();return;}
    if(change==='change-filter'){state.changeFilter=el.value;state.selectedFile='';state.diffPage=0;render();return;}
    if(change==='symbol') {if(el.value)scrollToCode(Number(el.value));return;}
    if(change==='source'){state.source=el.value as RecordSource;state.feature='';state.level='';state.traceProject='';state.traceBefore='';state.traceAfter='';render();return;}
    if(change==='traceProject'||change==='traceBefore'||change==='traceAfter'||change==='traceFrom'||change==='traceTo'){
      state[change]=el.value;if(change==='traceProject'){state.traceBefore='';state.traceAfter='';}render();return;
    }
    if(change==='feature'||change==='level'){state[change]=el.value;render();return;}
    if(change==='issue-filter'){state.issueFilter=el.value;render();return;}
    if(change==='visual'){state.visualId=el.value;await showVisual();return;}
    if(change==='visual-threshold'){state.visualThreshold=Number(el.value);await showVisual();return;}
    if(change==='slider'){state.slider=Number(el.value);const clip=app.querySelector<HTMLElement>('.image-clip'),line=app.querySelector<HTMLElement>('.image-stack i');
      if(clip)clip.style.width=state.slider+'%';if(line)line.style.left=state.slider+'%';return;}
  })().catch(e=>tell(errText(e),true));
});
function scrollToCode(line:number) {
  const {before,after}=currentVersions(state), c=state.analysis?.changes.find(x=>x.path===state.selectedFile);
  if(before&&after&&c) {
    const a=before.files.find(f=>f.path===(c.oldPath??c.path))?.text??'';
    const b=after.files.find(f=>f.path===c.path)?.text??'';
    const rows=alignDiff(lineDiff(a,b,state.ignoreWhitespace).parts);
    const index=rows.findIndex(r=>r.next?.line===line);
    if(index>=0){state.diffPage=Math.floor(index/400);render();}
  }
  const target=app.querySelector<HTMLElement>('[data-new-line="'+line+'"]');
  if(target){target.scrollIntoView({block:'center'});target.classList.add('jumped');}
}
let searchTimer:ReturnType<typeof setTimeout>;
document.addEventListener('input',e=>{
  const el=e.target as HTMLInputElement;
  if(el.closest('[data-form="repair-plan"]')){updatePlanSummary();savePlanDraft();}
  if(el.name==='request-text'){const preview=modal?.querySelector('[data-request-preview]');if(preview)preview.textContent=el.value;}
  if(el.hasAttribute('data-feature-search')){
    const q=el.value.trim().toLowerCase();app.querySelectorAll<HTMLElement>('[data-feature-row]').forEach(row=>
      row.hidden=!row.dataset.search?.toLowerCase().includes(q));
    app.querySelectorAll<HTMLDetailsElement>('[data-feature-group]').forEach(group=>{
      group.hidden=!Array.from(group.querySelectorAll<HTMLElement>('[data-feature-row]')).some(row=>!row.hidden);
      if(q&&!group.hidden){group.open=true;group.querySelectorAll<HTMLDetailsElement>('details').forEach(d=>{if(d.dataset.persistDetail?.startsWith('more-'))d.open=true;});}
    });return;
  }
  const pasteMatch=el.name?.match(/^paste-(?:path|text)-(before|after)$/);
  if(pasteMatch){const side=pasteMatch[1] as PairSide;++pairTokens[side];pairLoading[side]=false;if(pairStaged[side]){delete pairStaged[side];updatePairStatus(side,'코드가 바뀌었습니다. 다시 불러오세요.');}}
  if(el.name==='paste-path'||el.name==='paste-text'){stagedFiles=undefined;versionReady(false);const box=modal?.querySelector('[data-staged]');if(box)box.innerHTML='';}
  const pairMatch=el.name?.match(/^(?:repo|ref)-(before|after)$/);
  if(pairMatch){const side=pairMatch[1] as PairSide;++pairTokens[side];pairLoading[side]=false;if(pairStaged[side]){delete pairStaged[side];updatePairStatus(side,'저장소 정보가 바뀌었습니다. 다시 불러오세요.');}}
  if(el.dataset.change==='file-search') {
    state.search=el.value;clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>{const pos=el.selectionStart;state.selectedFile='';render();
      const n=app.querySelector<HTMLInputElement>('[data-change="file-search"]');n?.focus();if(n&&pos!==null)n.setSelectionRange(pos,pos);},180);
  }
  if(el.dataset.change==='slider') {el.dispatchEvent(new Event('change',{bubbles:true}));}
});
document.addEventListener('keydown',e=>{
  if(e.key==='Tab'&&app.querySelector('.product-shell.nav-open')){
    const focusable=Array.from(app.querySelectorAll<HTMLElement>('.workspace-sidebar button:not(:disabled)')).filter(x=>x.getClientRects().length);
    if(focusable.length&&((e.shiftKey&&document.activeElement===focusable[0])||(!e.shiftKey&&document.activeElement===focusable.at(-1)))){
      e.preventDefault();(e.shiftKey?focusable.at(-1):focusable[0])?.focus();
    }
  }
  if(e.key==='Escape'&&app.querySelector('.product-shell.nav-open')){
    app.querySelector('.product-shell')?.classList.remove('nav-open');app.querySelector('.mobile-menu')?.setAttribute('aria-expanded','false');
    const workspace=app.querySelector<HTMLElement>('.product-workspace');if(workspace)workspace.inert=false;
    app.querySelector<HTMLElement>('.mobile-menu')?.focus();
  }
});
window.addEventListener('popstate',event=>{
  void (async()=>{
    const route=(event.state?.patchscope??{}) as Partial<RouteState>;
    const raw=route.page??location.hash.slice(1), page:Page=raw==='home'||pages.some(p=>p[0]===raw)?raw as Page:'home';
    restoringHistory=true;closeModal();recheckController?.abort();++recheckToken;state.recheckBusy=false;
    try {
      const id=typeof route.project==='string'?route.project:state.bundle?.project.id??'';
      if(id&&id!==state.bundle?.project.id&&await db.projects.get(id))await loadProject(id);
      else if(!id&&state.bundle){analysisController?.abort();++analysisToken;state.bundle=undefined;state.analysis=undefined;state.progress=null;state.settings.selected='';}
      const b=state.bundle, valid=(v:unknown)=>typeof v==='string'&&!!b?.versions.some(x=>x.id===v);
      const changed=!!b&&((valid(route.before)&&state.settings.before!==route.before)||(valid(route.after)&&state.settings.after!==route.after));
      if(valid(route.before))state.settings.before=route.before!;
      if(valid(route.after))state.settings.after=route.after!;
      state.page=page;await saveSettings(state.settings);
      if(changed)await analyze();
      if(page==='recheck')await refreshRecheck();
    } finally {
      restoringHistory=false;lastHistoryKey='';lastHistorySnapshot='';render();window.scrollTo(0,0);
    }
  })().catch(e=>tell(errText(e),true));
});
document.addEventListener('scroll',e=>{
  const pane=e.target;
  if(!(pane instanceof HTMLElement)||!pane.parentElement?.classList.contains('split'))return;
  for(const other of pane.parentElement.children)if(other instanceof HTMLElement&&other!==pane&&Math.abs(other.scrollTop-pane.scrollTop)>1)other.scrollTop=pane.scrollTop;
},true);
document.addEventListener('submit',e=>{
  const f=e.target as HTMLFormElement, kind=f.dataset.form;if(!kind)return;
  e.preventDefault();const intent=e.submitter instanceof HTMLButtonElement?e.submitter.value:'';const fd=new FormData(f), val=(key:string)=>String(fd.get(key)??'').trim();
  const file=(key='file')=>{const x=fd.get(key);if(!(x instanceof File)||!x.size)throw Error('파일을 선택하세요.');return x;};
  void (async()=>{
    if(kind==='pair'){await savePair(val('name'));return;}
    if(kind==='rename-project') {
      const id=val('id'), stored=state.bundle?.project.id===id?state.bundle:await db.projects.get(id);
      if(!stored||!val('name'))throw Error('프로젝트 이름을 입력하세요.');
      const b=bundleSchema.parse(stored);b.project.name=val('name');await saveProject(b);
      if(state.bundle?.project.id===id)state.bundle=b;
      await listProjects();closeModal();render();projectModal();tell('프로젝트 이름을 변경했습니다.');return;
    }
    if(kind==='delete-request'&&state.bundle) {
      state.bundle.requestHistory=state.bundle.requestHistory.filter(x=>x.id!==val('id'));await persist();closeModal();render();tell('요청서 기록을 삭제했습니다.');return;
    }
    if(kind==='repair-plan'&&state.bundle) {
      const b=state.bundle, {before,after}=currentVersions(state);
      captureFeatures();
      const picked=new Set(fd.getAll('scenario-check').map(String));
      const checks=b.scenarios.map(s=>({id:'s:'+s.id.slice(0,118),label:s.name,
        category:val('category:'+s.id),scenarioId:s.id,selected:picked.has(s.id)}));
      const lines=(key:string)=>val(key).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
      for(const cat of conditionCategories)for(const label of lines('extra:'+cat))checks.push({
        id:uid(),label,category:cat,scenarioId:undefined as unknown as string,selected:true});
      const paths=fd.getAll('file-path').map(String), rules=fd.getAll('file-rule').map(String);
      const allowed=[...new Set([...paths.filter((_,i)=>rules[i]==='allow'),...lines('allow-extra')])];
      const protectedFiles=[...new Set([...paths.filter((_,i)=>rules[i]==='protect'),...lines('protect-extra')])];
      if([...allowed,...protectedFiles].some(p=>!safePath(p)))throw Error('파일은 src/app.js처럼 올바른 상대 경로로 입력하세요.');
      if(val('scope')==='custom'&&!allowed.length)throw Error('파일 직접 지정에서는 수정 허용 파일을 하나 이상 선택하세요.');
      const plan=repairPlanSchema.parse({scope:val('scope'),issueKeys:fd.getAll('plan-issue').map(String),options:fd.getAll('option').map(String)
        .filter(x=>(repairOptions as readonly string[]).includes(x)),checks,allowedFiles:allowed,protectedFiles,notes:val('notes')});
      if(before&&after)b.repairPlans[pairKey(before.id,after.id)]=plan;
      await persist();try{sessionStorage.removeItem(planDraftKey());}catch{/* Storage may be unavailable. */}render();
      if(intent==='request'){requestModal(plan.issueKeys);return;}
      tell(allowed.some(p=>protectedFiles.includes(p))?'같은 파일에 허용과 유지 조건이 있습니다. 범위를 확인하세요.':'수정 조건을 저장했습니다.');return;
    }
    if(kind==='feature-edit'&&state.bundle) {
      const b=state.bundle,{before,after}=currentVersions(state);if(!before||!after)throw Error('비교 버전을 선택하세요.');
      const key=pairKey(before.id,after.id), list=b.featureReviews[key]??reviewsFor(b,before.id,after.id,state.analysis?.universal);
      const existing=list.find(f=>f.id===val('id'));
      const f=featureReviewSchema.parse({...existing,id:existing?.id??uid(),name:val('name'),description:val('description'),
        category:val('category'),confirmed:true,manual:existing?.manual??true,nameEdited:!existing||existing.name!==val('name')||existing.nameEdited===true,excluded:false});
      if(existing)Object.assign(existing,f);else {if(list.length>=500)throw Error('기능 후보는 500개까지 저장합니다.');list.push(f);}
      b.featureReviews[key]=list;await persist();closeModal();render();tell('기능 정보를 저장했습니다.');return;
    }
    if(kind==='feature-check'&&state.bundle) {
      const b=state.bundle,{before,after}=currentVersions(state);if(!before||!after||!b.versions.some(v=>v.id===val('version')))throw Error('버전을 확인하세요.');
      const key=pairKey(before.id,after.id);
      if(!(b.featureReviews[key]??[]).some(f=>f.id===val('id')))throw Error('기능을 찾지 못했습니다.');
      if(b.featureChecks.length>=3000)throw Error('직접 검사 기록 한도를 넘었습니다.');
      b.featureChecks.push({id:uid(),pair:key,featureId:val('id'),versionId:val('version'),
        result:val('result') as 'pass'|'fail'|'unknown'|'absent'|'unsupported',note:val('note'),at:now()});
      await persist();closeModal();render();tell('직접 검사 기록을 저장했습니다.');return;
    }
    if(kind==='manual-issue'&&state.bundle) {
      const {before,after}=currentVersions(state);
      const steps=val('steps').split(/\r?\n/).map(s=>s.replace(/^\s*\d+[.)]\s*/,'').trim()).filter(Boolean);
      if(!before||!after||before.id===after.id||!val('feature')||!val('part')||!val('expected')||!val('actual')||
        steps.length>20||steps.some(s=>s.length>200))throw Error('버전과 입력 내용을 확인하세요. 재현 순서는 최대 20줄, 줄마다 200자입니다.');
      const existing=state.bundle.manualIssues.find(x=>x.id===val('id'));
      if(!existing&&state.bundle.manualIssues.length>=100)throw Error('직접 입력한 문제는 100개까지 저장합니다.');
      const image=fd.get('screenshot');
      const screenshot=image instanceof File&&image.size?await readImage(image):fd.get('remove-image')==='on'?undefined:existing?.screenshot;
      const chosen=reviewsFor(state.bundle,before.id,after.id,state.analysis?.universal).find(f=>f.id===val('feature-choice')&&f.name===val('feature'));
      const entry={id:existing?.id??uid(),before:before.id,after:after.id,feature:val('feature'),part:val('part'),
        expected:val('expected'),actual:val('actual'),steps,afterWork:val('afterWork'),unchanged:val('unchanged'),
        errorMessage:val('errorMessage'),...(chosen?{featureId:chosen.id}:{}),screenshot,at:now()};
      if(existing)Object.assign(existing,entry);else state.bundle.manualIssues.push(entry);
      if(!existing){
        const key=pairKey(before.id,after.id), plan=planFor(state.bundle,before.id,after.id);
        state.bundle.repairPlans[key]={...plan,issueKeys:[...new Set([...plan.issueKeys,'manual:'+entry.id])]};
      }
      await persist();closeModal();state.page='issues';render();tell('직접 입력한 현상과 관련 변경 줄을 정리했습니다.');return;
    }
    if(kind==='guided'&&state.bundle){saveGuided();await persist();closeModal();render();tell('검사할 동작을 저장했습니다.');return;}
    if(kind==='observation'&&state.bundle){const b=state.bundle;
      if(!b.versions.some(v=>v.id===val('version'))||!b.scenarios.some(s=>s.id===val('scenario')))throw Error('버전과 기능을 선택하세요.');
      b.observations.push({id:uid(),versionId:val('version'),scenarioId:val('scenario'),result:val('result') as 'pass'|'fail'|'unknown',note:val('note').slice(0,1000),at:now()});
      await persist();closeModal();render();tell('직접 확인 기록을 저장했습니다.');return;}
    if(kind==='new-project') {
      const b=newBundle(val('name'));await saveProject(b);await listProjects();state.bundle=b;state.settings.selected=b.project.id;
      state.settings.before='';state.settings.after='';state.page='overview';state.analysis=undefined;state.error='';
      await saveSettings(state.settings);render();versionModal();return;
    }
    if(kind==='version') {
      if(!state.bundle||!stagedFiles?.length)throw Error('버전 소스 파일을 먼저 선택하세요.');
      const v=versionSchema.parse({id:uid(),label:val('label'),createdAt:now(),origin:stagedOrigin,files:stagedFiles,inventory:stagedInventory});
      state.bundle.versions.push(v);
      if(state.page==='recheck'&&state.bundle.versions.length>=3) {
        const versions=state.bundle.versions;state.recheck={normal:state.recheck?.normal??versions[0].id,
          fault:state.recheck?.fault??versions[1].id,fixed:v.id};
      } else if(!state.settings.before)state.settings.before=v.id;else state.settings.after=v.id;
      await persist();closeModal();render();await analyze();if(state.page==='recheck')await refreshRecheck();tell('버전을 저장했습니다.');return;
    }
    if(kind==='rename-version'&&state.bundle) {
      const v=state.bundle.versions.find(x=>x.id===val('id'));if(!v)throw Error('버전이 없습니다.');
      v.label=val('label');await persist();closeModal();render();versionsModal();return;
    }
    if(kind==='bridge') {
      const candidate={port:Number(val('port')),token:val('token'),versions:[] as string[]};
      const health=await bridgeRequest('/health','GET',undefined,candidate);
      if(health.kind!=='patchscope-bridge'||!Array.isArray(health.versions))throw Error('PatchScope 실행기가 아닙니다.');
      candidate.versions=health.versions;bridge=candidate;state.bridgeConnected=true;closeModal();render();tell('로컬 실행기에 연결했습니다.');return;
    }
    if(kind==='restore') {
      const b=await restoreProject(JSON.parse(await readText(file(),120*1024*1024)));await listProjects();await loadProject(b.project.id);tell('프로젝트를 복원했습니다.');return;
    }
    if(kind==='import-scenarios'&&state.bundle) {
      const input=JSON.parse(await readText(file(),2*1024*1024));
      const raw=Array.isArray(input)?input:Array.isArray(input?.scenarios)?input.scenarios:[input];
      if(!raw.length||state.bundle.scenarios.length+raw.length>200)throw Error('시나리오는 프로젝트당 200개까지 저장합니다.');
      const incoming=raw.map((x:unknown)=>scenarioSchema.parse(x));
      const ids=new Set(state.bundle.scenarios.map(x=>x.id));
      for(const s of incoming){if(ids.has(s.id))s.id=uid();ids.add(s.id);}
      state.bundle.scenarios.push(...incoming);state.scenarioId=incoming[0].id;
      await persist();closeModal();render();tell('시나리오 '+incoming.length+'개를 가져왔습니다.');return;
    }
    if(kind==='run'&&state.bundle) {
      const r=runResultSchema.parse(JSON.parse(await readText(file(),120*1024*1024)));
      if(!state.bundle.versions.some(v=>v.id===val('version')))throw Error('연결할 버전을 선택하세요.');
      r.versionId=val('version');state.bundle.runs.push(r);if(state.bundle.runs.length>100)throw Error('실행 이력은 100개까지 저장합니다.');
      await persist();closeModal();render();tell('실행 결과를 저장했습니다.');return;
    }
    if(kind==='scenario'&&state.bundle&&draft) {
      const s=scenarioSchema.parse(readDraft());const index=state.bundle.scenarios.findIndex(x=>x.id===s.id);
      if(index<0)state.bundle.scenarios.push(s);else state.bundle.scenarios[index]=s;
      state.scenarioId=s.id;await persist();closeModal();render();tell('시나리오를 저장했습니다.');return;
    }
    if(kind==='trace'&&state.bundle) {
      const f1=file(),source=val('source') as RecordSource;
      const result=importTrace(await readText(f1),f1.name.toLowerCase().endsWith('.csv')?'csv':'json',source,state.bundle.events);
      if(state.bundle.events.length+result.events.length>100000)throw Error('프로젝트 기록은 100,000건까지 저장합니다.');
      state.bundle.events.push(...result.events);state.source=source;await persist();closeModal();render();
      tell('가져옴 '+result.events.length+'건 · 중복 '+result.duplicate+'건 · 오류 '+result.invalid+'건');return;
    }
    if(kind==='visual'&&state.bundle) {
      const pair:VisualPair={id:uid(),name:val('name'),before:await readImage(file('before')),after:await readImage(file('after')),decision:'pending',createdAt:now()};
      await compareVisual(pair,state.visualThreshold);
      state.bundle.visuals.push(pair);state.visualId=pair.id;await persist();closeModal();render();await showVisual();return;
    }
    if(kind==='visual-run'&&state.bundle) {
      const a=latestRun(state.bundle,state.settings.before)?.cases.find(c=>c.id===val('id'));
      const b=latestRun(state.bundle,state.settings.after)?.cases.find(c=>c.id===val('id'));
      if(!a?.screenshot||!b?.screenshot||a.signature!==b.signature)throw Error('같은 시나리오의 이미지가 없습니다.');
      const pair:VisualPair={id:uid(),name:b.name,before:a.screenshot,after:b.screenshot,decision:'pending',createdAt:now(),
        ...(a.elements&&b.elements?{elementsBefore:a.elements,elementsAfter:b.elements}:{})};
      state.bundle.visuals.push(pair);state.visualId=pair.id;await persist();closeModal();render();await showVisual();return;
    }
    if(kind==='ai-review'&&state.bundle) {
      const key=val('key');
      if(!issuesFor(state.bundle,state.settings.before,state.settings.after,state.analysis).some(i=>i.key===key))throw Error('문제 항목을 찾지 못했습니다.');
      const raw=val('response').replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
      const suggestion=aiSuggestionSchema.parse(JSON.parse(raw));
      state.bundle.aiReviews[key]={...suggestion,at:now()};await persist();closeModal();render();tell('미확인 AI 제안을 저장했습니다.');return;
    }
    if(kind==='issue'&&state.bundle) {
      state.bundle.issues[val('key')]={status:val('status') as 'open'|'review'|'fixed',note:val('note')};await persist();closeModal();render();tell('검토 내용을 저장했습니다.');return;
    }
    if(kind==='settings') {
      state.settings.minSamples=Number(val('minSamples'));state.settings.ratePp=Number(val('ratePp'));state.settings.timePct=Number(val('timePct'));
      const patterns=parseExcludes(val('excludePatterns'));
      state.settings.excludePatterns=patterns.join('\n');
      state.settings.includeGenerated=fd.get('includeGenerated')==='on';await saveSettings(state.settings);render();tell('설정을 저장했습니다.');return;
    }
    if(kind==='measurement'&&state.bundle) {
      state.bundle.measurements.push({id:uid(),scope:val('scope'),method:val('method') as 'manual'|'automated',seconds:Number(val('seconds')),actions:Number(val('actions')),at:now()});
      await persist();closeModal();render();tell('측정 기록을 저장했습니다.');return;
    }
    if(kind==='delete') {
      const id=val('id'),k=val('kind');
      if(k==='project') {await db.projects.delete(id);if(state.bundle?.project.id===id){state.bundle=undefined;state.analysis=undefined;state.settings.selected='';state.settings.before='';state.settings.after='';await saveSettings(state.settings);}await listProjects();closeModal();render();projectModal();}
      else if(state.bundle && k==='manual') {state.bundle.manualIssues=state.bundle.manualIssues.filter(x=>x.id!==id);delete state.bundle.issues['manual:'+id];await persist();closeModal();render();}
      else if(state.bundle && k==='scenario') {state.bundle.scenarios=state.bundle.scenarios.filter(x=>x.id!==id);state.scenarioId='';await persist();closeModal();render();}
      else if(state.bundle && k==='version') {
        const b=state.bundle;b.versions=b.versions.filter(x=>x.id!==id);b.runs=b.runs.filter(x=>x.versionId!==id);b.events=b.events.filter(x=>x.version!==id);b.observations=b.observations.filter(x=>x.versionId!==id);
        b.manualIssues=b.manualIssues.filter(x=>x.before!==id&&x.after!==id);
        if(state.settings.before===id)state.settings.before=b.versions[0]?.id??'';
        if(state.settings.after===id)state.settings.after=b.versions.find(v=>v.id!==state.settings.before)?.id??'';
        await persist();closeModal();await analyze();versionsModal();
      }
      else if(state.bundle && k==='visual') {state.bundle.visuals=state.bundle.visuals.filter(x=>x.id!==id);state.visualId='';state.visualResult=undefined;await persist();closeModal();render();}
      tell('삭제했습니다.');return;
    }
  })().catch(e=>{modalMessage(errText(e),true);tell(errText(e),true);});
});
window.addEventListener('message',e=>{
  if(guide&&modal&&e.data?.type==='patchscope-preview-click'&&typeof e.data.selector==='string'){
    for(const side of [0,1]){
      const frame=modal.querySelector<HTMLIFrameElement>('[data-preview-frame="'+side+'"]');
      if(frame&&e.source===frame.contentWindow&&e.data.token===frame.dataset.token){
        if(e.data.selector==='[data-action="start"]')guide.started.add(side);
        if(e.data.selector==='[data-action="stop"]'&&guide.started.has(side))guide.stopped.add(side);
        updateGuide();return;
      }
    }
  }
  if(!recording||!modal||!e.data||e.data.type!=='patchscope-preview-click')return;
  const frame=modal.querySelector<HTMLIFrameElement>('[data-preview-frame="'+recording.side+'"]');
  if(!frame||e.source!==frame.contentWindow||e.data.token!==recording.token||typeof e.data.label!=='string'||typeof e.data.selector!=='string')return;
  if(recording.steps.length>=95||e.data.selector.length>300||e.data.label.length>100)return;
  recording.steps.push({label:e.data.label,target:e.data.selector});
  const status=modal.querySelector<HTMLElement>('[data-record-status]');if(status)status.textContent='버튼 누르기 '+recording.steps.length+'개를 기록했습니다.';
});
document.addEventListener('dragover',e=>{
  const pair=(e.target as Element).closest('[data-pair-drop]');if(pair){e.preventDefault();pair.classList.add('dragging');return;}
  if((e.target as Element).closest('[data-drop]')){e.preventDefault();(e.target as Element).closest('[data-drop]')?.classList.add('dragging');}
});
document.addEventListener('dragleave',e=>{(e.target as Element).closest('[data-pair-drop]')?.classList.remove('dragging');});
document.addEventListener('drop',e=>{
  const zone=(e.target as Element).closest<HTMLElement>('[data-pair-drop]');if(!zone)return;
  e.preventDefault();zone.classList.remove('dragging');const side=zone.dataset.pairDrop as PairSide;
  const files=Array.from(e.dataTransfer?.files??[]),entries=Array.from(e.dataTransfer?.items??[]).map(i=>i.webkitGetAsEntry?.()).filter((x):x is FileSystemEntry=>!!x);
  if(entries.some(x=>x.isDirectory))void collectDropped(entries).then(list=>stagePair(side,list,'folder')).catch(err=>modalMessage(errText(err),true));
  else void stagePair(side,files,files.length===1&&files[0].name.toLowerCase().endsWith('.zip')?'zip':'files');
});
document.addEventListener('dragleave',e=>{(e.target as Element).closest('[data-drop]')?.classList.remove('dragging');});
document.addEventListener('drop',e=>{
  const zone=(e.target as Element).closest('[data-drop]');if(!zone)return;
  e.preventDefault();zone.classList.remove('dragging');
  const method=String(new FormData(modal!.querySelector('form')!).get('method'));
  const files=Array.from(e.dataTransfer?.files??[]);
  if(files.length===1&&files[0].name.toLowerCase().endsWith('.zip')) {
    const select=modal!.querySelector<HTMLSelectElement>('[name="method"]')!;select.value='zip';importArea('zip');void stageSource(files,'zip');
  } else {
    const entries=Array.from(e.dataTransfer?.items??[]).map(i=>i.webkitGetAsEntry?.()).filter((x):x is FileSystemEntry=>!!x);
    if(entries.some(x=>x.isDirectory)) void collectDropped(entries).then(list=>stageSource(list,'folder')).catch(err=>modalMessage(errText(err),true));
    else void stageSource(files,method==='folder'?'files':method);
  }
});
async function collectDropped(entries:FileSystemEntry[]):Promise<File[]> {
  const result:File[]=[];let bytes=0;
  async function visit(entry:FileSystemEntry,path:string):Promise<void> {
    const rel=path?path+'/'+entry.name:entry.name;
    if(excluded(rel,state.settings.includeGenerated)||(!state.settings.includeGenerated&&['node_modules','.git','dist','build','.cache'].includes(entry.name)))return;
    if(entry.isFile) {
      const f=await new Promise<File>((resolve,reject)=>(entry as FileSystemFileEntry).file(resolve,reject));
      bytes+=f.size;if(result.length>=LIMITS.files||bytes>LIMITS.total)throw Error('폴더 크기 제한을 넘었습니다.');
      Object.defineProperty(f,'webkitRelativePath',{value:rel});result.push(f);
    } else if(entry.isDirectory) {
      const reader=(entry as FileSystemDirectoryEntry).createReader();
      for(;;){const children=await new Promise<FileSystemEntry[]>((resolve,reject)=>reader.readEntries(resolve,reject));if(!children.length)break;
        for(const child of children)await visit(child,rel);}
    }
  }
  for(const entry of entries)await visit(entry,'');return result;
}
installAiUi({state:()=>state,render,tell,source:(path,line,version)=>{
  if(version===state.settings.after&&state.analysis?.changes.some(c=>c.path===path)){
    state.selectedFile=path;state.diffPage=0;state.page='overview';state.contentTab='code';state.focusLine=line;
    render();requestAnimationFrame(()=>{
      const target=app.querySelector<HTMLElement>('.product-diff [data-side="after"][data-code-line="'+line+'"]');
      if(target)target.scrollIntoView({block:'center'});else codeComparisonModal(path,line);
    });return;
  }
  const v=state.bundle?.versions.find(v=>v.id===version),f=v?.files.find(f=>f.path===path);
  if(!f?.text)return;
  const lines=f.text.split('\n'),start=Math.max(0,line-4);
  const excerpt=lines.slice(start,line+4).map((l,i)=>(start+i+1)+'  '+l).join('\n');
  showModal('분석 근거 · '+path+':'+line,modalBody('<p>'+esc(v?.label??'')+'</p><pre>'+esc(excerpt)+'</pre>',
    button('닫기','close-modal',undefined,'secondary')));
}});
await listProjects();
if(state.settings.mode==='detail')state.page='overview';
if(state.settings.selected) {
  const b=await db.projects.get(state.settings.selected);
  const restored=bundleSchema.safeParse(b);
  if(restored.success){state.bundle=restored.data;state.recheck=state.bundle.reviewSelection;if(!state.bundle.versions.some(v=>v.id===state.settings.before))state.settings.before=state.bundle.versions[0]?.id??'';
    if(!state.bundle.versions.some(v=>v.id===state.settings.after))state.settings.after=state.bundle.versions[1]?.id??'';}
  else {state.settings.selected='';state.page='home';state.error='이전 프로젝트를 열 수 없어 홈으로 이동했습니다. 저장된 원본은 유지됩니다.';}
}
const initialPage=location.hash.slice(1);
if(initialPage==='home'||pages.some(p=>p[0]===initialPage))state.page=initialPage as Page;
historyReady=true;
render();document.querySelector('#startup-status')?.remove();if(state.bundle)await analyze();
if(state.page==='recheck'&&state.bundle)await refreshRecheck();
checkDeployment();
