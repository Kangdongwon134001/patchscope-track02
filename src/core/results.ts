import { eventSchema, traceSchema, uid, type Bundle, type CaseResult, type RunResult, type TraceEvent, type RecordSource, type Version, type Scenario } from './contracts.ts';
import type { Analysis } from './compare.ts';
import { lineDiff } from './diff.ts';
import {describeCandidate} from './code-evidence.ts';

export type Verdict = 'regression' | 'existing' | 'resolved' | 'pass' | 'blocked' | 'incomparable';
export const verdictNames: Record<Verdict, string> = {
  regression: '수정 후 문제 발견', existing: '이전부터 확인된 문제', resolved: '수정된 문제',
  pass: '정상 작동', blocked: '검사하지 못함', incomparable: '추가 확인 필요',
};
export function compareRuns(before?: RunResult, after?: RunResult) {
  const group=(run?:RunResult)=>{const m=new Map<string,CaseResult[]>();for(const c of run?.cases??[]){const a=m.get(c.id)??[];a.push(c);m.set(c.id,a);}return m;};
  const a=group(before), b=group(after);
  return [...new Set([...a.keys(), ...b.keys()])].map(id => {
    const aa=a.get(id)??[], bb=b.get(id)??[], old=aa[aa.length-1],cur=bb[bb.length-1];
    const unstable=(list:CaseResult[])=>new Set(list.map(c=>c.status+'|'+c.signature)).size>1;
    const flaky=unstable(aa)||unstable(bb);
    let verdict: Verdict = 'incomparable';
    if (!flaky && old && cur && old.signature === cur.signature) {
      if (old.status === 'blocked' || cur.status === 'blocked') verdict = 'blocked';
      else if (old.status === 'pass' && cur.status === 'fail') verdict = 'regression';
      else if (old.status === 'fail' && cur.status === 'fail') verdict = 'existing';
      else if (old.status === 'fail' && cur.status === 'pass') verdict = 'resolved';
      else if (old.status === 'pass' && cur.status === 'pass') verdict = 'pass';
    } else if (cur?.status === 'blocked' || old?.status === 'blocked') verdict = 'blocked';
    return {id, name: cur?.name ?? old?.name ?? id, verdict, before: old, after: cur, beforeAttempts:aa.length,afterAttempts:bb.length,flaky};
  });
}
export function latestRun(bundle: Bundle, versionId?: string) {
  return bundle.runs.filter(r => r.versionId === versionId).sort((a,b) => b.createdAt.localeCompare(a.createdAt))[0];
}
export function relatedCandidates(result: CaseResult | undefined, analysis?: Analysis, after?: Version, scenario?: Scenario, before?: Version) {
  if (!result || !analysis) return [];
  const exact=analysis.changes.flatMap(change => {
    const incident = result.incidents.find(i => i.file === change.path || i.file.endsWith('/' + change.path));
    if (!incident) return [];
    const symbol = change.symbols.filter(s => s.afterLine > 0 && s.afterLine <= incident.line).sort((a,b) => b.afterLine - a.afterLine)[0];
      const text=after?.files.find(f=>f.path===change.path)?.text;
      return [{path: change.path, line: incident.line, symbol: symbol?.name, reason: text
        ? '실행 기록에 이 파일과 줄이 표시됐습니다. '+describeCandidate(text,incident.line,'')
        : '실행 기록에 표시된 파일이 변경 목록에도 있습니다.'}];
  });
  if(exact.length || !after || !scenario) return exact;
  // Layout findings have no JavaScript stack. Look for changed CSS rules
  // associated with the affected element before considering generic text matches.
  const layout = result.incidents.filter(i=>i.type==='layout');
  if (layout.length) {
    const tokens = [...new Set(layout.flatMap(i=>[...i.message.matchAll(/["']([^"']+)["']|#([\w-]+)/g)]
      .map(m=>(m[1]||m[2]).toLowerCase().replace(/s$/,''))).filter(t=>t.length>=3))];
    const candidates = analysis.changes.filter(c=>/\.css$/i.test(c.path)).flatMap(c=>{
      const current=after.files.find(f=>f.path===c.path)?.text;
      if (current===undefined) return [];
      const previous=before?.files.find(f=>f.path===(c.oldPath??c.path))?.text;
      if (previous===undefined) return [];
      const d=lineDiff(previous,current); let line=1;
      const matches:{path:string;line:number;symbol:undefined;reason:string;score:number}[]=[];
      for (const part of d.parts) {
        const lines=part.value.match(/[^\n]*\n|[^\n]+$/g)??[];
        if (part.removed) continue;
        for (const s of lines) {
          if (part.added) {
            const selectors=[...s.matchAll(/([^{}]+)\{/g)].map(m=>m[1].toLowerCase());
            const score=tokens.reduce((n,t)=>n+Number(selectors.some(x=>x.includes(t))),0);
            if (score) matches.push({path:c.path,line,symbol:undefined,reason:'화면 이상 요소와 변경 CSS 선택자 일치 · 원인 후보',score});
          }
          line++;
        }
      }
      return matches;
    }).sort((a,b)=>b.score-a.score);
    return candidates.slice(0,3).map(({score: _score,...candidate})=>candidate);
  }
  const files=new Map(after.files.map(f=>[f.path,f.text]));
  const requests=result.incidents.filter(i=>i.type==='request'&&i.file).map(i=>i.file);
  const failed=result.steps.findIndex(s=>s.status==='fail');
  const last=failed>=0?failed:scenario.steps.length-1;
  const selectors=scenario.steps.slice(Math.max(0,last-2),last+1).reverse()
    .filter(s=>['click','fill','select','text','visible'].includes(s.action)).map(s=>s.target);
  const needles=[...requests,...selectors.flatMap(target=>[
    ...target.matchAll(/["']([^"']+)["']|([#.][\w-]+)/g)
  ].flatMap(m=>m[1]?[String.fromCharCode(39)+m[1]+String.fromCharCode(39),'"'+m[1]+'"']:[m[2]]))].filter(t=>t.length>=3);
  const previous=new Map(before?.files.map(f=>[f.path,f.text])??[]);
  const matches:{path:string;line:number;label:string;text:string;score:number}[]=[];
  for(const change of analysis.changes) {
    const text=files.get(change.path);if(text===undefined||change.kind==='removed')continue;
    const d=lineDiff(previous.get(change.oldPath??change.path)??'',text);if(d.limited)continue;
    let line=1;
    for(const part of d.parts) {
      if(part.removed)continue;
      for(const raw of part.value.match(/[^\n]*\n|[^\n]+$/g)??[]) {
        if(part.added) {
          const term=needles.find(t=>raw.includes(t));
          if(term) {
            const step=scenario.steps.slice(0,last+1).reverse().find(s=>s.label&&s.action==='click'&&
              s.target.includes(term.replace(/^['"]|['"]$/g,'')));
            matches.push({path:change.path,line,label:step?.label??'',text,score:(change.kind==='added'?2:0)+(step?1:0)});
          }
        }
        line++;
      }
    }
  }
  const seen=new Set<string>();
  return matches.sort((a,b)=>b.score-a.score||a.line-b.line).filter(x=>{
    if(seen.has(x.path))return false;seen.add(x.path);return true;
  }).slice(0,5).map(x=>({path:x.path,line:x.line,symbol:undefined,reason:describeCandidate(x.text,x.line,x.label)}));
}
export type Thresholds = {minSamples: number; ratePp: number; timePct: number};
export const defaultThresholds: Thresholds = {minSamples: 5, ratePp: 10, timePct: 20};
const average = (a: number[]) => a.length ? a.reduce((x,y) => x+y, 0) / a.length : null;
const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x,y) => x-y), i = Math.floor(s.length/2); return s.length % 2 ? s[i] : (s[i-1]+s[i])/2; };
const rate = (a: number, b: number) => b ? a / b * 100 : null;
export function wilson95(successes:number,n:number):[number,number]|null {
  if(!Number.isInteger(n)||!Number.isInteger(successes)||n<=0||successes<0||successes>n)return null;
  const z=1.96,p=successes/n,z2=z*z,denom=1+z2/n;
  const center=(p+z2/(2*n))/denom,margin=z*Math.sqrt(p*(1-p)/n+z2/(4*n*n))/denom;
  return [Math.max(0,center-margin)*100,Math.min(1,center+margin)*100];
}
export function metrics(events: TraceEvent[]) {
  const groups = new Map<string, TraceEvent[]>();
  for (const e of events) { const a = groups.get(e.session) ?? []; a.push(e); groups.set(e.session, a); }
  const sessions = [...groups.values()].filter(a => a.some(e => e.event === 'session_start'));
  const ended = sessions.map(a => [...a].sort((x,y) => y.elapsedMs - x.elapsedMs).find(e => e.event === 'session_end')).filter((x): x is TraceEvent => !!x);
  const completed = ended.filter(e => e.outcome === 'completed'), abandoned = ended.filter(e => e.outcome === 'abandoned');
  const actions = events.filter(e => e.event === 'action' || e.event === 'invalid_action').length;
  const invalid = events.filter(e => e.event === 'invalid_action').length;
  const invalidSessions = sessions.filter(a => a.some(e => e.event === 'invalid_action')).length;
  const times = completed.map(e => e.elapsedMs);
  const stages = [...new Set(events.map(e => e.stage).filter((s): s is string => !!s))].map(stage => {
    const atStage = events.filter(e => e.stage === stage), reached = new Set(atStage.filter(e => e.event === 'stage_start').map(e => e.session));
    const errors = atStage.filter(e => e.event === 'invalid_action' || e.event === 'error');
    const exits = sessions.filter(a => a.some(e => e.event === 'session_end' && e.outcome === 'abandoned' && e.stage === stage));
    const durations = sessions.flatMap(a => {
      const ordered = [...a].sort((x,y) => x.elapsedMs-y.elapsedMs), start = ordered.find(e => e.event === 'stage_start' && e.stage === stage);
      if (!start || start.legacy) return [];
      const end = ordered.find(e => e.elapsedMs > start.elapsedMs && (e.event === 'stage_start' || e.event === 'session_end'));
      return end ? [end.elapsedMs - start.elapsedMs] : [];
    });
    return {stage, reached: reached.size, errors: errors.length, exits: exits.length, exitRate: rate(exits.length, reached.size), averageMs: average(durations)};
  });
  return {sessions: sessions.length, completed: completed.length, abandoned: abandoned.length, ended:ended.length, open: sessions.length-ended.length,
    completionRate: rate(completed.length, ended.length), abandonmentRate: rate(abandoned.length, ended.length),
    errorRate: rate(invalidSessions, sessions.length), actionErrorRate: events.some(e => e.legacy) ? null : rate(invalid, actions), invalid,invalidSessions,
    averageMs: average(times), medianMs: median(times), retries: events.filter(e => e.event === 'retry').length,
    exceptions: events.filter(e => e.event === 'error').length, times, stages};
}
export function metricDelta(a: number | null, b: number | null, kind: 'rate' | 'time' | 'count', n: number, t: Thresholds, lowerIsBetter = true) {
  if (a === null || b === null) return {absolute: null, relative: null, verdict: '판정 보류'};
  const absolute = b - a, relative = a === 0 ? null : (b-a) / Math.abs(a) * 100;
  const threshold = kind === 'rate' ? t.ratePp : kind === 'time' ? t.timePct : 0;
  const size = kind === 'time' ? relative : absolute;
  const direction = lowerIsBetter ? absolute : -absolute;
  const verdict = n < t.minSamples || size === null ? '판정 보류' : direction === 0 ? '변화 없음' :
    direction > 0 && Math.abs(size) >= threshold ? '악화 경고' : direction < 0 ? '개선' : '기준 미만';
  return {absolute, relative, verdict};
}
export function csvRows(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  for (let i=0;i<text.length;i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i+1] === '"') {cell += '"'; i++;} else quoted = !quoted; }
    else if (c === ',' && !quoted) {row.push(cell); cell = '';}
    else if ((c === '\n' || c === '\r') && !quoted) {if (c === '\r' && text[i+1] === '\n') i++; row.push(cell); if (row.some(Boolean)) rows.push(row); row=[]; cell='';}
    else cell += c;
  }
  if (quoted) throw Error('CSV 따옴표가 닫히지 않았습니다.');
  row.push(cell); if (row.some(Boolean)) rows.push(row);
  return rows;
}
export function importTrace(text: string, format: 'json' | 'csv', source: RecordSource, existing: TraceEvent[]) {
  let raw: any[];
  if (format === 'csv') {
    const [head, ...rows] = csvRows(text.replace(/^\uFEFF/, ''));
    if (!head) throw Error('CSV가 비어 있습니다.');
    raw = rows.map(r => Object.fromEntries(head.map((h,i) => [h.trim(), r[i] ?? ''])));
  } else {
    const data = JSON.parse(text);
    if(data?.schema===2 && data.source==='demo' && source!=='synthetic')throw Error('가상 기록은 가상 자료로 가져오세요.');
    raw = Array.isArray(data) ? data : data.schema === 2 && Array.isArray(data.records) ? convertLegacy(data, source) : traceSchema.parse(data).events;
  }
  if (raw.length > 100000) throw Error('기록은 최대 100,000건입니다.');
  const ids = new Set(existing.map(e => e.id)), events: TraceEvent[] = []; let invalid = 0, duplicate = 0;
  for (const r of raw) {
    if(!r || typeof r!=='object'){invalid++;continue;}
    if(r && ['user','automated','manual','synthetic'].includes(r.source) && r.source!==source)throw Error('기록에 표시된 출처와 선택한 출처가 다릅니다.');
    const obj = {...r, source, elapsedMs: Number(r.elapsedMs), stage: r.stage || undefined, reason: r.reason || undefined, outcome: r.outcome || undefined};
    const parsed = eventSchema.safeParse(obj);
    if (!parsed.success || !Number.isFinite(Date.parse(parsed.data.at))) { invalid++; continue; }
    if (ids.has(parsed.data.id)) {duplicate++; continue;}
    ids.add(parsed.data.id); events.push(parsed.data);
  }
  return {events, invalid, duplicate};
}
function convertLegacy(doc: any, source: RecordSource): TraceEvent[] {
  const result: TraceEvent[] = [];
  for (const r of doc.records) {
    if (!r || !r.id || !r.releaseId || !r.mode || !r.startedAt || !Array.isArray(r.phases)) continue;
    const base = {project:'quiz-play', version:String(r.releaseId), session:String(r.id), feature:String(r.mode),
      at:String(r.startedAt), source, legacy:true, level:'level-' + r.level};
    const add = (suffix: string, event: TraceEvent['event'], elapsedMs: number, extra: Partial<TraceEvent> = {}) => {
      if (result.length >= 100000) throw Error('변환된 기록이 100,000건을 넘습니다.');
      result.push({...base, id:String(r.id) + ':' + suffix, event, elapsedMs, ...extra});
    };
    add('start','session_start',0);
    for (const [i,p] of r.phases.entries()) {
      if (!p || typeof p.id !== 'string' || !Number.isInteger(p.errors) || p.errors < 0 || p.errors > 1000) continue;
      add('stage-' + i,'stage_start',0,{stage:p.id});
      for (let j=0;j<p.errors;j++) add('error-' + i + '-' + j,'invalid_action',0,{stage:p.id,reason:'legacy'});
    }
    if (['completed','abandoned'].includes(r.outcome)) add('end','session_end',Math.max(0,Number(r.activeMs)||0),
      {outcome:r.outcome,stage:r.abandonedPhase || undefined});
  }
  return result;
}
export const csvCell = (v: unknown) => {
  let s = String(v ?? ''); if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};
export function toCsv(rows: unknown[][]) { return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'); }
export function makeDemoEvents(project: string, version: string, n: number, errors: number): TraceEvent[] {
  const result: TraceEvent[] = [];
  for (let i=0;i<n;i++) {
    const session = uid(), base = {project, version, session, feature: 'bottle', source: 'synthetic' as const, at: new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString()};
    const add = (event: TraceEvent['event'], elapsedMs: number, extra: Partial<TraceEvent> = {}) => result.push({...base, id: uid(), event, elapsedMs, ...extra});
    add('session_start', 0); add('stage_start', 10, {stage: 'stage-1'});
    add('stage_start', 500, {stage: 'stage-2'});
    if (i < errors) add('invalid_action', 700, {stage: 'stage-2', reason: 'target_full'});
    add('session_end', 1000 + i * 20, {stage: 'stage-2', outcome: 'completed'});
  }
  return result;
}
