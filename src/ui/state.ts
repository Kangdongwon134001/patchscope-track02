import type { Bundle, Scenario, VisualPair } from '../core/contracts.ts';
import type { Analysis } from '../core/compare.ts';
import type { Settings } from '../core/store.ts';
export const pages = [
  ['overview','검증 개요','grid'],['code','코드 비교','code'],['tests','테스트 센터','test'],
  ['visual','화면 비교','image'],['behavior','행동 분석','chart'],['issues','문제 관리','issue'],['report','검증 보고서','report'],['recheck','수정 후 재검사','refresh'],['settings','설정','settings']
] as const;
export type Page = typeof pages[number][0] | 'home';
export type ViewState = {
  settings: Settings; bundle?: Bundle; projects: {id:string;name:string;updatedAt:string}[];
  page: Page; analysis?: Analysis; progress: number | null; busy: string; error: string;
  selectedFile: string; diffMode: 'split'|'unified'; diffPage: number; ignoreWhitespace: boolean; search: string; changeFilter: string;
  scenarioId: string; issueFilter: string; source: 'user'|'automated'|'manual'|'synthetic'; feature: string; level: string;
  traceProject:string; traceBefore:string; traceAfter:string; traceFrom:string; traceTo:string;
  bridgeConnected:boolean;
  recheck?:{normal:string;fault:string;fixed:string};
  visualId: string; visualResult?: {width:number;height:number;changed:number;percent:number;diff:string;dimensionsChanged:boolean};
  visualThreshold: number; visualMode: 'slider'|'diff'; slider: number;
};
export type Example = {id:string;name:string;versions:string[];description:string;scenarios:Scenario[];seeded:string[];files:Record<string,{path:string;bytes:number;hash:string}[]>};
export function currentVersions(s: ViewState) {
  return {before:s.bundle?.versions.find(v=>v.id===s.settings.before), after:s.bundle?.versions.find(v=>v.id===s.settings.after)};
}
export function activeVisual(s: ViewState): VisualPair | undefined {return s.bundle?.visuals.find(v=>v.id===s.visualId);}
