import './style.css';
import { bundleSchema, newBundle, now, uid, versionSchema, scenarioSchema, runResultSchema, type Bundle, type Version, type Scenario, type Step, type RecordSource, type VisualPair } from './core/contracts.ts';
import { importFiles, importZip, importGithub, githubRefs, makeFile, isText, excluded, parseExcludes, LIMITS } from './core/import.ts';
import { analyzeAsync } from './core/worker-client.ts';
import { projectInfo } from './core/project-info.ts';
import { lineDiff, alignDiff } from './core/diff.ts';
import { db, settings, saveSettings, saveProject, restoreProject, download, readText, type Settings } from './core/store.ts';
import { importTrace, makeDemoEvents, toCsv, latestRun } from './core/results.ts';
import { compareVisual, readImage } from './core/visual.ts';
import { issuesFor } from './core/issues.ts';
import { makeReport } from './core/report.ts';
import { aiSuggestionSchema, reviewPrompt } from './core/ai-review.ts';
import { shell, blankScenario } from './ui/views.ts';
import { currentVersions, activeVisual, pages, type ViewState, type Page, type Example } from './ui/state.ts';
import { esc, icon, button, field, input, select, number, date } from './ui/components.ts';

const app=document.querySelector<HTMLDivElement>('#app')!, overlay=document.querySelector<HTMLDivElement>('#overlay')!;
const toast=document.querySelector<HTMLDivElement>('#toast')!;
let state:ViewState={settings:await settings(),projects:[],page:'overview',progress:null,busy:'',error:'',selectedFile:'',
  diffMode:'split',diffPage:0,ignoreWhitespace:false,search:'',changeFilter:'all',scenarioId:'',issueFilter:'all',source:'user',feature:'',level:'',
  traceProject:'',traceBefore:'',traceAfter:'',traceFrom:'',traceTo:'',
  bridgeConnected:false,
  visualId:'',visualThreshold:0.1,visualMode:'slider',slider:50};
let analysisToken=0, visualToken=0, toastTimer:ReturnType<typeof setTimeout>, modal:HTMLDialogElement|undefined;
let stagedFiles:Version['files']|undefined, stagedOrigin='', draft:Scenario|undefined, refs:Awaited<ReturnType<typeof githubRefs>>|undefined;
let catalog:Example[]|undefined;
let bridge:{port:number;token:string;versions:string[]}|undefined, bridgeRunning=false;
let timerStart:number|undefined, timerInterval:ReturnType<typeof setInterval>|undefined, timerActions=0;
const errText=(e:unknown) => e instanceof Error?e.message:String(e);
function tell(message:string, error=false) {
  toast.className=error?'toast error-toast':'toast'; toast.textContent=message; clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{toast.textContent='';toast.className='';},4500);
}
function render() {
  document.documentElement.dataset.theme=state.settings.theme;
  app.innerHTML=shell(state);
}
async function listProjects() {
  state.projects=(await db.projects.toArray()).map(b=>b.project).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}
