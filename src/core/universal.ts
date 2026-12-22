import type {SourceFile, Version, FeatureCategory} from './contracts.ts';
import {inspectSyntax, hashText, type SyntaxFile, type SyntaxProvider, type Location, type FunctionFact} from './syntax.ts';

export type FeatureCandidate={
  id:string;name:string;description:string;category:FeatureCategory;before:Location[];after:Location[];
  evidence:string[];present:{before:boolean;after:boolean};confidence:'연결 근거'|'심볼 근거'|'확인 필요';
  codeChanged:boolean;execution:'미검사';
};
export type SymbolDelta={name:string;path:string;oldPath?:string;beforeLine:number;afterLine:number;
  kind:'added'|'removed'|'changed'|'moved';featureIds:string[]};
export type Profile={
  name:string;languages:string[];frameworks:string[];total:number;readable:number;analyzed:number;
  excluded:{path:string;reason:string}[];folders:string[];entries:string[];screens:string[];
  functions:number;classes:number;inputs:number;bindings:number;storage:string[];api:string[];
  methods:{path:string;method:string;reason?:string}[];
};
export type UniversalAnalysis={before:Profile;after:Profile;features:FeatureCandidate[];symbols:SymbolDelta[]};
const languageNames:Record<string,string>={javascript:'JavaScript',typescript:'TypeScript',tsx:'TypeScript / JSX',
  html:'HTML',css:'CSS',vue:'Vue',python:'Python',java:'Java',c:'C',cpp:'C++',c_sharp:'C#'};
const otherLanguages:Record<string,string>={go:'Go',rs:'Rust',rb:'Ruby',php:'PHP',swift:'Swift',kt:'Kotlin',dart:'Dart',lua:'Lua',sql:'SQL',scss:'SCSS'};
const norm=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const words=(s:string)=>s.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2')
  .split(/[\s_.$/-]+/).filter(Boolean).map(x=>x.toLowerCase());
const labels:Record<string,string>={add:'추가',remove:'삭제',delete:'삭제',save:'저장',load:'불러오기',search:'검색',
  find:'검색',calculate:'계산',compute:'계산',total:'전체 금액',payment:'결제',pay:'결제',process:'처리',
  cancel:'취소',order:'주문',cart:'장바구니',product:'상품',item:'항목',items:'항목',login:'로그인',
  logout:'로그아웃',favorite:'즐겨찾기',favorites:'즐겨찾기',bookmark:'즐겨찾기',coupon:'쿠폰',apply:'적용',
  create:'생성',update:'수정',edit:'편집',export:'내보내기',import:'가져오기',note:'메모',notes:'메모',
  file:'파일',report:'보고서',data:'데이터',filter:'필터',sort:'정렬',reset:'초기화',start:'시작',
  stop:'종료',close:'닫기',open:'열기',validate:'검증',parse:'해석',read:'읽기',write:'쓰기',
  expense:'지출',income:'수입',balance:'잔액',transaction:'거래',transactions:'거래',task:'할 일',tasks:'할 일',rows:'행',
  pause:'일시정지',resume:'다시 시작',clock:'시간',select:'선택',mode:'모드',mark:'표시',complete:'완료',
  reserve:'예약',seat:'좌석',available:'남은 수량',fee:'요금',late:'연체',tax:'세금',grade:'성적',rank:'등급',
  stock:'재고',low:'부족',pending:'대기',review:'검토',credit:'학점',credits:'학점',label:'표시 이름',
  delivery:'배송',deliveries:'배송',bottles:'물병',class:'강의',classes:'강의',book:'도서',borrow:'대여',
  refund:'환불',amount:'금액',sales:'매출',score:'점수',passing:'통과',average:'평균',
  remaining:'남은',count:'수량',waiting:'대기',queue:'대기열',priority:'우선',error:'오류',breakdown:'내역',
  bike:'자전거',bicycle:'자전거',rental:'대여',receipt:'영수증',print:'출력',member:'회원',discount:'할인',
  display:'표시',show:'표시',check:'확인',inventory:'재고',refunds:'환불',
  number:'번호',price:'가격',cost:'비용',hour:'시간',hours:'시간',time:'시간',list:'목록',status:'상태',
  user:'사용자',customer:'고객',entry:'항목',entries:'항목',schedule:'일정',calendar:'달력',
  booking:'예약',reservation:'예약',library:'도서관',enter:'입장',waitlist:'대기 명단',
  volume:'부피',reading:'측정값',value:'값',summary:'요약',word:'단어',words:'단어',
  capacity:'수용량',limit:'정원',visitor:'입장 인원',visitors:'입장 인원',admission:'입장'};
