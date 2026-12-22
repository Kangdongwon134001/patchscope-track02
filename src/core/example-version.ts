import type {Bundle} from './contracts.ts';

// Bump whenever the bundled example files, scenarios or recorded results change.
export const EXAMPLE_REVISION='2026-12-23.2';

async function fingerprint(b:Bundle):Promise<string> {
  const ids=new Map(b.versions.map((v,i)=>[v.id,i]));
  const content={
    name:b.project.name,
    versions:b.versions.map(v=>({label:v.label,origin:v.origin,files:v.files.map(f=>[f.path,f.hash])})),
    scenarios:b.scenarios,runs:b.runs.map(r=>({...r,versionId:ids.get(r.versionId)??r.versionId})),
    events:b.events,visuals:b.visuals,issues:b.issues,aiReviews:b.aiReviews,
    measurements:b.measurements,observations:b.observations,manualIssues:b.manualIssues,repairPlan:b.repairPlan,
    repairPlans:b.repairPlans,featureReviews:b.featureReviews,featureChecks:b.featureChecks,requestHistory:b.requestHistory,
  };
  const bytes=new TextEncoder().encode(JSON.stringify(content));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
export async function markExample(b:Bundle) {
  b.project.exampleRevision=EXAMPLE_REVISION;
  b.project.exampleBaseline=await fingerprint(b);
}
export async function isCurrentExample(b:Bundle):Promise<boolean> {
  return b.project.exampleRevision===EXAMPLE_REVISION && !!b.project.exampleBaseline &&
    b.project.exampleBaseline===await fingerprint(b);
}
