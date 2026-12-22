import Dexie, { type Table } from 'dexie';
import { bundleSchema, uid, now, type Bundle } from './contracts.ts';

export type Settings = {theme: 'light' | 'dark'; mode:'simple'|'detail'; selected: string; before: string; after: string; minSamples: number; ratePp: number; timePct: number; includeGenerated: boolean; excludePatterns:string};
export const defaultSettings: Settings = {theme: 'light',mode:'simple', selected: '', before: '', after: '', minSamples: 5, ratePp: 10, timePct: 20, includeGenerated: false,excludePatterns:''};
class PatchDatabase extends Dexie {
  projects!: Table<Bundle, string>;
  preferences!: Table<{key: string; value: Settings}, string>;
  constructor() {
    super('patchscope-workspace-v2');
    this.version(1).stores({projects: 'project.id,project.updatedAt', preferences: 'key'});
  }
}
export const db = new PatchDatabase();
export async function settings(): Promise<Settings> { return {...defaultSettings, ...(await db.preferences.get('workspace'))?.value}; }
export async function saveSettings(value: Settings) { await db.preferences.put({key: 'workspace', value}); }
export async function saveProject(b: Bundle) {
  b.project.updatedAt = now();
  await db.projects.put(bundleSchema.parse(b));
}
export async function restoreProject(raw: unknown) {
  const b = bundleSchema.parse(raw);
  if (await db.projects.get(b.project.id)) b.project.id = uid();
  await saveProject(b); return b;
}
export function download(name: string, value: string | Blob, mime = 'application/json') {
  const blob = typeof value === 'string' ? new Blob([value], {type: mime}) : value;
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function readText(file: File, max = 30 * 1024 * 1024) {
  if (file.size > max) throw Error('파일 크기 제한을 넘었습니다.');
  return file.text();
}