const actions=new Set(['add','remove','delete','save','load','search','find','calculate','compute','process','pay',
  'cancel','login','logout','favorite','bookmark','apply','create','update','edit','export','import','filter','sort',
  'reset','start','stop','close','open','validate','parse','read','write','print','display','show','check']);
function friendly(name:string,path:string,source='') {
  const parts=words(name);
  const people=/\b(?:visitors|attendees|guests|persons|people)\b/i.test(source);
  if(parts.length===2&&parts[0]==='remaining'&&parts[1]==='capacity')
    return people?'남은 입장 인원 계산':'남은 수용량 계산';
  if(parts.length>=2&&parts[0]==='can'&&parts.slice(1).every(x=>!!labels[x]))
    return parts.slice(1).map(x=>labels[x]).join(' ')+' 가능 여부 확인';
  if(parts.length>=2&&['need','needs','requires'].includes(parts[0])&&parts.slice(1).every(x=>!!labels[x]))
    return parts.slice(1).map(x=>labels[x]).join(' ')+' 필요 여부 확인';
  const w=words(name);if(!w.length||w.some(x=>!labels[x]))return name;
  const ordered=w.length>1&&actions.has(w[0])?[...w.slice(1),w[0]]:w;
  let label=ordered.map(x=>labels[x]).join(' ');
  // A fee in a rental module has a more specific meaning than a general fee.
  if(words(path).includes('rental')&&w.includes('fee')&&!w.includes('rental'))label=label.replace('요금','대여료');
  return label.replace(/대여 요금/g,'대여료');
}
type FeatureFact={key:string;name:string;locations:Location[];evidence:string[];fingerprint:string;
  ownFingerprint:string;shape:string;symbol:string;confidence:FeatureCandidate['confidence']};
