import type {Bundle, Version} from './contracts.ts';
import type {Analysis} from './compare.ts';
import {lineDiff} from './diff.ts';
import {changeEvidence,type ChangeEvidence} from './change-explain.ts';

export type ManualIssue=Bundle['manualIssues'][number];
export type CodeCandidate={path:string;line:number;reason:string;symbol?:string;side?:'before'|'after';change?:ChangeEvidence};

const aliases:Record<string,string[]>={
  '그만하기':['stop','quit','exit'], '종료':['stop','quit','exit','close'],
  '시작':['start','begin'], '저장':['save','submit'], '삭제':['delete','remove','clear'],
  '취소':['cancel','close'], '완료':['complete','done'], '검색':['search','filter'],
  '추가':['add','create'], '계산':['calculate','compute'], '초기화':['reset','clear']
};
export function describeCandidate(text:string,line:number,label:string):string {
  const lines=text.split('\n'), lo=Math.max(0,line-4), hi=Math.min(lines.length,line+3);
  const blocked=lines.slice(lo,hi).findIndex(s=>/\b(?:stopImmediatePropagation|stopPropagation)\s*\(/.test(s));
  const subject=label?'“'+label+'” 관련 표현':'검사 단계와 일치하는 표현';
  return subject+'이 '+line+'행에 있습니다.'+(blocked>=0?
    ' 근처 '+(lo+blocked+1)+'행에는 이벤트 전달을 막는 코드가 있어 함께 확인할 필요가 있습니다.':
    ' 변경 내용과 실제 동작을 함께 확인해 주세요.');
}
function termsFor(m:ManualIssue) {
  const text=[m.feature,m.part??'',m.expected,m.actual,m.errorMessage??'',m.afterWork??'',...m.steps].join(' ');
  const words=[...text.matchAll(/[가-힣A-Za-z][가-힣A-Za-z0-9_-]{1,}/g)].map(x=>x[0].replace(/(?:에서는|에서|으로|하면|합니다|하기|버튼|을|를|이|가|는|은)$/,''));
  const ignored=new Set(['버튼','화면','기능','문제','확인','동작','선택','누르','정상','발생','수정','다시','프로그램','표시','않습','없습']);
  const terms=new Set(words.filter(w=>w.length>=2&&!ignored.has(w)));
  for(const [ko,en] of Object.entries(aliases))if(text.includes(ko))for(const word of en)terms.add(word);
  return [...terms].slice(0,60);
}
export function manualCandidates(m:ManualIssue,analysis:Analysis|undefined,after:Version|undefined,before:Version|undefined):CodeCandidate[] {
  if(!analysis||!after||!before)return [];
  const terms=termsFor(m), found:{path:string;line:number;label:string;score:number;text:string;symbol?:string;linked?:boolean;side:'before'|'after'}[]=[];
  const features=analysis.universal?.features??[];
  const identifier=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const named=new Set([m.feature,m.part??'',...terms].map(identifier).filter(Boolean));
  const linked=features.filter(f=>f.id===m.featureId||f.name===m.feature||f.name===m.part||
    [...f.before,...f.after].some(l=>!!l.symbol&&named.has(identifier(l.symbol))));
  const locations=linked.flatMap(f=>f.after);
  const oldLocations=linked.flatMap(f=>f.before);
  const oldFiles=new Map(before.files.map(f=>[f.path,f.text]));
  const newFiles=new Map(after.files.map(f=>[f.path,f.text]));
  const stopProblem=terms.some(t=>['stop','quit','exit','close'].includes(t.toLowerCase()));
  for(const c of analysis.changes) {
    const text=newFiles.get(c.path);
    const old=oldFiles.get(c.oldPath??c.path)??'';
    if(text===undefined&&c.kind!=='removed')continue;
    const diff=lineDiff(old,text??'');if(diff.limited)continue;
    const oldLines=stopProblem?old.split('\n'):[],newLines=stopProblem?(text??'').split('\n'):[];
    let line=1,oldLine=1;
    for(const part of diff.parts) {
      const lines=part.value.match(/[^\n]*\n|[^\n]+$/g)??[];
      for(const raw of lines) {
        if(part.added||part.removed) {
          const lower=raw.toLowerCase();
          const matches=terms.filter(t=>lower.includes(t.toLowerCase()));
          const specific=matches.filter(t=>/[가-힣]/.test(t)||new RegExp('(?:^|[^a-z0-9])'+t.toLowerCase().replace(/[^a-z0-9]/g,'')+'(?:$|[^a-z0-9])').test(lower));
          const side=part.removed?'before':'after', at=part.removed?oldLine:line;
          const location=(part.removed?oldLocations:locations).find(l=>
            l.path===(part.removed?(c.oldPath??c.path):c.path)&&at>=l.line&&at<=l.endLine);
          if(specific.length||location) {
            const blocksEvent=stopProblem&&specific.length>0&&/\b(?:stopImmediatePropagation|stopPropagation)\s*\(/.test(
              (side==='before'?oldLines:newLines).slice(Math.max(0,at-4),at+3).join('\n'));
            const label=specific[0]??m.feature,score=specific.length*4+(location?30:0)+(blocksEvent?70:0)+(side==='after'?1:0)+(lower.includes('data-action')?2:0);
            found.push({path:c.path,line:at,label,text:(part.removed?old:text)??'',score,symbol:location?.symbol,linked:!!location,side});
          }
        }
        if(!part.removed)line++;if(!part.added)oldLine++;
      }
    }
  }
  if(!found.length)for(const l of locations) {
    const text=newFiles.get(l.path);if(text!==undefined)found.push({path:l.path,line:l.line,label:m.feature,text,
      score:1,symbol:l.symbol,linked:true,side:'after'});
  }
  const unique=new Set<string>();
  return found.sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path)||a.line-b.line)
    .filter(x=>{if(unique.has(x.path))return false;unique.add(x.path);return true;})
    .slice(0,3).map(({path,line,label,text,symbol,linked,side})=>{
      const change=changeEvidence(oldFiles.get(analysis.changes.find(c=>c.path===path)?.oldPath??path)??'',newFiles.get(path)??'',line,side,[m.feature,m.part??'',m.expected,m.actual,...m.steps].join(' '));
      return {path,line,symbol,side,change,reason:(change?change.explanation+' ':describeCandidate(text,line,label)+' ')+
        (linked?'선택한 기능의 화면·함수와 연결됩니다.':'입력한 현상과 관련된 표현이 있습니다.')};
    });
}
