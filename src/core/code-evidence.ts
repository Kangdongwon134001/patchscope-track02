import type {Bundle, Version} from './contracts.ts';
import type {Analysis} from './compare.ts';
import {lineDiff} from './diff.ts';

export type ManualIssue=Bundle['manualIssues'][number];
export type CodeCandidate={path:string;line:number;reason:string;symbol?:string};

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
  const text=[m.feature,m.part??'',m.expected,m.actual,...m.steps].join(' ');
  const words=[...text.matchAll(/[가-힣A-Za-z][가-힣A-Za-z0-9_-]{1,}/g)].map(x=>x[0].replace(/(?:에서는|에서|으로|하면|합니다|하기|버튼|을|를|이|가|는|은)$/,''));
  const ignored=new Set(['버튼','화면','기능','문제','확인','동작','선택','누르','정상','발생','수정','다시','프로그램','표시','않습','없습']);
  const terms=new Set(words.filter(w=>w.length>=2&&!ignored.has(w)));
  for(const [ko,en] of Object.entries(aliases))if(text.includes(ko))for(const word of en)terms.add(word);
  return [...terms].slice(0,60);
}
export function manualCandidates(m:ManualIssue,analysis:Analysis|undefined,after:Version|undefined,before:Version|undefined):CodeCandidate[] {
  if(!analysis||!after||!before)return [];
  const terms=termsFor(m), found:{path:string;line:number;label:string;score:number;text:string}[]=[];
  const oldFiles=new Map(before.files.map(f=>[f.path,f.text]));
  const newFiles=new Map(after.files.map(f=>[f.path,f.text]));
  for(const c of analysis.changes) {
    if(c.kind==='removed')continue;
    const text=newFiles.get(c.path);
    const old=oldFiles.get(c.oldPath??c.path)??'';
    if(text===undefined)continue;
    const diff=lineDiff(old,text);if(diff.limited)continue;
    let line=1;
    for(const part of diff.parts) {
      if(part.removed)continue;
      const lines=part.value.match(/[^\n]*\n|[^\n]+$/g)??[];
      for(const raw of lines) {
        if(part.added) {
          const lower=raw.toLowerCase();
          const matches=terms.filter(t=>lower.includes(t.toLowerCase()));
          const specific=matches.filter(t=>/[가-힣]/.test(t)||new RegExp('(?:^|[^a-z0-9])'+t.toLowerCase().replace(/[^a-z0-9]/g,'')+'(?:$|[^a-z0-9])').test(lower));
          if(specific.length) {
            const label=specific[0],score=specific.length*4+(lower.includes('data-action')?2:0)+(c.kind==='added'?1:0);
            found.push({path:c.path,line,label,text,score});
          }
        }
        line++;
      }
    }
  }
  const unique=new Set<string>();
  return found.sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path)||a.line-b.line)
    .filter(x=>{if(unique.has(x.path))return false;unique.add(x.path);return true;})
    .slice(0,3).map(({path,line,label,text})=>({path,line,reason:describeCandidate(text,line,label)}));
}
