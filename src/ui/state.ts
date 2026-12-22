import type { Bundle, Scenario, VisualPair } from '../core/contracts.ts';
import type { Analysis } from '../core/compare.ts';
import type { Settings } from '../core/store.ts';
export const pages = [
  ['project','프로젝트','folder'],
  ['overview','전체 검사 결과','grid'],['code','변경된 내용','code'],['tests','기능 검사','test'],
  ['visual','화면 변화 확인','image'],['behavior','사용자 이용 기록','chart'],['issues','발견된 문제','issue'],['plan','수정 조건','sliders'],['requests','AI 수정 요청서','copy'],['ai','AI 심층 분석','issue'],['report','검사 결과 보고서','report'],['recheck','수정한 프로그램 다시 확인하기','refresh'],['settings','설정','settings']
] as const;
export type Page = typeof pages[number][0] | 'home';
export type ViewState = {
  settings: Settings; contentTab?: 'features'|'files'|'code'; focusLine?:number; advancedPlan?:boolean; bundle?: Bundle; projects: {id:string;name:string;updatedAt:string;stage?:string}[];
  page: Page; analysis?: Analysis; progress: number | null; busy: string; error: string;
  selectedFile: string; diffMode: 'split'|'unified'; diffPage: number; ignoreWhitespace: boolean; search: string; changeFilter: string;
  scenarioId: string; issueFilter: string; source: 'user'|'automated'|'manual'|'synthetic'; feature: string; level: string;
  traceProject:string; traceBefore:string; traceAfter:string; traceFrom:string; traceTo:string;
  bridgeConnected:boolean;
  recheck?:{normal:string;fault:string;fixed:string};
  recheckAnalysis?:{key:string;ab:Analysis;bc:Analysis;ac:Analysis}; recheckBusy?:boolean;
  visualId: string; visualResult?: {width:number;height:number;changed:number;percent:number;diff:string;dimensionsChanged:boolean};
  visualThreshold: number; visualMode: 'slider'|'diff'; slider: number;
};
export type Example = {id:string;name:string;versions:string[];description:string;scenarios:Scenario[];seeded:string[];files:Record<string,{path:string;bytes:number;hash:string}[]>};
export function currentVersions(s: ViewState) {
  return {before:s.bundle?.versions.find(v=>v.id===s.settings.before), after:s.bundle?.versions.find(v=>v.id===s.settings.after)};
}
export function activeVisual(s: ViewState): VisualPair | undefined {return s.bundle?.visuals.find(v=>v.id===s.visualId);}
