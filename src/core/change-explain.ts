import {alignDiff,lineDiff} from './diff.ts';

export type ChangeEvidence={before:string;after:string;beforeLine:number;afterLine:number;explanation:string};
const operators:Record<string,string>={'*':'곱셈','+':'덧셈','-':'뺄셈','/':'나눗셈','%':'나머지',
  '===':'엄격한 같음','!==':'엄격한 다름','==':'같음','!=':'다름','>=':'이상','<=':'이하','>':'초과','<':'미만'};
const expression=/^\s*(?:return\s+|(?:[\w.]+\s*=\s*)?)([\w.]+)\s*(===|!==|==|!=|>=|<=|[+*/%<>-])\s*([\w.]+)\s*;?\s*$/;
const instrumental=(word:string)=>{const n=word.charCodeAt(word.length-1)-0xac00,tail=n>=0&&n<=11171?n%28:0;return word+(tail&&tail!==8?'으로':'로');};
const names:Record<string,string>={limit:'정원',visitors:'입장 인원',capacity:'수용량',hours:'시간 값',minutes:'분 값',seconds:'초 값',quantity:'수량',qty:'수량',count:'횟수',price:'가격',fee:'요금'};
const operations:Record<string,(a:string,b:string)=>string>={
  '*':(a,b)=>a+'에 '+b+'을 곱합니다', '+':(a,b)=>a+'에 '+b+'을 더합니다',
  '-':(a,b)=>a+'에서 '+b+'을 뺍니다', '/':(a,b)=>a+'을 '+b+'으로 나눕니다',
  '%':(a,b)=>a+'을 '+b+'으로 나눈 나머지를 구합니다'
};
const formatNumber=(n:number)=>n.toLocaleString('ko-KR',{maximumFractionDigits:6});
function operand(s:string){return /^\d+(?:\.\d+)?$/.test(s)?formatNumber(Number(s)):names[s]??s+' 값';}
function evaluate(a:number,op:string,b:number):number|undefined {
  const n=op==='*'?a*b:op==='+'?a+b:op==='-'?a-b:op==='/'&&b!==0?a/b:op==='%'&&b!==0?a%b:NaN;
  return Number.isFinite(n)&&Math.abs(n)<1e12?n:undefined;
}
function arithmeticDetail(x:RegExpMatchArray,y:RegExpMatchArray,context:string):string {
  const old=operations[x[2]],next=operations[y[2]];
  if(!old||!next)return '';
  let detail=' 변경 전에는 '+old(operand(x[1]),operand(x[3]))+'. 변경 후에는 '+next(operand(y[1]),operand(y[3]))+'.';
  const units:Record<string,string>={hours:'시간',minutes:'분',seconds:'초',quantity:'개',qty:'개',count:'회'};
  const unit=units[x[1]];
  if(unit&&/^\d+(?:\.\d+)?$/.test(x[3])){
    const matches=[...context.matchAll(new RegExp('(\\d+(?:\\.\\d+)?)\\s*'+unit,'g'))];
    const values=[...new Set(matches.map(m=>Number(m[1])))];
    if(values.length===1&&values[0]>=0){
      const a=values[0],b=Number(x[3]),before=evaluate(a,x[2],b),after=evaluate(a,y[2],b);
      if(before!==undefined&&after!==undefined)detail+=' 입력한 '+formatNumber(a)+unit+' 기준 계산값은 변경 전 '+formatNumber(before)+', 변경 후 '+formatNumber(after)+'입니다.';
    }
  }
  const semantic:Record<string,{label:string;patterns:string[]}>={
    limit:{label:'정원',patterns:['정원','최대 인원']},
    visitors:{label:'입장 인원',patterns:['입장 인원','방문 인원','방문객']},
    capacity:{label:'수용량',patterns:['수용량','정원']}
  };
  const first=semantic[x[1]],second=semantic[x[3]];
  if(first&&second&&x[1]!==x[3]) {
    const values=(key:string,patterns:string[])=>{
      const found:number[]=[];
      for(const p of patterns)for(const m of context.matchAll(new RegExp(p+'\\s*(?:은|는|이|가|:)?\\s*(\\d+(?:\\.\\d+)?)\\s*(명|개|석)','g')))found.push(Number(m[1]));
      if(key==='visitors')for(const m of context.matchAll(/(\d+(?:\.\d+)?)\s*명(?:이|은|이서)?\s*(?:입장|방문)/g))found.push(Number(m[1]));
      return [...new Set(found)];
    };
    const av=values(x[1],first.patterns),bv=values(x[3],second.patterns);
    if(av.length===1&&bv.length===1&&av[0]>=0&&bv[0]>=0) {
      const before=evaluate(av[0],x[2],bv[0]),after=evaluate(av[0],y[2],bv[0]);
      if(before!==undefined&&after!==undefined)detail+=' 입력에서 확인한 '+first.label+' '+formatNumber(av[0])+', '+second.label+' '+formatNumber(bv[0])+
        '을 수식에 대입하면 변경 전 '+formatNumber(before)+', 변경 후 '+formatNumber(after)+'입니다. 프로그램 실행 결과는 별도로 확인해야 합니다.';
    }
  }
  return detail;
}
function explainPair(a:string,b:string,context:string):string|undefined {
  const x=a.match(expression),y=b.match(expression);
  if(x&&y&&x[1]===y[1]&&x[3]===y[3]&&x[2]!==y[2])
    return '같은 두 값에 적용하는 연산이 '+operators[x[2]]+'에서 '+instrumental(operators[y[2]])+' 바뀌었습니다.'+arithmeticDetail(x,y,context);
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
export function changeEvidence(before:string,after:string,line:number,side:'before'|'after'='after',context=''):ChangeEvidence|undefined {
  const diff=lineDiff(before,after);if(diff.limited)return;
  const rows=alignDiff(diff.parts).filter(r=>r.old?.kind==='removed'&&r.next?.kind==='added');
  const row=rows.find(r=>(side==='before'?r.old!.line:r.next!.line)===line)??
    rows.find(r=>Math.abs((side==='before'?r.old!.line:r.next!.line)-line)<=1);
  if(!row?.old||!row.next)return;
  const explanation=explainPair(row.old.text,row.next.text,context);if(!explanation)return;
  return {before:row.old.text.trim().slice(0,300),after:row.next.text.trim().slice(0,300),
    beforeLine:row.old.line,afterLine:row.next.line,explanation};
}
