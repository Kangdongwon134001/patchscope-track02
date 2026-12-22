import {pairKey, type Bundle, type FeatureReview} from './contracts.ts';
import type {UniversalAnalysis} from './universal.ts';

export function reviewsFor(b:Bundle,a:string,c:string,analysis?:UniversalAnalysis):FeatureReview[] {
  const saved=b.featureReviews[pairKey(a,c)];
  const fresh:FeatureReview[]=(analysis?.features??[]).map(f=>({id:f.id,name:f.name,description:f.description,category:f.category,
    role:'none',confirmed:false,excluded:false,manual:false}));
  if(!saved)return fresh;
  // Preserve user decisions and custom entries while exposing newly discovered candidates.
  const current=new Map(fresh.map(f=>[f.id,f]));
  return [...saved.map(f=>{const next=current.get(f.id);return next&&!f.confirmed&&!f.manual?{...f,name:next.name,description:next.description,category:next.category}:f;}),
    ...fresh.filter(f=>!saved.some(s=>s.id===f.id))];
}
