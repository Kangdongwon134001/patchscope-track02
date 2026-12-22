'use strict';
const $=id=>document.getElementById(id), M=Masil.modes, N=Masil.names;
const storageKey='quiz-validation-local-r2', main=$('main');
const defaults=()=>Object.fromEntries(M.map(m=>[m,{level:1,revision:1}]));
let settings=defaults(), records=[], saved=false, imported=[], importOrigin='', dataset='local', view='play', mode='water', level=1, studioMode='water', game=null, selected=null, waterRound=0;
try {
  const previous=JSON.parse(localStorage.getItem(storageKey)||'null');
  if(previous && Array.isArray(previous.records)) {
    records=Masil.cleanRecords(previous.records);
    for(const m of M) if(previous.settings?.[m] && [1,2,3].includes(previous.settings[m].level) && Number.isInteger(previous.settings[m].revision) && previous.settings[m].revision>=1 && previous.settings[m].revision<=10000) settings[m]=previous.settings[m];
    saved=true;
  }
} catch(_) { /* 저장소가 차단되었거나 기록 형식이 맞지 않으면 현재 화면에서만 사용 */ }
level=settings[mode].level; $('remember').checked=saved;
function persist(){
  if(!saved) return;
  try {localStorage.setItem(storageKey,JSON.stringify({records,settings}));}
  catch(_) {saved=false;$('remember').checked=false;announce('저장 공간을 사용할 수 없어 현재 화면에서만 기록합니다.');}
}
function announce(s){$('live').textContent=s;}
$('remember').addEventListener('change',()=>{
  saved=$('remember').checked;
  if(saved) persist();
  else {try{localStorage.removeItem(storageKey);}catch(_){} announce('기기 저장을 해제했습니다. 현재 화면의 기록은 유지됩니다.');}
});
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function btn(label,action,extra='',cls=''){return `<button type="button" class="btn ${cls}" data-action="${action}" ${extra}>${label}</button>`;}
function minutes(ms){return (ms/1000).toLocaleString('ko-KR',{maximumFractionDigits:1})+'초';}
function percent(a,b){return b?Math.round(100*a/b)+'%':'—';}
function now(){return performance.now();}
function pauseClock(){if(game && game.since!==null){game.elapsed+=now()-game.since;game.since=null;}}
function resumeClock(){if(game && game.since===null && !document.hidden) game.since=now();}
document.addEventListener('visibilitychange',()=>document.hidden?pauseClock():resumeClock());
window.addEventListener('blur',pauseClock); window.addEventListener('focus',resumeClock);
function finish(outcome){
  if(!game) return;
  pauseClock();
  records.push({id:globalThis.crypto?.randomUUID?.() || 'run-'+Date.now()+'-'+Math.random().toString(36).slice(2),mode:game.mode,level:game.level,revision:game.revision,
    trace:QuizTrace.snapshot(game.trace,outcome),outcome,activeMs:Math.min(86400000,Math.max(0,Math.round(game.elapsed))),errors:game.errors,hints:game.hints,moves:game.moves,undos:game.undos,errorKinds:game.errorKinds});
  if(records.length>10000) records=records.slice(-10000);
  game=null;selected=null;persist();
}
function navigate(v){
  if(!['play','personal','studio'].includes(v)) v='play';
  if(view==='play' && v!=='play' && game){
    if(!window.confirm('진행 중인 판을 그만하고 이동할까요?')){history.replaceState(null,'','#play');return;}
    finish('abandoned');
  }
  if(v==='play' && view!=='play'){level=settings[mode].level;completed=null;waterRound=0;}
  view=v; if(location.hash!=='#'+v) history.replaceState(null,'','#'+v);
  render(); main.focus({preventScroll:true});
}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.view)));
document.querySelector('.brand').addEventListener('click',e=>{e.preventDefault();navigate('play');});
window.addEventListener('hashchange',()=>navigate(location.hash.slice(1)));
function selectMode(m){if(game) finish('abandoned');mode=m;level=settings[m].level;selected=null;waterRound=0;render();}
function start(){
  if(game) finish('abandoned');
  game={trace:QuizTrace.begin(mode),mode,level,revision:settings[mode].revision,elapsed:0,since:document.hidden?null:now(),errors:0,hints:0,moves:0,undos:0,history:[],lastMove:null,errorKinds:{},phase:'playing',first:null,matched:[],cursor:0,message:'',board:null};
  if(mode==='water') game.board=Masil.waterBoard(level,waterRound);
  if(mode==='match') game.board=Masil.cards(level);
  if(mode==='sequence'){game.board=Masil.sequence(level);game.phase='study';}
  selected=null;render();
}
function error(kind){QuizTrace.error(game.trace);game.errors++;game.errorKinds[kind]=(game.errorKinds[kind]||0)+1;}
function markComplete(){
  const result={errors:game.errors,hints:game.hints,moves:game.moves}; finish('completed');
  completed=result;render();announce('한 판을 마쳤습니다.');
}
let completed=null;
const modeIcons={water:'<svg viewBox="0 0 24 24"><path d="M6 3h5v4l1 2v11H5V9l1-2zM15 5h4v3l1 2v10h-6V10l1-2zM5 14h7m2 1h6"/></svg>',
  match:'<svg viewBox="0 0 24 24"><rect x="3" y="4" width="8" height="8" rx="2"/><rect x="13" y="12" width="8" height="8" rx="2"/><path d="M16 4v5m-2.5-2.5h5M6 16l3 3m0-3-3 3"/></svg>',
  sequence:'<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2.5"/><circle cx="12" cy="12" r="2.5"/><circle cx="19" cy="12" r="2.5"/><path d="M5 5h14m-2-2 2 2-2 2"/></svg>'};