async function persist() {
  if (state.bundle) await saveProject(state.bundle);
  await saveSettings(state.settings); await listProjects();
}
function closeModal() {clearInterval(timerInterval);timerStart=undefined;timerActions=0;if (modal) {modal.close();modal.remove();modal=undefined;} overlay.innerHTML='';}
function showModal(title:string, body:string, wide=false) {
  closeModal();
  overlay.innerHTML='<dialog class="modal '+(wide?'wide':'')+'" aria-labelledby="modal-title"><div class="modal-head"><h2 id="modal-title">'+esc(title)+'</h2>'+
    '<button type="button" class="icon-btn" data-action="close-modal" aria-label="닫기">'+icon('close')+'</button></div>'+body+'</dialog>';
  modal=overlay.querySelector('dialog')!;
  modal.addEventListener('close',()=>{if (modal && !modal.open) {clearInterval(timerInterval);timerStart=undefined;timerActions=0;modal.remove();modal=undefined;overlay.innerHTML='';}});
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
  const stored=await db.projects.get(id); if (!stored) throw Error('프로젝트를 찾지 못했습니다.');
  const b=bundleSchema.parse(stored);
  state.bundle=b; state.settings.selected=id;
  state.settings.before=b.versions[0]?.id??''; state.settings.after=b.versions[1]?.id??'';
  state.selectedFile='';state.scenarioId='';state.visualId='';state.visualResult=undefined;state.error='';state.page='overview';
  closeModal(); await saveSettings(state.settings); await analyze(); render();
}
async function analyze() {
  const token=++analysisToken; state.analysis=undefined;state.error='';state.progress=null;
  const {before,after}=currentVersions(state);
  if (!before || !after) {render();return;}
  state.progress=0; render();
  try {
    const result=await analyzeAsync(before,after,n=>{if(token===analysisToken) {
      state.progress=n; const p=app.querySelector('.progress-text'); if(p) p.textContent='분석 '+n+'%';
    }});
    if(token!==analysisToken)return;
    state.analysis=result; state.selectedFile=result.changes[0]?.path??'';
  } catch(e) {if(token===analysisToken)state.error=errText(e);}
  finally {if(token===analysisToken){state.progress=null;render();}}
}
function projectModal() {
  const rows=state.projects.map(p=>'<div class="project-row"><button class="project-entry" data-action="select-project" data-id="'+esc(p.id)+'">'+icon('folder')+
    '<span><strong>'+esc(p.name)+'</strong><small>'+esc(date(p.updatedAt))+'</small></span></button>'+
    button('내보내기','export-by-id','download','quiet','data-id="'+esc(p.id)+'"')+
    button('삭제','delete-project','trash','quiet','data-id="'+esc(p.id)+'"')+'</div>').join('');
  showModal('프로젝트 관리',modalBody(rows||'<p class="muted">저장된 프로젝트가 없습니다.</p>',
    button('시험 프로젝트','examples','folder','quiet')+(state.bundle?button('버전 관리','manage-versions','branch'):'')+
    button('백업 복원','restore-project','upload')+button('새 프로젝트','new-project','plus','primary')));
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
  showModal('로컬 실행기 연결',form('bridge',field('포트',input('port',String(bridge?.port??4178),'type="number" min="1024" max="65535" required'))+
    field('연결 코드',input('token','','type="password" required autocomplete="off" placeholder="로컬 실행기에 표시된 코드"'))+
    '<p class="muted">실행기에서 두 폴더와 버전 ID, 이 사이트의 origin을 지정한 뒤 연결하세요. 연결 코드는 이 화면에서만 유지됩니다.</p>'+
    '<pre>'+esc('npm run bridge -- --trust --before-root "이전폴더" --after-root "이후폴더" --before-id '+(state.settings.before||'이전ID')+
      ' --after-id '+(state.settings.after||'이후ID')+' --origin '+location.origin)+'</pre>'+messageBox,
    (bridge?button('연결 해제','disconnect-bridge','close','quiet'):'')+cancel()+submit('연결 확인')));
}
async function bridgeRequest(route:string, method='GET', body?:unknown, connection=bridge) {
  if(!connection)throw Error('로컬 실행기를 먼저 연결하세요.');
  let r:Response;
  try {r=await fetch('http://127.0.0.1:'+connection.port+route,{method,headers:{'Content-Type':'application/json','X-PatchScope-Token':connection.token},
    ...(body?{body:JSON.stringify(body)}:{})});}
  catch {throw Error('로컬 실행기에 연결하지 못했습니다. 실행 상태, origin, 포트 및 브라우저의 로컬 네트워크 권한을 확인하세요.');}
  const json=await r.json();if(!r.ok)throw Error(json.error||'실행기 응답 오류');return json;
}
async function runBridge(repeat=1) {
  const b=state.bundle,{before,after}=currentVersions(state);
  if(!b||!before||!after||!b.scenarios.length)throw Error('프로젝트, 두 버전과 시나리오를 먼저 등록하세요.');
  if(!bridge || ![before.id,after.id].every(id=>bridge!.versions.includes(id)))throw Error('선택한 버전과 연결된 실행기의 ID가 일치해야 합니다.');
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
function versionModal() {
  if (!state.bundle) {newProjectModal();return;}
  stagedFiles=undefined;stagedOrigin='';refs=undefined;
  showModal('버전 등록',form('version',
    field('버전 이름',input('label','','required maxlength="120" placeholder="예: v1.2.0"'))+
    field('가져올 방식',select('method','folder',[['folder','프로젝트 폴더'],['zip','ZIP 파일'],['files','개별 파일'],['github','공개 GitHub 저장소']],'data-change="import-method"'))+
    '<div data-import-area><div class="dropzone" data-drop="source">'+icon('upload',23)+'<span>폴더를 선택하거나 파일을 끌어 놓으세요.</span>'+
    '<label class="btn secondary">폴더 선택<input class="sr-only" type="file" name="source" webkitdirectory multiple data-input="source"></label></div></div>'+
    '<div data-staged></div>'+messageBox,cancel()+submit('버전 저장')),true);
}
function importArea(method:string) {
  const area=modal?.querySelector<HTMLElement>('[data-import-area]'); if(!area)return;
  stagedFiles=undefined;stagedOrigin='';refs=undefined;
  const staged=modal?.querySelector('[data-staged]');if(staged)staged.innerHTML='';
  if(method==='github') area.innerHTML=field('저장소 URL',input('repo','','type="url" placeholder="https://github.com/owner/repo"'))+
    button('버전 목록 조회','github-refs','branch')+'<div data-refs></div>';
  else {
    const attr=method==='folder'?'webkitdirectory multiple':method==='files'?'multiple':'accept=".zip,application/zip"';
    area.innerHTML='<div class="dropzone" data-drop="source">'+icon('upload',23)+'<span>파일을 선택하거나 끌어 놓으세요.</span><label class="btn secondary">'+
      (method==='folder'?'폴더 선택':'파일 선택')+'<input class="sr-only" type="file" '+attr+' data-input="source"></label></div>';
  }
}
async function stageSource(files:File[], method:string) {
  if (!files.length)return;
  stagedFiles=undefined;modalMessage('파일을 읽는 중입니다.');
  try {
    const progress=(n:number)=>modalMessage(n+'개 파일 처리 중');
    const patterns=parseExcludes(state.settings.excludePatterns);
    stagedFiles=method==='zip'?await importZip(files[0],state.settings.includeGenerated,progress,patterns):await importFiles(files,state.settings.includeGenerated,progress,patterns);
    stagedOrigin=method==='zip'?'ZIP · '+files[0].name:method==='folder'?'폴더 · '+(files[0].webkitRelativePath.split('/')[0]||'선택 폴더'):'개별 파일';
    showStaged();
  } catch(e) {modalMessage(errText(e),true);}
}
function showStaged() {
  if(!stagedFiles)return;
  const info=projectInfo(stagedFiles), box=modal?.querySelector<HTMLElement>('[data-staged]');
  if(box)box.innerHTML='<div class="import-summary"><strong>'+icon('check',16)+' '+stagedFiles.length+'개 파일 준비</strong><p>'+
    esc(info.languages.slice(0,5).map(([l,n])=>l+' '+n).join(' · '))+'</p><small>진입점 '+esc(info.entries.slice(0,4).join(', ')||'확인되지 않음')+
    ' · 의존성 '+info.dependencies.length+'개'+(info.name?' · '+esc(info.name)+' '+esc(info.version):'')+
    ' · 바이너리·미지원 텍스트 '+info.unreadable+'개</small><p>JS·TS 구문과 함수, HTML·CSS 참조 및 JSON 설정을 분석합니다. 기타 텍스트는 줄 단위로 비교합니다.</p></div>';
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
  stagedFiles=undefined;modalMessage('공개 파일을 읽는 중입니다.');
  try {stagedFiles=await importGithub(repo,ref,state.settings.includeGenerated,n=>modalMessage(n+'개 파일 처리 중'),parseExcludes(state.settings.excludePatterns));stagedOrigin='GitHub · '+repo+' @ '+ref;showStaged();}
  catch(e){modalMessage(errText(e),true);}
}
async function exampleModal() {
  showModal('시험 프로젝트',modalBody('<p>시험용 복사본과 실제 실행 결과를 작업 공간에 불러옵니다.</p><div data-catalog>목록을 읽는 중입니다.</div>'));
  try {
    if(!catalog) {const r=await fetch(new URL('examples/catalog.json',document.baseURI));if(!r.ok)throw Error('시험 목록을 읽지 못했습니다.');catalog=await r.json();}
    const box=modal!.querySelector<HTMLElement>('[data-catalog]')!;
    box.innerHTML=catalog!.map(c=>'<button class="catalog-row" data-action="load-example" data-id="'+esc(c.id)+'">'+icon('folder')+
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
  showModal('시나리오 편집',form('scenario',field('시나리오 이름',input('name',s.name,'required maxlength="120"'))+
    '<div class="two-fields">'+field('화면 너비',input('width',String(s.viewport.width),'type="number" min="320" max="3840" required'))+
    field('화면 높이',input('height',String(s.viewport.height),'type="number" min="320" max="2160" required'))+'</div>'+
    '<div class="step-list">'+steps+'</div>'+button('단계 추가','step-add','plus')+messageBox,
    (state.bundle?.scenarios.some(x=>x.id===s.id)?button('복제','duplicate-scenario','copy','quiet')+button('삭제','delete-scenario','trash','quiet'):'')+cancel()+submit('시나리오 저장')),true);
}
function scenarioImportModal() {
  if(!state.bundle){newProjectModal();return;}
  showModal('시나리오 가져오기',form('import-scenarios',
    field('시나리오 JSON','<input type="file" name="file" accept=".json,application/json" required>')+
    '<p class="muted">저장한 시나리오 또는 기록기로 만든 JSON을 추가합니다. 기존 항목은 유지합니다.</p>'+messageBox,cancel()+submit('가져오기')));
}
function uploadRunModal() {
  if(!state.bundle){newProjectModal();return;}
  const opts:[string,string][]=state.bundle.versions.map(v=>[v.id,v.label]);
  showModal('실행 결과 가져오기',form('run',field('결과를 연결할 버전',select('version',state.settings.after,opts))+
    field('실행 결과 JSON','<input type="file" name="file" accept=".json,application/json" required>')+
    '<p class="muted">다른 버전 ID의 결과는 선택한 버전에 연결됩니다. 시나리오와 실행 환경을 확인하세요.</p>'+messageBox,cancel()+submit('가져오기')));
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
  showModal('실행 화면 가져오기',form('visual-run',field('동일 시나리오',select('id','',pairs.map(c=>[c.id,c.name])))+
    (pairs.length?'':'<p class="muted">두 버전의 동일 시나리오에 저장된 스크린샷이 필요합니다.</p>')+messageBox,cancel()+(pairs.length?submit('비교 추가'):'')));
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
  const text=after?.files.find(f=>f.path===i.file)?.text;
  const snippet=text&&i.line?text.split('\n').slice(Math.max(0,i.line-4),i.line+3).map((l,n)=>String(Math.max(1,i.line-3)+n).padStart(4)+'  '+l).join('\n'):'';
  showModal('문제 상세',form('issue','<input type="hidden" name="key" value="'+esc(key)+'"><h3>'+esc(i.title)+'</h3><p>'+esc(i.evidence)+'</p>'+
    '<p>위치 · '+esc(i.file||'확인되지 않음')+(i.line?':'+i.line:'')+'</p>'+
    (i.candidate?'<p class="notice warn">관련 후보 · '+esc(i.candidate)+' · 원인은 추가 확인이 필요합니다.</p>':'')+
    (snippet?'<pre>'+esc(snippet)+'</pre>':'')+
    (ai?'<p class="notice warn">AI 검토 제안 · 미확인</p><p>'+esc(ai.hypothesis)+'</p><p>재시험 · '+esc(ai.test)+'</p>':'')+
    button('AI 검토','ai-review','issue','secondary','data-key="'+esc(key)+'"')+
    (i.file?button('코드 비교 열기','issue-code','code','secondary','data-path="'+esc(i.file)+'" data-line="'+i.line+'"'):'')+
    (i.scenario?button('테스트 열기','issue-test','test','secondary','data-id="'+esc(i.scenario)+'"'):'')+
    field('검토 상태',select('status',saved?.status??'open',[['open','미검토'],['review','검토 중'],['fixed','수정 확인']]))+
    field('메모','<textarea name="note" maxlength="1000">'+esc(saved?.note??'')+'</textarea>'),cancel()+submit('검토 저장')),true);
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
  return makeReport(state.bundle,state.settings.before,state.settings.after,state.analysis);
}
async function handleAction(el:HTMLElement) {
  const a=el.dataset.action, id=el.dataset.id??'';
  if(a==='navigate') {const p=el.dataset.page as Page;if(pages.some(x=>x[0]===p)){state.page=p;render();}return;}
  if(a?.startsWith('go-')) {
    const map:Record<string,Page>={'go-report':'report','go-code':'code','go-tests':'tests','go-issues':'issues'};
    if(map[a]) {state.page=map[a];render();}return;
  }
  switch(a) {
    case 'close-modal':closeModal();break;
    case 'clear-error':state.error='';render();break;
    case 'theme':state.settings.theme=state.settings.theme==='light'?'dark':'light';await saveSettings(state.settings);render();break;
    case 'projects':await listProjects();projectModal();break;
    case 'new-project':newProjectModal();break;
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
    case 'issue-code': {
      const path=el.dataset.path??'';const change=state.analysis?.changes.find(c=>c.path===path);
      if(!change){tell('해당 파일은 변경 목록에 없습니다. 위 코드 발췌를 확인하세요.');break;}
      state.selectedFile=path;state.diffPage=0;state.page='code';closeModal();render();scrollToCode(Number(el.dataset.line)||1);break;
    }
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
  if(el.dataset.input==='source' && el instanceof HTMLInputElement) {void stageSource(Array.from(el.files??[]),String(new FormData(modal!.querySelector('form')!).get('method')));return;}
  const change=el.dataset.change;if(!change)return;
  void (async()=>{
    if(change==='import-method'){importArea(el.value);return;}
    if(change==='before'||change==='after') {
      state.settings[change]=el.value;state.selectedFile='';await saveSettings(state.settings);await analyze();return;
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
  if(el.dataset.change==='file-search') {
    state.search=el.value;clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>{const pos=el.selectionStart;state.selectedFile='';render();
      const n=app.querySelector<HTMLInputElement>('[data-change="file-search"]');n?.focus();if(n&&pos!==null)n.setSelectionRange(pos,pos);},180);
  }
  if(el.dataset.change==='slider') {el.dispatchEvent(new Event('change',{bubbles:true}));}
});
document.addEventListener('scroll',e=>{
  const pane=e.target;
  if(!(pane instanceof HTMLElement)||!pane.parentElement?.classList.contains('split'))return;
  for(const other of pane.parentElement.children)if(other instanceof HTMLElement&&other!==pane&&Math.abs(other.scrollTop-pane.scrollTop)>1)other.scrollTop=pane.scrollTop;
},true);
document.addEventListener('submit',e=>{
  const f=e.target as HTMLFormElement, kind=f.dataset.form;if(!kind)return;
  e.preventDefault();const fd=new FormData(f), val=(key:string)=>String(fd.get(key)??'').trim();
  const file=(key='file')=>{const x=fd.get(key);if(!(x instanceof File)||!x.size)throw Error('파일을 선택하세요.');return x;};
  void (async()=>{
    if(kind==='new-project') {
      const b=newBundle(val('name'));await saveProject(b);await listProjects();state.bundle=b;state.settings.selected=b.project.id;
      state.settings.before='';state.settings.after='';state.page='overview';state.analysis=undefined;state.error='';
      await saveSettings(state.settings);render();versionModal();return;
    }
    if(kind==='version') {
      if(!state.bundle||!stagedFiles?.length)throw Error('버전 소스 파일을 먼저 선택하세요.');
      const v=versionSchema.parse({id:uid(),label:val('label'),createdAt:now(),origin:stagedOrigin,files:stagedFiles});
      state.bundle.versions.push(v);
      if(!state.settings.before)state.settings.before=v.id;else state.settings.after=v.id;
      await persist();closeModal();render();await analyze();tell('버전을 저장했습니다.');return;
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
      else if(state.bundle && k==='scenario') {state.bundle.scenarios=state.bundle.scenarios.filter(x=>x.id!==id);state.scenarioId='';await persist();closeModal();render();}
      else if(state.bundle && k==='version') {
        const b=state.bundle;b.versions=b.versions.filter(x=>x.id!==id);b.runs=b.runs.filter(x=>x.versionId!==id);b.events=b.events.filter(x=>x.version!==id);
        if(state.settings.before===id)state.settings.before=b.versions[0]?.id??'';
        if(state.settings.after===id)state.settings.after=b.versions.find(v=>v.id!==state.settings.before)?.id??'';
        await persist();closeModal();await analyze();versionsModal();
      }
      else if(state.bundle && k==='visual') {state.bundle.visuals=state.bundle.visuals.filter(x=>x.id!==id);state.visualId='';state.visualResult=undefined;await persist();closeModal();render();}
      tell('삭제했습니다.');return;
    }
  })().catch(e=>{modalMessage(errText(e),true);tell(errText(e),true);});
});
document.addEventListener('dragover',e=>{if((e.target as Element).closest('[data-drop]')){e.preventDefault();(e.target as Element).closest('[data-drop]')?.classList.add('dragging');}});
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
await listProjects();
if(state.settings.selected) {
  const b=await db.projects.get(state.settings.selected);
  if(b){state.bundle=b;if(!b.versions.some(v=>v.id===state.settings.before))state.settings.before=b.versions[0]?.id??'';
    if(!b.versions.some(v=>v.id===state.settings.after))state.settings.after=b.versions[1]?.id??'';}
}
render();if(state.bundle)await analyze();
