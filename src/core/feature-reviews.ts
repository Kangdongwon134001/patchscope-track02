import {pairKey, type Bundle, type FeatureReview} from './contracts.ts';
import type {UniversalAnalysis} from './universal.ts';

export function reviewsFor(b:Bundle,a:string,c:string,analysis?:UniversalAnalysis):FeatureReview[] {
  const saved=b.featureReviews[pairKey(a,c)];
  return saved??(analysis?.features??[]).map(f=>({id:f.id,name:f.name,description:f.description,category:f.category,
    role:'none',confirmed:false,excluded:false,manual:false}));
}