function renderPlay(){
  const descriptions={water:'같은 색과 모양을 한 병에 모아요.',match:'같은 모양 두 개를 골라요.',sequence:'보여 준 모양의 순서를 맞춰요.'};
  const modeButtons=M.map(m=>`<button class="mode mode-${m}" data-action="mode" data-mode="${m}" aria-pressed="${m===mode}" ${game?'disabled':''}><span class="mode-icon" aria-hidden="true">${modeIcons[m]}</span><span class="mode-copy"><strong>${N[m]}</strong><small>${descriptions[m]}</small></span>${m===mode?'<span class="mode-state" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg></span>':''}</button>`).join('');
  let content='';
  if(!game){
    content=`<section class="board play-feature">
      <div class="feature-copy">
        <h2>${completed?'한 판을 마쳤어요':N[mode]}</h2>
        <p class="muted">${completed?'완료 기록 추가':descriptions[mode]+' <span class="feature-note">시간 제한 없음</span>'}</p>
        <div class="feature-actions">
          <div class="settings"><label for="level">시작 단계</label><select id="level">${[1,2,3].map(l=>`<option value="${l}" ${l===level?'selected':''}>${l}단계</option>`).join('')}</select></div>
          ${completed&&mode==='water'?btn('다음 판','next','','primary')+btn('다시 시작','start'):btn(completed?'다시 시작':'시작하기','start','','primary')}
        </div>
      </div><div class="feature-visual">${masilArt(mode)}</div>
    </section>`;
  } else if(mode==='water') {
    const bottles=game.board.bottles.map((b,i)=>{
      const label=b.length?b.map(c=>Masil.colorNames[c]).join(', '):'빈 병';
      const motion=game.lastMove?.from===i?' pour-source':game.lastMove?.to===i?' pour-target':'';
      return `<button class="bottle-btn${motion}" data-action="bottle" data-index="${i}" data-key="b${i}" aria-pressed="${selected===i}" aria-label="${i+1}번 병, 아래부터 ${label}">${masilBottle(b,game.board.capacity,i)}<span>${i+1}번</span></button>`;
    }).join('');
    const guide=selected===null?'먼저 물이 있는 병을 눌러 주세요.':`${selected+1}번 병을 골랐어요. 위쪽 색이 같고 공간이 남은 병이나 빈 병을 눌러 주세요.`;
    content=`<p class="stage-guide">${guide}</p><div class="game-area"><div class="bottles">${bottles}</div></div>`;
  } else if(mode==='match') {
    content=`<div class="game-area"><div class="tiles">${game.board.map((c,i)=>`<button class="tile ${game.matched.includes(i)?'done':''}" data-action="card" data-index="${i}" data-key="c${i}" aria-pressed="${game.first===i}" aria-label="${i+1}번, ${Masil.symbols[c]}" ${game.matched.includes(i)?'disabled':''}>${Masil.symbols[c]}</button>`).join('')}</div></div><p class="small">같은 모양을 두 번 골라 짝을 완성하세요.</p>`;
  } else {
    const study=game.phase==='study';
    content=`<div class="game-area"><div>${study?`<p>아래 순서를 살펴보세요.</p><div class="sequence-display">${game.board.map(c=>Masil.symbols[c]).join(' ')}</div>${btn('준비됐어요','ready','','primary')}`:`<p>기억한 순서대로 모양을 고르세요. ${game.cursor} / ${game.board.length}</p><div class="tiles">${Masil.symbols.map((s,i)=>`<button class="tile" data-action="symbol" data-index="${i}" data-key="s${i}" aria-label="모양 ${s}">${s}</button>`).join('')}</div>`}</div></div>`;
  }
  const controls=game?`<div class="controlbar"><div class="actions">${mode==='water'?btn('한 수 되돌리기','undo',game.history.length?'':'disabled'):''}${btn('힌트','hint')}${btn('다시 시작','restart')}</div>${btn('그만하기','stop')}</div>`:'';
  const board=game?`<section class="board play-board"><div class="boardhead"><div><h2>${N[mode]}</h2><p class="muted">${descriptions[mode]}</p></div><span class="pill">${level}단계${mode==='water'?' · '+(waterRound+1)+'판':''}</span></div>
    ${content}${controls}<p class="notice" role="status">${esc(game.message||'')}</p></section>`:content;
  return `<div class="pagehead game-heading"><h1>오늘의 놀이</h1></div>
    <div class="game-shell">${board}
      ${game?'':`<section class="game-library"><div class="library-head"><h2>놀이 고르기</h2><span>3가지 놀이</span></div>
        <div class="mode-list">${modeButtons}</div>${game?'<p class="small">다른 놀이는 그만하기를 누른 뒤 고를 수 있어요.</p>':''}
      </section>`}
    </div>`;
}
function playAction(action,el){
  const i=Number(el.dataset.index);
  if(action==='mode') {completed=null;selectMode(el.dataset.mode);return;}
  if(action==='next' && mode==='water'){waterRound++;completed=null;start();return;}
  if(action==='start' || action==='restart'){completed=null;start();return;}
  if(action==='stop'){finish('abandoned');completed=null;render();return;}
  if(!game) return;
  game.lastMove=null;
  if(action==='undo' && mode==='water' && game.history.length){
    game.board.bottles=game.history.pop();game.undos++;selected=null;game.message='한 수를 되돌렸습니다.';render();announce(game.message);return;
  }
  if(action==='ready'){game.phase='input';QuizTrace.enter(game.trace,'sequence-input');game.message='순서대로 골라 주세요.';render();return;}
  if(action==='hint'){
    game.hints++;
    if(mode==='water') {const h=Masil.hint(game.board.bottles,game.board.capacity);game.message=h?`${h.from+1}번 병에서 ${h.to+1}번 병으로 옮겨 보세요.`:'해결 경로를 찾지 못했어요. 한 수를 되돌리거나 다시 시작하세요.';}
    else if(mode==='match'){const a=game.board.findIndex((_,k)=>!game.matched.includes(k)); const b=game.board.findIndex((c,k)=>k!==a&&!game.matched.includes(k)&&c===game.board[a]);game.message=b>=0?`${a+1}번과 ${b+1}번이 짝이에요.`:'모든 짝을 확인했습니다.';}
    else {game.message=game.phase==='study'?'준비됐어요를 누르면 입력을 시작합니다.':`다음 모양은 ${Masil.symbols[game.board[game.cursor]]}입니다.`;}
    render();announce(game.message);return;
  }
  if(action==='bottle' && mode==='water'){
    const b=game.board;
    if(selected===null){if(b.bottles[i].length){selected=i;QuizTrace.enter(game.trace,'select-target');game.message='받을 병을 골라 주세요.';}else game.message='물이 있는 병을 먼저 골라 주세요.';}
    else if(selected===i){selected=null;QuizTrace.enter(game.trace,'select-source');game.message='선택을 취소했습니다.';}
    else {const next=Masil.pour(b.bottles,b.capacity,selected,i);game.moves++;
      if(next){game.history.push(b.bottles.map(x=>x.slice()));if(game.history.length>500)game.history.shift();
        const source=b.bottles[selected];game.lastMove={from:selected,to:i,color:Masil.colors[source[source.length-1]]};
        b.bottles=next;game.message='물을 옮겼습니다.';selected=null;if(Masil.solved(next,b.capacity)){markComplete();return;}}
      else{error(b.bottles[i].length>=b.capacity?'full':'color');game.message=b.bottles[i].length>=b.capacity?'받을 병이 가득 찼어요. 빈 병이나 공간이 남은 병을 골라 주세요.':'위쪽 색이 같거나 빈 병을 골라 주세요.';selected=null;}
      if(game)QuizTrace.enter(game.trace,'select-source');}
  }
  if(action==='card' && mode==='match' && !game.matched.includes(i)){
    if(game.first===null){game.first=i;QuizTrace.enter(game.trace,'match-second');game.message='같은 모양을 하나 더 골라 주세요.';}
    else if(game.first===i){game.first=null;QuizTrace.enter(game.trace,'match-first');game.message='선택을 취소했습니다.';}
    else{game.moves++;if(game.board[game.first]===game.board[i]){game.matched.push(game.first,i);game.message='짝을 찾았습니다.';}else{error('pair');game.message='다른 모양이에요. 다시 골라 주세요.';}game.first=null;QuizTrace.enter(game.trace,'match-first');
      if(game.matched.length===game.board.length){markComplete();return;}}
  }
  if(action==='symbol' && mode==='sequence' && game.phase==='input'){
    game.moves++;if(game.board[game.cursor]===i){game.cursor++;game.message='맞았습니다.';if(game.cursor===game.board.length){markComplete();return;}}
    else{error('sequence');game.cursor=0;game.message='처음부터 다시 골라 주세요. 힌트를 써도 좋아요.';}
  }
  const key=el.dataset.key; render();
  if(mode==='water' && game?.lastMove) showPour(game.lastMove);
  if(key) main.querySelector(`[data-key="${key}"]:not(:disabled)`)?.focus({preventScroll:true});
  if(game?.message) announce(game.message);
}
function showPour(move){
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const area=main.querySelector('.game-area'), source=main.querySelector(`[data-key="b${move.from}"] .bottle-figure`),
    target=main.querySelector(`[data-key="b${move.to}"] .bottle-figure`);
  if(!area||!source||!target)return;
  const a=area.getBoundingClientRect(),s=source.getBoundingClientRect(),t=target.getBoundingClientRect();
  const sx=s.left+s.width/2-a.left,sy=s.top+7-a.top,tx=t.left+t.width/2-a.left,ty=t.top+7-a.top;
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.classList.add('pour-stream');svg.setAttribute('viewBox',`0 0 ${a.width} ${a.height}`);svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',`M ${sx} ${sy} Q ${(sx+tx)/2} ${Math.max(2,Math.min(sy,ty)-22)} ${tx} ${ty}`);
  for(const [k,v] of Object.entries({stroke:move.color,'stroke-width':'5',fill:'none','stroke-linecap':'round',pathLength:'1','stroke-dasharray':'1'}))path.setAttribute(k,v);
  svg.append(path);area.append(svg);
  if(path.animate){const animation=path.animate([{strokeDashoffset:'1',opacity:.9},{strokeDashoffset:'0',opacity:.9,offset:.72},{strokeDashoffset:'0',opacity:0}],{duration:320,easing:'ease-out'});animation.onfinish=()=>svg.remove();}
  else svg.remove();
}
function table(groups){
  if(!groups.length) return '<p class="empty">아직 기록이 없습니다. 놀이를 한 판 체험해 주세요.</p>';
  return `<div class="tablewrap"><table><thead><tr><th>놀이 / 설정</th><th>기록</th><th>완료</th><th>오류 발생</th><th>힌트 사용</th><th>시간 중앙값</th></tr></thead><tbody>${groups.map(g=>`<tr><td><b>${N[g.mode]}</b><br><span class="small">${g.level}단계 · 버전 ${g.revision}</span></td><td data-label="기록">${g.n}회</td><td data-label="완료">${percent(g.completed,g.n)}</td><td data-label="오류 발생">${percent(g.withErrors,g.n)}</td><td data-label="힌트 사용">${percent(g.withHints,g.n)}</td><td data-label="시간 중앙값">${minutes(g.medianMs)}</td></tr>`).join('')}</tbody></table></div>`;
}
function renderPersonal(){
  const groups=Masil.summarize(records), trends=Masil.trends(records);
  return `<div class="pagehead"><h1>내 플레이 기록</h1></div>
  <section class="section"><h2>놀이별 기록</h2>${table(groups)}</section>
  <section class="section"><h2>상세 분석</h2>
  ${trends.length?trends.map(g=>`<div class="insight"><b>${N[g.mode]} · ${g.level}단계 · 버전 ${g.revision}</b><p>${g.n<6?'같은 설정의 기록이 6회 쌓이면 처음 3판과 최근 3판을 비교합니다.':`처음 3판 중 오류 ${g.early.errors}판, 최근 3판 중 오류 ${g.recent.errors}판입니다. 힌트 사용은 ${g.early.hints}판에서 ${g.recent.hints}판으로 바뀌었습니다.`}</p>${g.recent && (g.recent.errors>=2||g.recent.hints>=2)?'<p>다음 판에서 힌트 또는 낮은 단계 선택 가능</p>':''}</div>`).join(''):'<p class="empty">분석 기록 없음</p>'}
  <p class="small statusline">의학적 진단 기능 없음</p></section>`;
}
function activeRows(){return dataset==='demo'?Masil.demo():dataset==='import'?imported:records;}
function errorBreakdown(g){return Object.entries(g.errorKinds).filter(([,n])=>n>0).map(([k,n])=>`${Masil.errorLabels[k]} ${n}건`).join(' · ')||'기록된 오류 없음';}
function renderStudio(){
  const groups=Masil.summarize(activeRows()), cfg=settings[studioMode];
  return `<div class="pagehead"><h1>개발 분석실</h1></div>
    <section class="section"><div class="boardhead"><div><h2>분석 자료</h2></div></div>
    <div class="settings"><label for="dataset">자료 선택</label><select id="dataset"><option value="local" ${dataset==='local'?'selected':''}>현재 체험 기록</option><option value="demo" ${dataset==='demo'?'selected':''}>가상 시험 데이터</option>${imported.length?`<option value="import" ${dataset==='import'?'selected':''}>${importOrigin==='demo'?'가져온 가상 데이터':'가져온 기록'}</option>`:''}</select></div>
    ${table(groups)}
    ${groups.map(g=>`<div class="insight"><b>${N[g.mode]} · ${g.level}단계 · 버전 ${g.revision}</b><p>${g.suggestion}</p>${g.nextStep?`<p>${g.nextStep}</p>`:''}<span class="small">근거 ${g.n}회 중 중단 ${g.abandoned}회 · 오류 발생 ${g.withErrors}회 · 힌트 ${g.withHints}회 · 되돌리기 ${g.undos}번</span><br><span class="small">${errorBreakdown(g)}</span></div>`).join('')}
    <div class="actions">${btn('선택 자료 JSON 저장','export') }<label for="importFile">JSON 가져오기</label><input class="file-input" id="importFile" type="file" accept=".json,application/json"></div>
    <p id="importMessage" class="small" role="status"></p></section>
    <section class="section"><h2>다음 체험 설정</h2><p class="muted">설정 변경 시 설정 버전 증가</p>
    <div class="settings"><label for="studioMode">놀이</label><select id="studioMode">${M.map(m=>`<option value="${m}" ${m===studioMode?'selected':''}>${N[m]}</option>`).join('')}</select>
    <label for="studioLevel">단계</label><select id="studioLevel">${[1,2,3].map(l=>`<option value="${l}" ${l===cfg.level?'selected':''}>${l}단계</option>`).join('')}</select>
    ${btn('설정 적용','apply','','primary')}</div><p class="small statusline">현재 ${N[studioMode]} ${cfg.level}단계 · 버전 ${cfg.revision}</p><p id="applyMessage" class="notice" role="status"></p></section>
    <section class="section"><h2>분석 기준</h2><p class="small">같은 놀이·단계·버전끼리 비교합니다. 5회 미만은 판단을 유보합니다. 중단 비율 30% 이상이면 안내 흐름을, 힌트 40% 또는 오류 60% 이상이면 낮은 단계를 시험하도록 제안합니다. 기준은 시연용 가정입니다. 한 사람이 여러 판을 할 수 있어 기록 수와 이용자 수는 다릅니다. 시간 중앙값에는 중단한 판도 포함됩니다.</p></section>`;
}
function render(){
  document.body.classList.toggle('is-playing',view==='play' && !!game);
  const active=document.activeElement, inside=main.contains(active);
  let selector='';
  if(inside){
    if(active.id) selector='#'+CSS.escape(active.id);
    else if(active.dataset.action){selector=`[data-action="${CSS.escape(active.dataset.action)}"]`;
      for(const k of ['mode','key'])if(active.dataset[k])selector+=`[data-${k}="${CSS.escape(active.dataset[k])}"]`;}
  }
  document.querySelectorAll('[data-view]').forEach(b=>{if(b.dataset.view===view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  main.innerHTML=view==='play'?renderPlay():view==='personal'?renderPersonal():renderStudio();
  if(view==='play' && $('level')) $('level').addEventListener('change',e=>{level=Number(e.target.value);waterRound=0;completed=null;render();});
  if(view==='studio'){
    $('dataset').addEventListener('change',e=>{dataset=e.target.value;render();});
    $('studioMode').addEventListener('change',e=>{studioMode=e.target.value;render();});
    $('importFile').addEventListener('change',importFile);
  }
  if(inside){const next=selector?main.querySelector(selector):null;
    if(next && !next.disabled)next.focus({preventScroll:true});
    else {const heading=main.querySelector('.board h2, .pagehead h1');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}}
  }
}
async function importFile(e){
  const f=e.target.files[0];if(!f)return;
  try{if(f.size>5*1024*1024) throw Error('5 MiB 이하 파일을 선택하세요.');
    const doc=JSON.parse(await f.text());if(doc.schema!==1)throw Error('Memora 기록 형식(schema 1)이 아닙니다.');
    imported=Masil.cleanRecords(doc.records);importOrigin=doc.source==='demo'?'demo':'import';dataset='import';render();$('importMessage').textContent=`${imported.length}개 기록을 가져왔습니다. 현재 화면에서만 분석합니다.`;
  }catch(err){$('importMessage').textContent='가져오지 못했습니다. '+err.message;}
}
function download(){
  const blob=new Blob([JSON.stringify({schema:1,source:dataset==='import'?importOrigin:dataset,records:Masil.cleanRecords(activeRows())},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob), a=document.createElement('a');a.href=url;a.download='masilnori-'+dataset+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
main.addEventListener('click',e=>{
  const b=e.target.closest('[data-action]');if(!b)return;const a=b.dataset.action;
  if(view==='play'){playAction(a,b);return;}
  if(view==='studio' && a==='export'){download();return;}
  if(view==='studio' && a==='apply'){
    const next=Number($('studioLevel').value), current=settings[studioMode];
    if(next===current.level){$('applyMessage').textContent='현재와 같은 설정입니다.';return;}
    settings[studioMode]={level:next,revision:Math.min(10000,current.revision+1)};persist();render();
    $('applyMessage').textContent='설정을 적용했습니다. 다음 체험부터 사용됩니다.';
  }
});
view=['play','personal','studio'].includes(location.hash.slice(1))?location.hash.slice(1):'play'; render();

if('serviceWorker' in navigator && (location.protocol==='https:' || location.hostname==='localhost' || location.hostname==='127.0.0.1')){
  window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
}

$('export-trace').addEventListener('click',()=>{
  const doc=QuizTrace.exportDoc(records), status=$('trace-status');
  if(!doc.records.length&&!doc.runtime.incidents.length){status.textContent='내보낼 기록 없음';return;}
  const blob=new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='quiz-'+QuizTrace.release.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  status.textContent='놀이 '+doc.records.length+'건 · 실행 예외 '+doc.runtime.incidents.length+'건 내보냄';
});
