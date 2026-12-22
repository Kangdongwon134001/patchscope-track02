export type Fixture={id:string;language:'JavaScript'|'Python'|'Java'|'C++';path:string;
  names:[string,string,string];labels:[string,string,string];screen?:string};
export const fixtures:Fixture[]=[
  {id:'shop',language:'JavaScript',path:'shop.js',names:['calculateTotal','saveOrder','applyCoupon'],labels:['결제 금액 계산','주문 저장','쿠폰 적용'],screen:'shop.html'},
  {id:'ledger',language:'JavaScript',path:'ledger.js',names:['calculateBalance','saveEntry','exportReport'],labels:['잔액 계산','거래 저장','장부 내보내기'],screen:'ledger.html'},
  {id:'notes',language:'JavaScript',path:'notes.js',names:['saveNote','loadNote','countWords'],labels:['메모 저장','메모 불러오기','단어 세기'],screen:'notes.html'},
  {id:'data',language:'Python',path:'processing.py',names:['calculate_total','load_rows','export_rows'],labels:['','','']},
  {id:'java',language:'Java',path:'Engine.java',names:['calculatePrice','saveRecord','exportSummary'],labels:['','','']},
  {id:'cpp',language:'C++',path:'engine.cpp',names:['calculateVolume','saveReading','exportReport'],labels:['','','']},
];
export type Variant='A'|'B'|'C'|'lost'|'unfixed'|'unrelated';
export function fixtureFiles(f:Fixture,v:Variant,rename=false):Record<string,string> {
  const [a,b,c]=f.names, hasNew=v!=='A'&&v!=='lost', broken=v==='B'||v==='unfixed', extra=v==='unrelated'?99:7;
  const primary=rename?a+'Renamed':a;
  const values=[broken?'x - 1':'x + 1','x * 2','x - 1'];
  let source='';
  if(f.language==='Python')source=[
    'def '+primary+'(x):\n    return '+values[0]+'\n',
    'def '+b+'(x):\n    return '+values[1]+'\n',
    ...(hasNew?['def '+c+'(x):\n    return '+values[2]+'\n']:[]),
    'def format_label():\n    return '+extra+'\n'].join('\n');
  else if(f.language==='Java')source='public class Engine {\n'+
    ['public static int '+primary+'(int x) { return '+values[0]+'; }',
     'public static int '+b+'(int x) { return '+values[1]+'; }',
     ...(hasNew?['public static int '+c+'(int x) { return '+values[2]+'; }']:[]),
     'public static int formatLabel() { return '+extra+'; }'].map(x=>'  '+x).join('\n')+'\n}\n';
  else if(f.language==='C++')source=[
    'int '+primary+'(int x) { return '+values[0]+'; }',
    'int '+b+'(int x) { return '+values[1]+'; }',
    ...(hasNew?['int '+c+'(int x) { return '+values[2]+'; }']:[]),
    'int formatLabel() { return '+extra+'; }'].join('\n')+'\n';
  else source=[
    'function '+primary+'(x) { return '+values[0]+'; }',
    'function '+b+'(x) { return '+values[1]+'; }',
    ...(hasNew?['function '+c+'(x) { return '+values[2]+'; }']:[]),
    'function formatLabel() { return '+extra+'; }'].join('\n')+'\n';
  const path=rename?'src/renamed.'+f.path.split('.').at(-1):'src/'+f.path;
  const files:Record<string,string>={[path]:source,'README.md':'# '+f.id+'\nIndependent validation fixture.\n'};
  if(f.screen)files['web/'+f.screen]='<!doctype html>\n<html><body>\n'+
    [primary,b,...(hasNew?[c]:[])].map((n,i)=>'<button onclick="'+n+'(4)">'+f.labels[i]+'</button>').join('\n')+
    '\n</body></html>\n';
  return files;
}
