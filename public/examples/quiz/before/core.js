(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Hanpan = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const modes = ['water','match','sequence'];
  const names = {water:'물병 정렬',match:'그림 짝 맞추기',sequence:'순서 기억'};
  const symbols = ['●','▲','■','◆'];
  const colors = ['#c84e47','#2879ad','#34815e','#8656ab'];
  const colorNames = ['빨강','파랑','초록','보라'];
  const errorLabels={color:'색·모양 불일치',full:'병 용량 부족',pair:'짝 불일치',sequence:'순서 불일치',other:'기타'};
  const boards = {
    1:{capacity:3, bottles:[[0,0,1],[1,1,0],[]]},
    2:{capacity:3, bottles:[[0,1,2],[1,2,0],[2,0,1],[],[]]},
    3:{capacity:3, bottles:[[0,1,2],[1,2,3],[2,3,0],[3,0,1],[],[]]}
  };
  // Scrambled by reversible moves from solved boards. Each layout has a solution.
  const waterVariants={
    1:[[[0,0,1],[1],[0,1]],[[0],[1,1,0],[1,0]],[[0,0,1],[],[1,0,1]],[[1,0,0],[0,1,1],[]]],
    2:[[[0,2],[1,1,0],[2],[],[1,0,2]],[[0,0,2],[1],[],[2,1],[2,0,1]],[[0,1,2],[],[],[0,2,1],[0,2,1]],[[0,0,1],[1,1,2],[2],[0,2],[]]],
    3:[[[0,0,3],[1,1,2],[2,2,1],[3],[],[0,3]],[[0,0,3],[],[2,2,1],[2,1],[1],[3,0,3]],[[1],[],[2,2,0],[3,3,1],[2,3,0],[0,1]],[[0,1,2],[],[2,1,2],[],[3,1,3],[0,3,0]]]
  };
  function waterBoard(level,variant=0) {
    const b=boards[level]; if(!b||!Number.isInteger(variant)||variant<0) throw Error('단계를 확인하세요.');
    let bottles=variant?waterVariants[level][(variant-1)%waterVariants[level].length]:b.bottles;
    bottles=bottles.map(x=>x.slice());
    if(variant>4){
      let seed=(Math.imul(variant,2654435761)^level)>>>0;
      const shuffle=a=>{for(let i=a.length-1;i>0;i--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const j=seed%(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;};
      const colors=shuffle(Array.from({length:level+1},(_,i)=>i));
      bottles=shuffle(bottles.map(x=>x.map(c=>colors[c])));
    }
    return {capacity:b.capacity,bottles};
  }
  function pour(bottles, capacity, from, to) {
    if(!Number.isInteger(from)||!Number.isInteger(to)||from===to||!bottles[from]||!bottles[to]) return null;
    const a=bottles[from], b=bottles[to], top=a[a.length-1];
    if(!a.length || b.length>=capacity || (b.length && b[b.length-1]!==top)) return null;
    let count=0; while(count<a.length && a[a.length-1-count]===top && b.length+count<capacity) count++;
    const next=bottles.map(x=>x.slice()); next[to].push(...next[from].splice(a.length-count,count)); return next;
  }
  function solved(bottles,capacity) { return bottles.every(b=>!b.length || (b.length===capacity && b.every(c=>c===b[0]))); }
  function hint(bottles,capacity) {
    if(solved(bottles,capacity))return null;
    const key=b=>b.map(x=>x.join(',')).sort().join('|');
    const queue=[{b:bottles,first:null}], seen=new Set([key(bottles)]);
    for(let head=0;head<queue.length && head<30000;head++){
      const current=queue[head];
      for(let from=0;from<current.b.length;from++)for(let to=0;to<current.b.length;to++){
        const next=pour(current.b,capacity,from,to);if(!next)continue;
        const signature=key(next);if(seen.has(signature))continue;
        const first=current.first||{from,to};
        if(solved(next,capacity))return first;
        seen.add(signature);queue.push({b:next,first});
      }
    }
    return null;
  }
  function cards(level) {
    const order={1:[0,1,0,1],2:[0,1,2,1,0,2],3:[0,1,2,3,1,3,0,2]};
    return order[level].slice();
  }
  function sequence(level) { return {1:[0,1,0],2:[2,0,1,2],3:[3,1,0,2,1]}[level].slice(); }
  function median(a) { if(!a.length) return null; const s=a.slice().sort((x,y)=>x-y), n=s.length; return n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2; }
  function validRecord(r) {
    return !!r && typeof r.id==='string' && r.id.length>0 && r.id.length<=100 && modes.includes(r.mode) &&
      [1,2,3].includes(r.level) && Number.isInteger(r.revision) && r.revision>=1 && r.revision<=10000 &&
      ['completed','abandoned'].includes(r.outcome) && Number.isFinite(r.activeMs) && r.activeMs>=0 && r.activeMs<=86400000 &&
      ['errors','hints','moves'].every(k=>Number.isInteger(r[k])&&r[k]>=0&&r[k]<=100000) &&
      (r.undos===undefined || Number.isInteger(r.undos)&&r.undos>=0&&r.undos<=100000) &&
      (r.errorKinds===undefined || (r.errorKinds && typeof r.errorKinds==='object' && !Array.isArray(r.errorKinds) &&
        Object.entries(r.errorKinds).every(([k,v])=>Object.hasOwn(errorLabels,k)&&Number.isInteger(v)&&v>=0) &&
        Object.values(r.errorKinds).reduce((a,b)=>a+b,0)<=r.errors));
  }
  function cleanRecords(rows) {
    if(!Array.isArray(rows) || rows.length>10000) throw Error('기록은 10,000개 이하의 배열이어야 합니다.');
    const seen=new Set(); return rows.map(r=>{
      if(!validRecord(r) || seen.has(r.id)) throw Error('잘못되었거나 중복된 기록이 있습니다.');
      seen.add(r.id); const row=Object.fromEntries(['id','mode','level','revision','outcome','activeMs','errors','hints','moves'].map(k=>[k,r[k]]));
      row.undos=r.undos||0;
      row.errorKinds={...(r.errorKinds||{})};
      if(r.trace && globalThis.QuizTrace){const t=QuizTrace.clean(r.trace);if(t && t.phases.reduce((n,p)=>n+p.errors,0)===row.errors)row.trace=t;}
      return row;
    });
  }
  function summarize(records) {
    const groups=new Map();
    for(const r of cleanRecords(records)) {
      const key=[r.mode,r.level,r.revision].join(':');
      if(!groups.has(key)) groups.set(key,{mode:r.mode,level:r.level,revision:r.revision,records:[]});
      groups.get(key).records.push(r);
    }
    return [...groups.values()].map(g=>{
      const n=g.records.length, completed=g.records.filter(r=>r.outcome==='completed').length;
      const withErrors=g.records.filter(r=>r.errors>0).length, withHints=g.records.filter(r=>r.hints>0).length;
      const abandoned=n-completed;
      const errorKinds=Object.fromEntries(Object.keys(errorLabels).map(k=>[k,0]));
      for(const r of g.records){let known=0;for(const [k,v] of Object.entries(r.errorKinds)){errorKinds[k]+=v;known+=v;}errorKinds.other+=r.errors-known;}
      let suggestion='현재 설정 유지 · 기록 추적';
      if(n<5) suggestion='표본 5회 미만 · 추가 기록 필요';
      else if(abandoned/n>=0.3) suggestion='중단율 기준 이상 · 시작 안내 및 진행 점검';
      else if(withHints/n>=0.4 || withErrors/n>=0.6) suggestion=g.level>1?'힌트·오류 빈도 기준 이상 · 낮은 난이도 시험':'힌트·오류 빈도 기준 이상 · 1단계 안내·조작 점검';
      let nextStep='';
      if(n>=5 && abandoned/n>=0.3) nextStep='첫 화면 안내 및 중단 지점 점검';
      else if(n>=5 && withErrors/n>=0.6){
        const top=Object.entries(errorKinds).sort((a,b)=>b[1]-a[1])[0];
        nextStep=top[0]==='color'?'색·모양 표기 구분 점검':top[0]==='full'?'빈 병 및 용량 안내 점검':top[0]==='pair'?'유사 그림 구분 점검':top[0]==='sequence'?'순서 입력 안내 점검':'';
      }
      return {mode:g.mode,level:g.level,revision:g.revision,n,completed,abandoned,withErrors,withHints,
        undos:g.records.reduce((n,r)=>n+r.undos,0),
        medianMs:median(g.records.map(r=>r.activeMs)),suggestion,errorKinds,nextStep};
    }).sort((a,b)=>modes.indexOf(a.mode)-modes.indexOf(b.mode)||a.level-b.level||a.revision-b.revision);
  }
  function trends(records) {
    const groups=new Map();
    for(const r of cleanRecords(records)){
      const k=[r.mode,r.level,r.revision].join(':');
      if(!groups.has(k)) groups.set(k,[]); groups.get(k).push(r);
    }
    return [...groups.entries()].map(([key,rows])=>{
      const [mode,l,v]=key.split(':'); const count=part=>({errors:part.filter(r=>r.errors>0).length,hints:part.filter(r=>r.hints>0).length});
      return {mode,level:Number(l),revision:Number(v),n:rows.length,early:rows.length>=6?count(rows.slice(0,3)):null,recent:rows.length>=6?count(rows.slice(-3)):null};
    });
  }
  function demo() {
    const out=[]; let id=0;
    for(const [mode,level,revision,n,errors,hints,abandoned] of [
      ['water',2,1,10,7,5,1],['match',1,1,8,2,1,0],['sequence',2,1,6,2,1,2]]) {
      for(let i=0;i<n;i++) {const count=i<errors?2:0;out.push({id:'demo-'+(++id),mode,level,revision,outcome:i<abandoned?'abandoned':'completed',
        activeMs:18000+i*1700,errors:count,hints:i<hints?1:0,moves:8+i,errorKinds:count?{[mode==='water'?(i<5?'color':'full'):mode==='match'?'pair':'sequence']:count}:{}});}
    }
    return out;
  }
  return {modes,names,symbols,colors,colorNames,errorLabels,waterBoard,pour,solved,hint,cards,sequence,median,validRecord,cleanRecords,summarize,trends,demo};
});
