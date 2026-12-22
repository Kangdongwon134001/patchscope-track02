(function(root){
  'use strict';
  const release={"id": "local-r2", "label": "1.1", "modifiedAt": "2026-12-22", "purpose": "물병 선택 안내와 용량 부족 메시지 개선", "changes": [{"id": "guide-state", "area": "물병 안내", "summary": "병 선택 상태에 따라 안내하고 용량 부족 메시지를 구분", "beforeValue": "색 또는 빈 병을 안내하는 공통 메시지", "afterValue": "선택 상태와 용량 부족을 구분하는 메시지", "phases": ["select-source", "select-target"]}]};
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
