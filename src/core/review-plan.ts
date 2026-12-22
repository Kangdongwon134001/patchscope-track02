import {repairOptions, repairPlanSchema, pairKey, type Bundle, type RepairPlan, type RunResult} from './contracts.ts';
import type {UniversalAnalysis} from './universal.ts';
import {latestRun} from './results.ts';
import type {Analysis} from './compare.ts';

export const optionLabels:Record<typeof repairOptions[number],string>={
  design:'기존 디자인과 버튼 배치 유지',existing:'기존 정상 기능 유지',added:'업데이트로 추가한 기능 유지',
  data:'기존 데이터와 저장 방식 유지',unrelated:'관련 없는 파일 수정 최소화',libraries:'불필요한 라이브러리 추가 피하기',
  plan:'수정 전 원인과 계획 설명 요청',retest:'수정 후 같은 조건으로 다시 검사 요청',explain:'변경 파일과 이유 설명 요청',
};
export const scopeLabels={focused:'문제가 발생한 부분 중심',related:'관련 기능까지 함께 검토',custom:'파일 직접 지정'} as const;
export const categoryLabels={existing:'기존 기능',added:'새로 추가한 기능',screen:'화면과 데이터',custom:'직접 지정'} as const;
export const savedPlanFor=(b:Bundle,a:string,c:string)=>b.repairPlans[pairKey(a,c)]??
  (!b.versions.length||(b.versions[0]?.id===a&&b.versions[1]?.id===c)?b.repairPlan:undefined);
export const planFor=(b:Bundle,a:string,c:string)=>savedPlanFor(b,a,c)??suggestedPlan(b,a,c);
export const scenariosForPair=(b:Bundle,a:string,c:string)=>!b.project.exampleId||
  [a,c].every(id=>b.versions.some(v=>v.id===id&&v.origin==='준비된 예시 ZIP'))?b.scenarios:[];
export const featureLabels={existing:'기존 기능',changed:'직접 변경된 기능',affected:'변경의 영향을 받을 수 있는 기능',added:'추가된 기능',
  removed:'삭제 가능성',moved:'이름·위치 변경',review:'확인 필요'} as const;
export function suggestedPlan(b:Bundle, before:string, after:string):RepairPlan {
  const a=latestRun(b,before), next=latestRun(b,after);
  return repairPlanSchema.parse({checks:scenariosForPair(b,before,after).map(s=>{
    const added=s.introducedIn===after;
    const old=a?.cases.find(c=>c.id===s.id), cur=next?.cases.find(c=>c.id===s.id);
    return {id:'s:'+s.id.slice(0,118),label:s.name,category:added?'added':'existing',scenarioId:s.id,
      selected:added?cur?.status==='pass':old?.status==='pass'&&cur?.status==='pass'};
  })});
}
type TestState='pass'|'fail'|'blocked'|'missing'|'unknown'|'absent'|'unsupported';
const status=(run:RunResult|undefined,id:string):TestState=>run?.cases.find(c=>c.id===id)?.status??'missing';
const signature=(run:RunResult|undefined,id:string)=>run?.cases.find(c=>c.id===id)?.signature;
export const statusLabel:Record<TestState,string>={pass:'정상 작동 확인',fail:'문제 발생 확인',blocked:'실행 불가',missing:'검사하지 않음',
  unknown:'사용자 확인 필요',absent:'해당 버전에 없음',unsupported:'지원하지 않음'};
