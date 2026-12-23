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
type Preference = {key: string; value: Settings};
type RecordStore<T> = {
  get(key: string): Promise<T | undefined>;
  put(value: T): Promise<unknown>;
  delete(key: string): Promise<unknown>;
  toArray(): Promise<T[]>;
};
function sessionStore<T>(keyOf: (value: T) => string): RecordStore<T> {
  const records = new Map<string, T>();
  return {
    async get(key) {const value = records.get(key); return value === undefined ? undefined : structuredClone(value);},
    async put(value) {const key = keyOf(value); records.set(key, structuredClone(value)); return key;},
    async delete(key) {records.delete(key);},
    async toArray() {return [...records.values()].map(value => structuredClone(value));},
  };
}
const temporary = {
  projects: sessionStore<Bundle>(value => value.project.id),
  preferences: sessionStore<Preference>(value => value.key),
};
let persistent: PatchDatabase | undefined;
let temporaryOnly = true;
let initialization: Promise<boolean> | undefined;
export const db = {
  get projects(): RecordStore<Bundle> {return temporaryOnly ? temporary.projects : persistent!.projects;},
  get preferences(): RecordStore<Preference> {return temporaryOnly ? temporary.preferences : persistent!.preferences;},
};
// A blocked or unavailable browser database must not prevent the workspace from opening.
export function initializeStorage(): Promise<boolean> {
  return initialization ??= (async () => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      persistent = new PatchDatabase();
      const database = persistent;
      await Promise.race([
        (async () => {await database.open(); await Promise.all([database.preferences.get('workspace'), database.projects.count()]);})(),
        new Promise<never>((_, reject) => {timeout = setTimeout(() => reject(Error('Storage unavailable')), 5000);}),
      ]);
      temporaryOnly = false;
      return true;
    } catch {
      try {persistent?.close();} catch {/* Keep the original database untouched. */}
      return false;
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  })();
}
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
