import {alignDiff,lineDiff} from './diff.ts';

export type ChangeEvidence={before:string;after:string;beforeLine:number;afterLine:number;explanation:string};
const operators:Record<string,string>={'*':'곱셈','+':'덧셈','-':'뺄셈','/':'나눗셈','%':'나머지',
  '===':'엄격한 같음','!==':'엄격한 다름','==':'같음','!=':'다름','>=':'이상','<=':'이하','>':'초과','<':'미만'};
const expression=/^\s*(?:return\s+|(?:[\w.]+\s*=\s*)?)([\w.]+)\s*(===|!==|==|!=|>=|<=|[+*/%<>-])\s*([\w.]+)\s*;?\s*$/;
const instrumental=(word:string)=>{const n=word.charCodeAt(word.length-1)-0xac00,tail=n>=0&&n<=11171?n%28:0;return word+(tail&&tail!==8?'으로':'로');};
function explainPair(a:string,b:string):string|undefined {
  const x=a.match(expression),y=b.match(expression);
  if(x&&y&&x[1]===y[1]&&x[3]===y[3]&&x[2]!==y[2])
    return '같은 두 값에 적용하는 연산이 '+operators[x[2]]+'에서 '+instrumental(operators[y[2]])+' 바뀌었습니다.';
  const has=(s:string,p:RegExp)=>p.test(s);
  if(!has(a,/\bstop(?:Immediate)?Propagation\s*\(/)&&has(b,/\bstop(?:Immediate)?Propagation\s*\(/))
    return '이벤트 전달을 막는 호출이 추가되었습니다. 뒤에 연결된 동작이 실행되는지 확인해 주세요.';
  if(has(a,/\bstop(?:Immediate)?Propagation\s*\(/)&&!has(b,/\bstop(?:Immediate)?Propagation\s*\(/))
    return '이벤트 전달을 막는 호출이 제거되었습니다.';
  const calls=(s:string)=>[...s.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)].map(m=>m[1]).filter(n=>!['if','for','while','switch','return'].includes(n));
  const old=calls(a),next=calls(b),removed=old.filter(n=>!next.includes(n)),added=next.filter(n=>!old.includes(n));
  if(removed.length&&!added.length)return '이 줄에서 '+removed.join(', ')+' 호출이 사라졌습니다. 다른 위치로 이동했는지 확인해 주세요.';
  if(added.length&&!removed.length)return '이 줄에 '+added.join(', ')+' 호출이 추가되었습니다.';
  if(/\b(?:if|elif|else|switch|case|while)\b/.test(a+' '+b))return '조건을 확인하는 줄이 변경되었습니다. 조건에 따라 실행되는 동작을 확인해 주세요.';
  if(/\breturn\b/.test(a+' '+b))return '함수가 반환하는 값 또는 반환식이 변경되었습니다.';
  if(/\b(?:localStorage|sessionStorage|indexedDB|save|writeFile)\b/i.test(a+' '+b))return '데이터 저장과 관련된 줄이 변경되었습니다.';
  if(/\b(?:location|navigate|redirect|pushState|replaceState)\b/i.test(a+' '+b))return '화면 이동과 관련된 줄이 변경되었습니다.';
  if(/\b(?:value|input|parseInt|Number)\b/.test(a+' '+b))return '입력값을 읽거나 변환하는 줄이 변경되었습니다.';
  if(/\b(?:reset|clear|initialize|init)\w*\b/i.test(a+' '+b))return '데이터를 초기화하는 부분이 변경되었습니다.';
  if(/\b(?:render|refresh|update|list)\w*\b/i.test(a+' '+b))return '목록이나 화면을 갱신하는 부분이 변경되었습니다.';
  return undefined;
}
// Line evidence is paired within a diff hunk. It describes syntax, never asserts a runtime cause.
export function changeEvidence(before:string,after:string,line:number,side:'before'|'after'='after'):ChangeEvidence|undefined {
  const diff=lineDiff(before,after);if(diff.limited)return;
  const rows=alignDiff(diff.parts).filter(r=>r.old?.kind==='removed'&&r.next?.kind==='added');
  const row=rows.find(r=>(side==='before'?r.old!.line:r.next!.line)===line)??
    rows.find(r=>Math.abs((side==='before'?r.old!.line:r.next!.line)-line)<=1);
  if(!row?.old||!row.next)return;
  const explanation=explainPair(row.old.text,row.next.text);if(!explanation)return;
  return {before:row.old.text.trim().slice(0,300),after:row.next.text.trim().slice(0,300),
    beforeLine:row.old.line,afterLine:row.next.line,explanation};
}