export type ReviewRow={id:string;name:string;category:keyof typeof categoryLabels; a:TestState;b:TestState;c:TestState;result:string;tone:'good'|'danger'|'warn'|'neutral';source?:'manual'|'automated'};
// A missing source reference is a review signal, never a runtime failure verdict.
export function structuralWarnings(b:Bundle,aId:string,bId:string,ab?:UniversalAnalysis,bc?:UniversalAnalysis) {
  if(!ab||!bc)return [];
  const selected=b.featureReviews[pairKey(aId,bId)]??[];
  return bc.features.filter(f=>f.category==='removed'&&f.present.before&&!f.present.after).flatMap(f=>{
    const prior=ab.features.find(x=>x.present.after&&(x.name===f.name||x.after.some(a=>f.before.some(c=>
      a.path===c.path&&!!a.symbol&&a.symbol===c.symbol))));
    if(!prior)return [];
    const role=selected.find(x=>x.id===prior.id)?.role;
    return [{name:prior.name,path:f.before[0]?.path??'',line:f.before[0]?.line??0,
      required:role==='keep'||role==='both'||prior.category==='added'}];
  });
}
export function reviewRows(b:Bundle,aId:string,bId:string,cId:string):ReviewRow[] {
  const a=latestRun(b,aId), mid=latestRun(b,bId), c=latestRun(b,cId), plan=planFor(b,aId,bId);
  const ids=new Set([...scenariosForPair(b,aId,bId).map(s=>s.id),...(plan?.checks.filter(x=>x.selected).flatMap(x=>x.scenarioId?[x.scenarioId]:[])??[])]);
  const rows:ReviewRow[]=[];
  for(const id of ids) {
    const sc=b.scenarios.find(s=>s.id===id), check=plan?.checks.find(x=>x.scenarioId===id&&x.selected);
    const category=check?.category??(sc?.introducedIn===bId?'added':'existing');
    const x=status(a,id),y=status(mid,id),z=status(c,id);
    const sigs=[signature(a,id),signature(mid,id),signature(c,id)].filter(Boolean);
    const comparable=new Set(sigs).size<=1;
    let result='추가 확인 필요',tone:ReviewRow['tone']='warn';
    if(comparable&&z==='fail'&&y==='pass'){result='수정 후 새 문제';tone='danger';}
    else if(comparable&&y==='fail'&&z==='fail'){result='아직 해결되지 않음';tone='danger';}
    else if(comparable&&y==='fail'&&z==='pass'&&(x==='pass'||category==='added')){result='기존 문제 해결';tone='good';}
    else if(comparable&&category==='added'&&y==='pass'&&z==='pass'){result='추가 기능 유지';tone='good';}
    else if(comparable&&x==='pass'&&z==='pass'&&y==='pass'){result='기존 기능 유지';tone='good';}
    else if(comparable&&x==='pass'&&z==='fail'){result='기존 기능 확인 필요';tone='danger';}
    rows.push({id,name:sc?.name??check?.label??id,category,a:x,b:y,c:z,result,tone});
  }
  for(const check of plan?.checks??[])if(check.selected&&!check.scenarioId)
    rows.push({id:check.id,name:check.label,category:check.category,a:'missing',b:'missing',c:'missing',result:'직접 확인 필요',tone:'warn'});
  for(const f of b.featureReviews[pairKey(aId,bId)]??[]) {
    if(f.excluded||(f.role==='none'&&!b.featureChecks.some(x=>x.pair===pairKey(aId,bId)&&x.featureId===f.id)))continue;
    const get=(v:string):TestState=>b.featureChecks.filter(x=>x.pair===pairKey(aId,bId)&&x.featureId===f.id&&x.versionId===v).at(-1)?.result??'missing';
    const x=get(aId),y=get(bId),z=get(cId);
    const missingRequired=z==='absent'&&(y==='pass'||f.role==='keep'||f.role==='both'||f.category==='added');
    const result=missingRequired?'유지할 기능이 수정본에 없음':z==='fail'?'수정본에서 문제 확인':y==='fail'&&z==='pass'?'문제 해결 확인':
      y==='pass'&&z==='pass'?'수정 후 유지 확인':'직접 확인 필요';
    rows.push({id:f.id,name:f.name,category:f.category==='added'?'added':'existing',a:x,b:y,c:z,result,source:'manual',
      tone:missingRequired||z==='fail'?'danger':z==='pass'&&(y==='pass'||y==='fail')?'good':'warn'});
  }
  return rows;
}
export function scopeReview(plan:RepairPlan|undefined,analysis:Analysis|undefined) {
  if(!plan||!analysis)return {outside:[] as string[],protected:[] as string[],libraries:[] as string[],conflicts:[] as string[]};
  const paths=[...new Set(analysis.changes.flatMap(c=>c.oldPath?[c.oldPath,c.path]:[c.path]))], allow=new Set(plan.allowedFiles), protect=new Set(plan.protectedFiles);
  return {
    outside:plan.scope==='custom'&&allow.size?paths.filter(p=>!allow.has(p)&&!protect.has(p)):[],
    protected:paths.filter(p=>protect.has(p)),
    libraries:plan.options.includes('libraries')?paths.filter(p=>/(^|\/)(package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/i.test(p)):[],
    conflicts:plan.allowedFiles.filter(p=>protect.has(p)),
  };
}
