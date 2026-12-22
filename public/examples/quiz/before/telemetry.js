(function(root){
  'use strict';
  const release={"id": "local-r1", "label": "1.0", "modifiedAt": "2026-12-22", "purpose": "기록 수집 시험용 기준 스냅샷", "changes": []};
  const incidents=[];let incidentSeq=0;
  function capture(type,source,line=0,column=0){
    const file=String(source||'').split(/[?#]/)[0].split(/[\\/]/).pop().replace(/[^a-zA-Z0-9._-]/g,'').slice(0,100);
    incidents.push({id:root.crypto?.randomUUID?.()||release.id+'-'+Date.now()+'-'+(++incidentSeq),releaseId:release.id,type,file,
      line:Number.isInteger(line)&&line>0?line:0,column:Number.isInteger(column)&&column>0?column:0,occurredAt:new Date().toISOString()});
    if(incidents.length>1000)incidents.shift();
  }
  if(typeof root.addEventListener==='function'){
    root.addEventListener('error',e=>{
      if(e.target&&e.target!==root){capture('resource',e.target.src||e.target.href);return;}
      capture('exception',e.filename,e.lineno,e.colno);
    },true);
    root.addEventListener('unhandledrejection',()=>capture('rejection'));
  }
  const first={water:'select-source',match:'match-first',sequence:'sequence-study'};
  function begin(mode){return {releaseId:release.id,startedAt:new Date().toISOString(),current:first[mode],phases:[{id:first[mode],errors:0}]};}
  function enter(t,p){if(!t||!p)return;t.current=p;if(!t.phases.some(x=>x.id===p))t.phases.push({id:p,errors:0});}
  function error(t){if(t){const p=t.phases.find(x=>x.id===t.current);if(p)p.errors++;}}
  function snapshot(t,outcome){return {releaseId:t.releaseId,startedAt:t.startedAt,phases:t.phases.map(p=>({...p})),abandonedPhase:outcome==='abandoned'?t.current:null};}
  function clean(t){
    if(!t||typeof t.releaseId!=='string'||!/^[a-zA-Z0-9._:-]{1,80}$/.test(t.releaseId)||typeof t.startedAt!=='string'||!Number.isFinite(Date.parse(t.startedAt))||!Array.isArray(t.phases)||t.phases.length>20)return null;
    const phases=t.phases.filter(p=>p&&typeof p.id==='string'&&/^[a-zA-Z0-9._:-]{1,80}$/.test(p.id)&&Number.isInteger(p.errors)&&p.errors>=0&&p.errors<=100000).map(p=>({id:p.id,errors:p.errors}));
    if(phases.length!==t.phases.length||new Set(phases.map(p=>p.id)).size!==phases.length||t.abandonedPhase!=null&&!phases.some(p=>p.id===t.abandonedPhase))return null;
    return {releaseId:t.releaseId,startedAt:t.startedAt,phases,abandonedPhase:t.abandonedPhase||null};
  }
  function exportDoc(rows){
    const records=rows.filter(r=>r.trace?.releaseId===release.id).map(r=>({id:r.id,releaseId:r.trace.releaseId,mode:r.mode,level:r.level,configRevision:r.revision,startedAt:r.trace.startedAt,outcome:r.outcome,activeMs:r.activeMs,errors:r.errors,hints:r.hints,moves:r.moves,undos:r.undos||0,phases:r.trace.phases,abandonedPhase:r.trace.abandonedPhase}));
    return {schema:2,source:'target-local',program:{id:'quiz-play',name:'퀴즈 시험 앱'},releases:[release],records,
      runtime:{observedReleases:[release.id],incidents:incidents.slice()}};
  }
  root.QuizTrace={release,begin,enter,error,snapshot,clean,exportDoc};
})(globalThis);
