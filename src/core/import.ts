import { Unzip, UnzipInflate } from 'fflate';
import { safePath, type SourceFile, type ImportInventory } from './contracts.ts';

export const LIMITS = { files: 2500, total: 30 * 1024 * 1024, archive: 20 * 1024 * 1024, text: 2 * 1024 * 1024 };
const generated = /(^|\/)(?:node_modules|\.git|dist|build|coverage|\.next|\.cache|\.vite|out|vendor|venv|\.venv|__pycache__|target|bin|obj|\.gradle|\.idea)(?:\/|$)|(?:\.min\.js|\.map|\.pyc|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/i;
const secret=/(^|\/)(?:\.env(?:\.[^/]*)?|credentials(?:\.[^/]*)?|service[-_]?account[^/]*\.json|id_(?:rsa|ed25519)(?:\.pub)?)$|\.(?:pem|p12|pfx|key)$/i;
const media=/\.(?:png|jpe?g|gif|webp|ico|mp[34]|mov|wav|woff2?|ttf|exe|dll|apk|aab|class|jar|so|dylib|o|obj|pdf|docx?)$/i;
export function exclusionReason(p:string,includeGenerated=false,patterns:string[]=[]) {
  if(secret.test(p))return '인증정보 보호';
  if(!includeGenerated&&generated.test(p))return '의존성·빌드·캐시 또는 생성 파일';
  if(media.test(p))return '미디어 또는 실행·문서 파일';
  if(patterns.some(x=>patternRegex(x).test(p)))return '사용자 지정 제외';
  return '';
}
export const isText = (p: string) => /\.(?:[cm]?[jt]sx?|html?|css|scss|json|md|txt|ya?ml|xml|svg|vue|svelte|py|java|go|rs|sql|sh|ps1|toml|webmanifest|c|h|cpp|cc|cxx|hpp|hxx|cs|csproj|sln|kt|rb|php|swift|dart|lua|r|gradle|properties|ini|cfg|vue|jsx|tsx)$/i.test(p) || /(?:^|\/)(?:README|LICENSE|Dockerfile|Makefile|CMakeLists\.txt|\.gitignore)$/i.test(p);
const patternsCache=new Map<string,RegExp>();
export function parseExcludes(value:string):string[] {
  const patterns=[...new Set(value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
  if(patterns.length>30 || patterns.some(x=>x.length>150 || /[\u0000-\u001f]/.test(x) || x.startsWith('/') || x.split('/').includes('..')))
    throw Error('제외 패턴은 상대 경로로 최대 30개, 각 150자까지 입력하세요.');
  return patterns;
}
function patternRegex(pattern:string) {
  const cached=patternsCache.get(pattern);if(cached)return cached;
  const p=pattern.replace(/\/$/,'');let source=p.includes('/')?'^':'(?:^|/)';
  for(let i=0;i<p.length;i++) {
    const c=p[i];
    if(c==='*' && p[i+1]==='*') {
      if(p[i+2]==='/'){source+='(?:.*/)?';i+=2;} else {source+='.*';i++;}
    } else if(c==='*')source+='[^/]*';
    else if(c==='?')source+='[^/]';
    else source+='\\^$+?.()|[]{}'.includes(c)?'\\'+c:c;
  }
  const re=new RegExp(source+'(?:/.*)?$','i');
  if(patternsCache.size>100)patternsCache.clear();patternsCache.set(pattern,re);return re;
}
export const excluded = (p: string, includeGenerated = false, patterns:string[]=[]) =>
  !!exclusionReason(p,includeGenerated,patterns);
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
export async function blobHash(data: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`blob ${data.byteLength}\0`);
  const bytes = new Uint8Array(header.length + data.length); bytes.set(header); bytes.set(data, header.length);
  return hex(await crypto.subtle.digest('SHA-1', bytes));
}
function validPath(p: string): string {
  const normalized = p.replace(/^\.\//, '');
  if (!safePath(normalized)) throw Error(`허용되지 않는 경로입니다. ${p.slice(0, 100)}`);
  return normalized;
}
export async function makeFile(path: string, data: Uint8Array): Promise<SourceFile> {
  path = validPath(path);
  const f: SourceFile = {path, bytes: data.length, hash: await blobHash(data)};
  if (isText(path) && data.length <= LIMITS.text && !data.includes(0)) {
    try { f.text = new TextDecoder('utf-8', {fatal: true}).decode(data); } catch { /* binary or non UTF-8 */ }
  }
  return f;
}
export async function importFiles(files: File[], includeGenerated = false, progress: (n: number) => void = () => {}, patterns:string[]=[],audit?:(v:ImportInventory)=>void): Promise<SourceFile[]> {
  const relative = files.map(f => f.webkitRelativePath || f.name);
  const folder = relative.length > 0 && relative.every(p => p.includes('/') && p.split('/')[0] === relative[0].split('/')[0]);
  const all=files.map((f, i) => ({f, path: validPath(folder ? relative[i].split('/').slice(1).join('/') : relative[i])}));
  const skipped=all.flatMap(x=>{const reason=exclusionReason(x.path,includeGenerated,patterns);return reason?[{path:x.path,reason}]:[];});
  audit?.({total:all.length,excluded:skipped.slice(0,10000)});
  const selected=all.filter(x=>!excluded(x.path,includeGenerated,patterns));
  if (!selected.length) throw Error('분석할 소스 파일이 없습니다. EXE·APK의 내부 코드는 분석할 수 없습니다. 소스가 포함된 폴더나 ZIP을 선택하세요.');
  if (selected.length > LIMITS.files || selected.reduce((n, x) => n + x.f.size, 0) > LIMITS.total) throw Error('파일 수 2,500개, 전체 30 MiB 제한을 넘었습니다.');
  if (new Set(selected.map(x => x.path)).size !== selected.length) throw Error('중복 경로가 있습니다.');
  const result: SourceFile[] = [];
  for (const [i, x] of selected.entries()) { result.push(await makeFile(x.path, new Uint8Array(await x.f.arrayBuffer()))); progress(i + 1); }
  return result.sort((a, b) => a.path.localeCompare(b.path));
}
export async function importZip(file: File, includeGenerated = false, progress: (n: number) => void = () => {}, patterns:string[]=[],audit?:(v:ImportInventory)=>void): Promise<SourceFile[]> {
  if (file.size > LIMITS.archive) throw Error('ZIP 파일은 20 MiB 이하여야 합니다.');
  const input = new Uint8Array(await file.arrayBuffer());
  const entries: {path: string; data: Uint8Array}[] = [];
  let total = 0, count = 0;const allPaths:string[]=[],skipped:{path:string;reason:string}[]=[];
  const unzip = new Unzip(entry => {
    if (entry.name.endsWith('/')) return;
    const path = validPath(entry.name);
    allPaths.push(path);
    if(allPaths.length>15000)throw Error('ZIP 항목 수 제한을 넘었습니다.');
    const reason=exclusionReason(path,includeGenerated);
    if(reason){skipped.push({path,reason});return;}
    if (++count > LIMITS.files) throw Error('ZIP 파일 수 제한을 넘었습니다.');
    const chunks: Uint8Array[] = []; let size = 0;
    entry.ondata = (err, chunk, final) => {
      if (err) throw err;
      size += chunk.length; total += chunk.length;
      if (total > LIMITS.total || size > LIMITS.total) throw Error('ZIP 압축 해제 크기 제한을 넘었습니다.');
      chunks.push(chunk);
      if (final) { const data = new Uint8Array(size); let offset = 0; for (const c of chunks) { data.set(c, offset); offset += c.length; } entries.push({path, data}); }
    };
    entry.start();
  });
  unzip.register(UnzipInflate);
  try {
    for (let i = 0; i < input.length; i += 16384) {
      unzip.push(input.subarray(i, i + 16384), i + 16384 >= input.length);
      if (i % 65536 === 0) { progress(entries.length); await new Promise(r => setTimeout(r, 0)); }
    }
  } catch (e) {
    if(e instanceof Error&&/[가-힣]/.test(e.message))throw e;
    throw Error('ZIP을 읽지 못했습니다. 압축이 손상되었는지 확인하고 다시 선택해 주세요.');
  }
  if (!entries.length) throw Error('ZIP에 분석 가능한 소스가 없습니다. EXE·APK 대신 소스 폴더가 포함된 ZIP을 선택하세요.');
  const roots = allPaths.map(x => x.split('/'));
  const strip = roots.every(x => x.length > 1 && x[0] === roots[0][0]);
  const out: SourceFile[] = [];
  for (const [i, x] of entries.entries()) {
    const path=strip ? x.path.split('/').slice(1).join('/') : x.path;
    const reason=exclusionReason(path,includeGenerated,patterns);
    if(!reason)out.push(await makeFile(path,x.data));else skipped.push({path:x.path,reason});progress(i+1);
  }
  audit?.({total:allPaths.length,excluded:skipped.slice(0,10000).map(x=>({...x,path:strip?x.path.split('/').slice(1).join('/'):x.path}))});
  if(!out.length)throw Error('제외 패턴 적용 후 분석할 파일이 없습니다.');
  if (new Set(out.map(x => x.path)).size !== out.length) throw Error('ZIP에 중복 경로가 있습니다.');
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
export function parseRepo(input: string): {owner: string; repo: string} {
  let u: URL; try { u = new URL(input); } catch { throw Error('GitHub 저장소 URL을 입력하세요.'); }
  const parts = u.pathname.replace(/\/$/, '').split('/').filter(Boolean);
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || parts.length !== 2 || !parts.every(s => /^[\w.-]+$/.test(s))) throw Error('https://github.com/소유자/저장소 형식이 필요합니다.');
  return {owner: parts[0], repo: parts[1].replace(/\.git$/, '')};
}
async function gh(path: string): Promise<any> {
  const r = await fetch('https://api.github.com' + path, {headers: {Accept: 'application/vnd.github+json'}});
  if (r.status === 403 || r.status === 429) throw Error(`GitHub 요청 제한입니다. 재시도 가능 시각 ${r.headers.get('x-ratelimit-reset') ? new Date(Number(r.headers.get('x-ratelimit-reset')) * 1000).toLocaleString('ko-KR') : '확인 불가'}`);
  if (!r.ok) throw Error(`GitHub 응답 ${r.status}. 공개 저장소와 버전을 확인하세요.`);
  return r.json();
}
export async function githubRefs(url: string) {
  const {owner, repo} = parseRepo(url); const base = `/repos/${owner}/${repo}`;
  const info = await gh(base); if (info.private) throw Error('공개 저장소만 지원합니다.');
  const [commits, tags] = await Promise.all([gh(base + '/commits?per_page=20'), gh(base + '/tags?per_page=20')]);
  return {defaultBranch: String(info.default_branch), commits: (commits as any[]).map(c => ({id: String(c.sha), label: String(c.commit.message).split('\n')[0]})), tags: (tags as any[]).map(t => String(t.name))};
}
export async function importGithub(url: string, ref: string, includeGenerated = false, progress: (n: number) => void = () => {}, patterns:string[]=[],audit?:(v:ImportInventory)=>void): Promise<SourceFile[]> {
  const {owner, repo} = parseRepo(url);
  if (!ref || ref.length > 200) throw Error('버전을 선택하세요.');
  const base = `/repos/${owner}/${repo}`;
  const info = await gh(base); if (info.private) throw Error('공개 저장소만 지원합니다.');
  const commit = await gh(base + '/commits/' + encodeURIComponent(ref));
  const tree = await gh(base + '/git/trees/' + commit.commit.tree.sha + '?recursive=1');
  if (tree.truncated) throw Error('GitHub 파일 목록이 잘렸습니다. ZIP 또는 폴더를 사용하세요.');
  const all=(tree.tree as any[]).filter(x=>x.type==='blob');
  const skipped=all.flatMap(x=>{const reason=exclusionReason(x.path,includeGenerated,patterns);return reason?[{path:validPath(x.path),reason}]:[];});
  audit?.({total:all.length,excluded:skipped.slice(0,10000)});
  const items = all.filter(x => !excluded(x.path, includeGenerated,patterns));
  if (items.length > LIMITS.files || items.reduce((n, x) => n + (x.size || 0), 0) > LIMITS.total) throw Error('저장소가 크기 제한을 넘었습니다. ZIP 또는 폴더를 사용하세요.');
  const result: SourceFile[] = []; let next = 0;
  async function worker() {
    while (next < items.length) {
      const x = items[next++], path = validPath(String(x.path));
      const f: SourceFile = {path, bytes: Number(x.size) || 0, hash: String(x.sha)};
      if (isText(path) && f.bytes <= LIMITS.text) {
        const raw = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${commit.sha}/${path.split('/').map(encodeURIComponent).join('/')}`);
        if (!raw.ok) throw Error(`파일 읽기 실패 · ${path} (${raw.status})`);
        const data = new Uint8Array(await raw.arrayBuffer());
        if (data.length > LIMITS.text || await blobHash(data) !== f.hash) throw Error(`파일 무결성을 확인할 수 없습니다. ${path}`);
        try { f.text = new TextDecoder('utf-8', {fatal: true}).decode(data); } catch { /* non UTF-8 */ }
      }
      result.push(f); progress(result.length);
    }
  }
  await Promise.all(Array.from({length: 4}, worker));
  if (!result.length) throw Error('저장소에 분석할 파일이 없습니다.');
  return result.sort((a, b) => a.path.localeCompare(b.path));
}
