/* PatchScope local event recorder. MIT. No network requests. */
(function (root) {
  'use strict';
  var config = null, session = null, rows = [], storageKey = '';
  var events = ['stage_start','action','invalid_action','retry','error'];
  function token(value, name) {
    var s = String(value == null ? '' : value);
    if (!/^[\p{L}\p{N}_.:-]{1,120}$/u.test(s)) throw Error(name + ' must be an identifier');
    return s;
  }
  function id() { return root.crypto.randomUUID(); }
  function write() {
    if (!config || !config.persist) return;
    try { root.localStorage.setItem(storageKey, JSON.stringify(rows)); } catch (_) { /* storage may be disabled */ }
  }
  function add(event, options) {
    if (!config || !session) throw Error('Initialize and start a session first');
    options = options || {};
    var stage = options.stage == null ? session.stage : token(typeof options.stage === 'number' ? 'stage-' + options.stage : options.stage, 'stage');
    if (event === 'stage_start' && stage) session.stage=stage;
    var reason = options.reason == null ? undefined : token(options.reason, 'reason');
    var row = {id:id(), project:config.project, version:config.version, session:session.id, feature:session.feature,
      event:event, elapsedMs:Math.min(604800000, Math.max(0, performance.now()-session.start)), at:new Date().toISOString(), source:config.source};
    if (stage) row.stage=stage;
    if (reason) row.reason=reason;
    if (event === 'session_end') row.outcome=options.outcome;
    rows.push(row); if (rows.length>100000) rows.splice(0,rows.length-100000);
    write(); return row.id;
  }
  function csvCell(value) {
    var s=String(value == null ? '' : value);
    if (/^\s*[=+\-@]/.test(s)) s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  }
  root.PatchScope = {
    init:function (options) {
      options=options || {};
      var source=options.source || 'user';
      if (['user','automated','manual','synthetic'].indexOf(source)<0) throw Error('Invalid source');
      config={project:token(options.project,'project'),version:token(options.version,'version'),source:source,persist:options.persist === true};
      storageKey='patchscope:'+config.project; session=null; rows=[];
      if (config.persist) {
        try {var saved=JSON.parse(root.localStorage.getItem(storageKey) || '[]'); if (Array.isArray(saved)) rows=saved.slice(-100000);} catch (_) {}
      }
    },
    startSession:function (feature) {
      if (!config) throw Error('Initialize first');
      if (session) this.endSession('abandoned');
      session={id:id(),feature:token(feature,'feature'),start:performance.now(),stage:undefined}; add('session_start');
    },
    track:function (event, options) {
      if (events.indexOf(event)<0) throw Error('Unknown event');
      return add(event,options);
    },
    endSession:function (outcome) {
      if (['completed','abandoned'].indexOf(outcome)<0) throw Error('Invalid outcome');
      add('session_end',{outcome:outcome}); session=null;
    },
    exportJSON:function () {return JSON.stringify({schema:1,kind:'patchscope-events',events:rows.slice()},null,2);},
    exportCSV:function () {
      var fields=['id','project','version','session','feature','stage','event','elapsedMs','at','source','reason','outcome'];
      return '\uFEFF'+[fields.map(csvCell).join(',')].concat(rows.map(function(r){return fields.map(function(k){return csvCell(r[k]);}).join(',');})).join('\r\n');
    },
    clear:function () {rows=[]; write();}
  };
})(globalThis);
