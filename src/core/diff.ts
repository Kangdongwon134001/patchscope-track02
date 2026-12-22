import { diffArrays, diffLines, type Change } from 'diff';
export function lineDiff(a: string, b: string, ignoreWhitespace = false) {
  if (a.length + b.length > 700_000) return {parts: [] as Change[], limited: true, added: 0, removed: 0};
  let parts: Change[] | undefined;
  if (ignoreWhitespace) {
    const lines=(s:string)=>s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const normalized=(s:string)=>s.replace(/\s+/g,'');
    const diff=diffArrays(lines(a),lines(b),{maxEditLength:1200,comparator:(x,y)=>normalized(x)===normalized(y)});
    parts=diff?.map(p=>({...p,value:p.value.join('')}));
  } else parts=diffLines(a,b,{maxEditLength:1200});
  if (!parts) return {parts: [] as Change[], limited: true, added: 0, removed: 0};
  return {parts, limited:false, added:parts.filter(x=>x.added).reduce((n,x)=>n+(x.count??0),0),
    removed:parts.filter(x=>x.removed).reduce((n,x)=>n+(x.count??0),0)};
}
export type DiffCell = {line:number;text:string;kind:'same'|'added'|'removed'};
export type DiffRow = {old?:DiffCell;next?:DiffCell};
export function alignDiff(parts: Change[]): DiffRow[] {
  const rows:DiffRow[]=[];let oldLine=1,newLine=1,removed:DiffCell[]=[],added:DiffCell[]=[];
  const flush=()=>{for(let i=0;i<Math.max(removed.length,added.length);i++)rows.push({old:removed[i],next:added[i]});removed=[];added=[];};
  for(const p of parts) {
    const lines=p.value.match(/[^\n]*\n|[^\n]+$/g)??[];
    for(const raw of lines) {
      const text=raw.replace(/\r?\n$/,'');
      if(p.removed)removed.push({line:oldLine++,text,kind:'removed'});
      else if(p.added)added.push({line:newLine++,text,kind:'added'});
      else {flush();rows.push({old:{line:oldLine++,text,kind:'same'},next:{line:newLine++,text,kind:'same'}});}
    }
  }
  flush();return rows;
}