function profile(v:Version,fs:SyntaxFile[],projectName?:string):Profile {
  const languages=[...new Set(fs.flatMap(f=>{const other=otherLanguages[f.path.split('.').at(-1)?.toLowerCase()??''];
    return f.grammar?[languageNames[f.grammar]]:other?[other]:[];}))];
  const all=v.files.map(f=>f.path).join('\n'), contents=v.files.filter(f=>f.text!==undefined);
  let pkg:Record<string,any>={};try{pkg=JSON.parse(v.files.find(f=>/(^|\/)package\.json$/.test(f.path))?.text??'{}');}catch{}
  const deps=Object.keys({...pkg.dependencies,...pkg.devDependencies});
  const frameworks=[...new Set([
    ...(deps.includes('react')?['React']:[]),...(deps.includes('vue')||/\.vue$/m.test(all)?['Vue']:[]),
    ...(deps.includes('@angular/core')?['Angular']:[]),...(deps.includes('next')?['Next.js']:[]),
    ...(deps.includes('express')?['Express']:[]),
    ...(contents.some(f=>/(^|\/)(?:requirements\.txt|pyproject\.toml)$/.test(f.path)&&/\bfastapi\b/i.test(f.text??''))?['FastAPI']:[]),
    ...(contents.some(f=>/(^|\/)(?:requirements\.txt|pyproject\.toml)$/.test(f.path)&&/\bflask\b/i.test(f.text??''))?['Flask']:[]),
    ...(/(^|\n).*\.csproj$/m.test(all)?['.NET']:[]),
    ...(/(^|\n)(?:.*\/)?(?:pom\.xml|build\.gradle(?:\.kts)?)$/m.test(all)?['Java 빌드 프로젝트']:[])
  ])];
  const text=contents.map(f=>f.text).join('\n');
  const metadata=contents.find(f=>/(^|\/)(?:pyproject\.toml|Cargo\.toml|CMakeLists\.txt|pom\.xml)$/.test(f.path))?.text??'';
  const declared=(typeof pkg.name==='string'?pkg.name:undefined)??metadata.match(/(?:^|\n)\s*name\s*=\s*["']([^"']+)["']/)?.[1]??
    metadata.match(/project\s*\(\s*([\w.-]+)/i)?.[1]??metadata.match(/<artifactId>([^<]+)<\/artifactId>/)?.[1];
  return {name:projectName||declared||v.label,languages,frameworks,
    total:v.inventory?.total??v.files.length,readable:contents.length,analyzed:fs.filter(f=>f.method==='구문 분석').length,
    excluded:[...(v.inventory?.excluded??[]),...fs.filter(f=>f.method!=='구문 분석').map(f=>({path:f.path,reason:f.reason??'분석 제외'}))],
    folders:[...new Set(v.files.map(f=>f.path.includes('/')?f.path.split('/')[0]:'/'))].slice(0,50),
    entries:v.files.filter(f=>/(^|\/)(?:index\.html|main\.[\w]+|app\.[\w]+|server\.[\w]+|Main\.java|Program\.cs|main\.c|main\.cpp|package\.json)$/.test(f.path)).map(f=>f.path).slice(0,50),
    screens:fs.filter(f=>f.controls.length||['html','vue','tsx'].includes(f.grammar??'')).map(f=>f.path),
    functions:fs.reduce((n,f)=>n+f.functions.length,0),classes:fs.reduce((n,f)=>n+f.classes.length,0),
    inputs:fs.reduce((n,f)=>n+f.controls.length,0),bindings:fs.reduce((n,f)=>n+f.listeners.length+f.controls.filter(c=>c.bindings.length).length,0),
    storage:[...new Set(text.match(/\b(?:localStorage|sessionStorage|indexedDB|writeFile|readFile|sqlite3|open|save|load)\b/g)??[])].slice(0,20),
    api:[...new Set(text.match(/\b(?:fetch|axios|XMLHttpRequest|requests|HttpClient|HttpURLConnection)\b/g)??[])],
    methods:fs.map(({path,method,reason})=>({path,method,reason}))};
}
function collect(fs:SyntaxFile[],source:SourceFile[],projectName=''):FeatureFact[] {
  const all=fs.flatMap(f=>f.functions).slice(0,5000), used=new Set<FunctionFact>(), facts:FeatureFact[]=[];
  const byName=new Map<string,FunctionFact[]>();
  for(const f of all)byName.set(f.name,[...(byName.get(f.name)??[]),f]);
  const lookup=(name:string,path:string)=>(byName.get(name)??[]).slice().sort((a,b)=>Number(b.location.path===path)-Number(a.location.path===path));
  const graph=(roots:FunctionFact[])=>{
    const result:FunctionFact[]=[];const queue=roots.map(f=>({f,depth:0})),seen=new Set<FunctionFact>();
    while(queue.length&&result.length<16){const {f,depth}=queue.shift()!;if(seen.has(f))continue;
      seen.add(f);used.add(f);result.push(f);
      if(depth<2)for(const call of f.calls){const matches=lookup(call,f.location.path);if(matches.length&&
        (matches.length===1||matches[0].location.path===f.location.path))queue.push({f:matches[0],depth:depth+1});}
    }return result;
  };
  const listeners=fs.flatMap(f=>f.listeners.map(l=>({...l,path:f.path})));
  const testPath=(p:string)=>/(^|\/)(?:tests?|__tests__|specs?)(\/|$)|(?:\.test\.|\.spec\.|(^|\/)test_)/i.test(p);
  const tests=source.filter(f=>testPath(f.path)&&f.text),docs=source.filter(f=>/(^|\/)readme(?:\.[^/]+)?$/i.test(f.path)&&f.text);
  const refs=new Map<string,string[]>();
  for(const f of [...tests,...docs])for(const token of new Set((f.text??'').match(/[A-Za-z_$][A-Za-z0-9_$]*/g)??[])) {
    if(!byName.has(token))continue;refs.set(token,[...(refs.get(token)??[]),f.path]);
  }
  const supporting=(funcs:FunctionFact[])=>[...new Set(funcs.flatMap(f=>[
    ...(f.comment?[f.name+' 주변 주석']:[]),
    ...f.calls.filter(n=>/^(?:fetch|save|load|read|write|remove|delete|request|post|get|set)/i.test(n)).slice(0,3).map(n=>n+' 호출'),
    ...(refs.get(f.name)??[]).slice(0,2).map(p=>p+' 참조')]))].slice(0,5);
  const controls=fs.filter(f=>!testPath(f.path)).flatMap(f=>f.controls);
  for(const c of controls) {
    const linked=[...c.bindings,...listeners.filter(l=>c.selector&&l.selector===c.selector).map(l=>l.handler)];
    const roots=linked.flatMap(n=>lookup(n,c.location.path).slice(0,1));
    const funcs=graph(roots), evidence=[c.location.path+':'+c.location.line+' 화면 문구',...funcs.map(f=>f.name+' 함수'),...supporting(funcs)];
    const locations=[c.location,...funcs.map(f=>f.location)];
    facts.push({key:'label:'+norm(c.label),name:c.label,locations,evidence,
      fingerprint:hashText(funcs.map(f=>f.fingerprint).join('|')),ownFingerprint:hashText(roots.map(f=>f.fingerprint).join('|')),shape:funcs.map(f=>f.shape).join('|'),
      symbol:funcs[0]?.name??'',confidence:funcs.length?'연결 근거':'확인 필요'});
  }
  for(const f of all) {
    if(used.has(f)||testPath(f.location.path))continue;
    const w=words(f.name);
    // Formatting and conversion helpers are not user-facing features unless
    // another source explicitly connects them to a feature.
    if(!f.route&&!refs.has(f.name)&&['format','convert','normalize','serialize','deserialize','stringify','transform'].includes(w[0]))continue;
    // Descriptive domain names can begin with a noun or state rather than a verb.
    const descriptive=w.length>=2&&w.join('').length>=6&&!w.some(x=>['helper','util','utils','internal','debug','test','spec','constructor'].includes(x));
    if((!f.route&&(!w.length||(!actions.has(w[0])&&!descriptive)))||/^(_|test)/i.test(f.name))continue;
    const funcs=graph([f]);
    facts.push({key:f.route?'route:'+f.route:'symbol:'+norm(f.name),name:f.route?'경로 '+f.route:friendly(f.name,f.location.path+' '+(projectName??''),source.find(s=>s.path===f.location.path)?.text??''),
      locations:funcs.map(x=>x.location),evidence:[...(f.route?['요청 경로 '+f.route]:[]),...funcs.map(x=>x.name+' 함수'),...supporting(funcs)],
      fingerprint:hashText(funcs.map(x=>x.fingerprint).join('|')),ownFingerprint:f.fingerprint,shape:funcs.map(x=>x.shape).join('|'),
      symbol:f.name,confidence:f.limited||(!f.route&&!actions.has(w[0]))?'확인 필요':'심볼 근거'});
  }
  const unique=new Map<string,FeatureFact>();
  for(const f of facts){const key=f.key+'|'+(f.locations[0]?.path??'');const old=unique.get(key);
    if(old){old.locations.push(...f.locations);old.evidence.push(...f.evidence);}
    else unique.set(key,f);}
  return [...unique.values()].slice(0,450);
}
function similarity(a:FeatureFact,b:FeatureFact) {
  if(a.key===b.key)return 100+(a.locations[0]?.path===b.locations[0]?.path?5:0);
  if(a.symbol&&a.symbol===b.symbol)return 90+(a.locations[0]?.path===b.locations[0]?.path?5:0);
  if(a.shape&&a.shape===b.shape&&a.fingerprint===b.fingerprint&&a.locations[0]?.path===b.locations[0]?.path)return 75;
  const x=norm(a.symbol),y=norm(b.symbol);
  if(x.length>=4&&y.length>=4&&a.shape&&a.shape===b.shape&&(x.startsWith(y)||y.startsWith(x)))return 65;
  return 0;
}
export async function analyzeUniversal(a:Version,b:Version,provider:SyntaxProvider,projectName?:string):Promise<UniversalAnalysis> {
  const cache=new Map<string,Promise<SyntaxFile>>();
  const inspect=(v:Version)=>Promise.all(v.files.map(f=>{
    const key=f.path+'|'+f.hash;let p=cache.get(key);if(!p){p=inspectSyntax(f,provider);cache.set(key,p);}return p;
  }));
  const af=await inspect(a),bf=await inspect(b),old=collect(af,a.files,projectName),next=collect(bf,b.files,projectName);
  const pairs:{a:number;b:number;score:number}[]=[];
  for(let i=0;i<old.length;i++)for(let j=0;j<next.length;j++){const score=similarity(old[i],next[j]);if(score)pairs.push({a:i,b:j,score});}
  pairs.sort((x,y)=>y.score-x.score);
  const matched=new Map<number,number>(),scores=new Map<number,number>(),used=new Set<number>();
  for(const p of pairs)if(!matched.has(p.a)&&!used.has(p.b)){matched.set(p.a,p.b);scores.set(p.a,p.score);used.add(p.b);}
  const features:FeatureCandidate[]=[];
  const add=(x:FeatureFact|undefined,y:FeatureFact|undefined,category:FeatureCategory)=>{
    const f=y??x!;const id='f:'+hashText((x?.key??'')+'|'+(x?.locations[0]?.path??'')+'|'+(y?.key??'')+'|'+(y?.locations[0]?.path??''));
    const explanation=category==='affected'?'함수 자체는 그대로지만 연결된 함수의 코드가 변경되었습니다. 실제 동작에 미치는 영향은 별도 확인이 필요합니다. ':
      category==='changed'?'이 기능에 직접 연결된 코드가 변경되었습니다. ':'';
    features.push({id,name:f.name.slice(0,120),description:(explanation+f.evidence.slice(0,5).join(' · ')).slice(0,500),
      category,before:x?.locations??[],after:y?.locations??[],evidence:[...new Set([...(x?.evidence??[]),...(y?.evidence??[])])].slice(0,12),
      present:{before:!!x,after:!!y},confidence:f.confidence,codeChanged:!x||!y||x.fingerprint!==y.fingerprint,execution:'미검사'});
  };
  const incomplete=(files:SyntaxFile[],path:string)=>files.some(f=>f.path===path&&(f.method!=='구문 분석'||!!f.reason));
  old.forEach((x,i)=>{const j=matched.get(i),y=j===undefined?undefined:next[j];
    if(!y){add(x,undefined,x.locations.some(l=>incomplete(bf,l.path))?'review':'removed');return;}
    const moved=x.key!==y.key||x.locations[0]?.path!==y.locations[0]?.path||
      (!!x.symbol&&!!y.symbol&&x.symbol!==y.symbol);
    add(x,y,(scores.get(i)??0)<80?'review':moved?'moved':x.ownFingerprint!==y.ownFingerprint?'changed':x.fingerprint!==y.fingerprint?'affected':x.confidence==='확인 필요'&&y.confidence==='확인 필요'?'review':'existing');
  });
  next.forEach((y,j)=>{if(!used.has(j))add(undefined,y,y.locations.some(l=>incomplete(af,l.path))?'review':'added');});
  const prior=af.flatMap(f=>f.functions).slice(0,5000),current=bf.flatMap(f=>f.functions).slice(0,5000),taken=new Set<FunctionFact>(),symbols:SymbolDelta[]=[];
  const emit=(x:FunctionFact|undefined,y:FunctionFact|undefined,kind:SymbolDelta['kind'])=>{
    const f=y??x!, refs=features.filter(z=>[...z.before,...z.after].some(l=>l.symbol&&
      ((x&&l.path===x.location.path&&l.symbol===x.name)||(y&&l.path===y.location.path&&l.symbol===y.name))));
    symbols.push({name:f.name,path:f.location.path,...(x&&x.location.path!==f.location.path?{oldPath:x.location.path}:{}),
      beforeLine:x?.location.line??0,afterLine:y?.location.line??0,kind,featureIds:refs.map(z=>z.id)});
  };
  for(const x of prior) {
    let y=current.find(y=>!taken.has(y)&&y.name===x.name&&y.location.path===x.location.path);
    if(!y){const same=current.filter(y=>!taken.has(y)&&y.name===x.name);if(same.length===1)y=same[0];}
    if(!y){const same=current.filter(y=>!taken.has(y)&&y.fingerprint===x.fingerprint&&y.shape===x.shape);if(same.length===1)y=same[0];}
    if(!y){emit(x,undefined,'removed');continue;}
    taken.add(y);
    if(x.name!==y.name||x.location.path!==y.location.path)emit(x,y,'moved');
    else if(x.fingerprint!==y.fingerprint)emit(x,y,'changed');
  }
  for(const y of current)if(!taken.has(y))emit(undefined,y,'added');
  return {before:profile(a,af,projectName),after:profile(b,bf,projectName),features:features.slice(0,500),symbols:symbols.slice(0,2000)};
}
