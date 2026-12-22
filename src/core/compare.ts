import { parse } from '@babel/parser';
import { lineDiff } from './diff.ts';
export { lineDiff } from './diff.ts';
export { projectInfo } from './project-info.ts';
import type { SourceFile, Version } from './contracts.ts';
import type {UniversalAnalysis} from './universal.ts';

export type Finding = {key: string; file: string; line: number; kind: string; message: string};
export type SymbolChange = {name: string; kind: 'added' | 'removed' | 'modified'; beforeLine: number; afterLine: number};
export type FileChange = {
  path: string; oldPath?: string; kind: 'added' | 'removed' | 'modified' | 'renamed';
  added: number; removed: number; symbols: SymbolChange[]; details: string[]; limited: boolean;
};
export type Analysis = {changes: FileChange[]; findings: {new: Finding[]; existing: Finding[]; resolved: Finding[]}; beforeFiles: number; afterFiles: number; universal?:UniversalAnalysis};
type SymbolInfo = {name: string; line: number; text: string};
type Inspection = {symbols: SymbolInfo[]; findings: Finding[]; ui: string[]; config: string[]; refs: {path: string; line: number}[]};
const code = /\.[cm]?[jt]sx?$/i;
const html = /\.html?$/i;
const ignoredKeys = new Set(['loc','start','end','extra','comments','leadingComments','trailingComments','innerComments','tokens','errors']);
function finding(file: string, line: number, kind: string, message: string): Finding {
  return {key: file + '|' + kind + '|' + message, file, line, kind, message};
}
function lineAt(text: string, pos: number) { return text.slice(0, pos).split('\n').length; }
function normalize(base: string, ref: string): string | null {
  const parts = ref.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const p of ref.split('/')) {
    if (!p || p === '.') continue;
    if (p === '..') { if (!parts.length) return null; parts.pop(); } else parts.push(p);
  }
  return parts.join('/');
}
function inspect(file: SourceFile): Inspection {
  const text = file.text ?? '', path = file.path;
  const out: Inspection = {symbols: [], findings: [], ui: [], config: [], refs: []};
  if (!file.text) return out;
  const ref = (s: unknown, line: number) => {
    if (typeof s === 'string' && /^(?:\.{1,2}\/|\/(?!\/))/.test(s) && !/[{}$]/.test(s))
      out.refs.push({path: s.split(/[?#]/)[0], line});
  };
  if (code.test(path)) {
    try {
      const plugins: ('typescript' | 'jsx')[] = [];
      if (/\.[cm]?tsx?$/i.test(path)) plugins.push('typescript');
      if (/\.[cm]?[jt]sx$/i.test(path)) plugins.push('jsx');
      const ast = parse(text, {sourceType: 'unambiguous', plugins, errorRecovery: false});
      const walk = (node: any, parent?: any) => {
        if (!node || typeof node !== 'object') return;
        if (typeof node.type === 'string') {
          const line = node.loc?.start?.line ?? 1;
          let name: string | undefined;
          if (node.type === 'FunctionDeclaration' || node.type === 'ClassMethod' || node.type === 'ObjectMethod') name = node.id?.name ?? node.key?.name ?? node.key?.value;
          if ((node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') && parent?.type === 'VariableDeclarator') name = parent.id?.name;
          if (name && typeof node.start === 'number' && typeof node.end === 'number') out.symbols.push({name, line, text: text.slice(node.start, node.end)});
          if (['ImportDeclaration','ExportNamedDeclaration','ExportAllDeclaration'].includes(node.type)) ref(node.source?.value, line);
          if (node.type === 'CallExpression' && (node.callee?.name === 'require' || node.callee?.type === 'Import')) ref(node.arguments?.[0]?.value, line);
          if (node.type === 'JSXText' && node.value.trim()) out.ui.push(node.value.trim());
          if (node.type === 'JSXOpeningElement') out.ui.push('<' + (node.name?.name ?? '?') + '>');
          if (node.type === 'ObjectProperty' && ['StringLiteral','NumericLiteral','BooleanLiteral'].includes(node.value?.type)) {
            out.config.push(String(node.key?.name ?? node.key?.value) + '=' + String(node.value.value));
          }
        }
        for (const [k, v] of Object.entries(node)) {
          if (ignoredKeys.has(k)) continue;
          if (Array.isArray(v)) v.forEach(x => walk(x, node));
          else if (v && typeof v === 'object') walk(v, node);
        }
      };
      walk(ast.program);
    } catch (e: any) {
      out.findings.push(finding(path, e.loc?.line ?? 1, 'syntax', String(e.reasonCode ?? e.message).split('\n')[0].slice(0, 250)));
    }
  }
  if (html.test(path)) {
    const stack: string[] = [];
    const voids = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
    const blank = (s:string) => s.replace(/[^\r\n]/g,' ');
    const clean = text.replace(/<!--[\s\S]*?-->/g, blank).replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/gi,
      (_,open,_tag,body,close) => open + blank(body) + close);
    const optional = new Set(['li','p','td','th','option','tr']);
    const tags = /<\/?([a-z][\w-]*)\b([^>]*?)>/gi;
    for (const m of clean.matchAll(tags)) {
      const tag = m[1].toLowerCase(), line = lineAt(clean, m.index ?? 0), closing = m[0][1] === '/';
      if (optional.has(tag)) continue;
      if (closing) {
        const index = stack.lastIndexOf(tag);
        if (index < 0) out.findings.push(finding(path, line, 'html', '대응하는 시작 태그가 없습니다: ' + tag));
        else stack.splice(index);
      } else {
        if (!voids.has(tag) && !m[0].endsWith('/>')) stack.push(tag);
        if (['script','img','link','source','video','audio','iframe'].includes(tag)) {
          const attr = /\b(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi;
          for (const a of m[2].matchAll(attr)) {
            const s = a[1]; if (!/^(?:[a-z]+:|\/\/|#)/i.test(s) && s) ref(s.startsWith('.') || s.startsWith('/') ? s : './' + s, line);
          }
        }
        if (['button','input','select','a','img','dialog'].includes(tag)) {
          const id = /\b(?:id|data-action|name)\s*=\s*["']([^"']+)["']/i.exec(m[2])?.[1] ?? '';
          out.ui.push('<' + tag + (id ? ' ' + id : '') + '>');
        }
      }
    }
    if (stack.length) out.findings.push(finding(path, 1, 'html', '닫히지 않은 태그: ' + stack.slice(-5).join(', ')));
    for (const m of clean.matchAll(/>([^<>\n]{2,})</g)) if (m[1].trim()) out.ui.push(m[1].trim());
  }
  if (/\.css$/i.test(path)) for (const m of text.matchAll(/url\(\s*["']?([^)'"]+)["']?\s*\)/gi)) {
    const s = m[1].trim(); if (!/^(?:[a-z]+:|\/\/|#)/i.test(s)) ref(s.startsWith('.') || s.startsWith('/') ? s : './' + s, lineAt(text, m.index ?? 0));
  }
  if (/\.json$/i.test(path)) {
    try {
      const v = JSON.parse(text);
      const flatten = (obj: any, prefix: string, depth: number) => {
        if (depth > 5 || out.config.length > 3000) return;
        if (obj && typeof obj === 'object') for (const [k, value] of Object.entries(obj)) flatten(value, prefix ? prefix + '.' + k : k, depth + 1);
        else out.config.push(prefix + '=' + String(obj));
      };
      flatten(v, '', 0);
    } catch { out.findings.push(finding(path, 1, 'json', 'JSON 구문 오류')); }
  }
  return out;
}
function resolveRefs(path: string, refs: Inspection['refs'], files: Set<string>): Finding[] {
  const result: Finding[] = [];
  for (const r of refs) {
    const p = normalize(path, r.path);
    const variants = p === null ? [] : [p, ...['.js','.mjs','.cjs','.ts','.tsx','.jsx','/index.js','/index.ts','/index.tsx'].map(x => p + x)];
    if (!variants.some(x => files.has(x))) result.push(finding(path, r.line, 'resource', '내부 참조 누락: ' + r.path));
  }
  return result;
}
function difference(a: string[], b: string[]) {
  const x = new Set(a), y = new Set(b);
  return [...a.filter(s => !y.has(s)).map(s => '− ' + s), ...b.filter(s => !x.has(s)).map(s => '+ ' + s)].slice(0, 80);
}
export function analyze(before: Version, after: Version, progress: (n: number) => void = () => {}): Analysis {
  const a = new Map(before.files.map(f => [f.path, f])), b = new Map(after.files.map(f => [f.path, f]));
  const ai = new Map<string, Inspection>(), bi = new Map<string, Inspection>();
  const af: Finding[] = [], bf: Finding[] = [];
  // Excluded binary assets still exist in the imported project and can be valid references.
  const aset = new Set([...a.keys(),...(before.inventory?.excluded.map(f=>f.path)??[])]);
  for (const [i,f] of before.files.entries()) { const v = inspect(f); ai.set(f.path, v); af.push(...v.findings, ...resolveRefs(f.path, v.refs, aset)); if (i % 50 === 0) progress(Math.round(i / Math.max(1, before.files.length + after.files.length) * 100)); }
  const bset = new Set([...b.keys(),...(after.inventory?.excluded.map(f=>f.path)??[])]);
  for (const [i,f] of after.files.entries()) { const v = inspect(f); bi.set(f.path, v); bf.push(...v.findings, ...resolveRefs(f.path, v.refs, bset)); if (i % 50 === 0) progress(50 + Math.round(i / Math.max(1, after.files.length) * 50)); }
  const changes: FileChange[] = [], paired = new Set<string>();
  function add(path: string, kind: FileChange['kind'], oldPath?: string) {
    const prev = a.get(oldPath ?? path), next = b.get(path);
    const old = ai.get(oldPath ?? path), cur = bi.get(path);
    const d = lineDiff(prev?.text ?? '', next?.text ?? '');
    const om = new Map((old?.symbols ?? []).map(x => [x.name, x])), nm = new Map((cur?.symbols ?? []).map(x => [x.name, x]));
    const symbols: SymbolChange[] = [];
    for (const name of new Set([...om.keys(), ...nm.keys()])) {
      const x = om.get(name), y = nm.get(name);
      if (!x || !y || x.text !== y.text) symbols.push({name, kind: !x ? 'added' : !y ? 'removed' : 'modified', beforeLine: x?.line ?? 0, afterLine: y?.line ?? 0});
    }
    const details = [
      ...difference(old?.ui ?? [], cur?.ui ?? []).map(x => '화면 ' + x),
      ...difference(old?.config ?? [], cur?.config ?? []).map(x => '설정·의존성 ' + x)
    ];
    changes.push({path, ...(oldPath ? {oldPath} : {}), kind, added: d.added, removed: d.removed, symbols, details, limited: d.limited || (!!prev && prev.text === undefined) || (!!next && next.text === undefined)});
  }
  const removed = before.files.filter(f => !b.has(f.path)), added = after.files.filter(f => !a.has(f.path));
  for (const f of added) {
    const matches = removed.filter(x => x.hash === f.hash && !paired.has(x.path));
    if (matches.length === 1) { paired.add(matches[0].path); paired.add(f.path); add(f.path, 'renamed', matches[0].path); }
  }
  for (const f of removed) if (!paired.has(f.path)) add(f.path, 'removed');
  for (const f of added) if (!paired.has(f.path)) add(f.path, 'added');
  for (const f of after.files) if (a.has(f.path) && a.get(f.path)?.hash !== f.hash) add(f.path, 'modified');
  const ak = new Set(af.map(f => f.key)), bk = new Set(bf.map(f => f.key));
  const unique = (x: Finding[]) => Array.from(new Map(x.map(f => [f.key, f])).values());
  progress(100);
  return {changes: changes.sort((x,y) => x.path.localeCompare(y.path)), findings: {
    new: unique(bf.filter(f => !ak.has(f.key))), existing: unique(bf.filter(f => ak.has(f.key))), resolved: unique(af.filter(f => !bk.has(f.key)))
  }, beforeFiles: a.size, afterFiles: b.size};
}
