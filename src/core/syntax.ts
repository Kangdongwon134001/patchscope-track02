import {Parser, Language, type Node as SyntaxNode} from 'web-tree-sitter';
import type {SourceFile} from './contracts.ts';

export type Grammar='javascript'|'typescript'|'tsx'|'html'|'css'|'vue'|'python'|'java'|'c'|'cpp'|'c_sharp';
export type Location={path:string;line:number;endLine:number;symbol?:string;kind:'화면'|'함수'|'경로'|'텍스트'};
export type FunctionFact={name:string;location:Location;calls:string[];fingerprint:string;shape:string;route?:string;comment?:boolean;limited:boolean};
export type ControlFact={label:string;location:Location;bindings:string[];selector?:string};
export type SyntaxFile={path:string;grammar?:Grammar;method:'구문 분석'|'텍스트 확인'|'제외';reason?:string;
  functions:FunctionFact[];controls:ControlFact[];listeners:{selector:string;handler:string}[];classes:string[]};
export type SyntaxProvider=(grammar:Grammar)=>Promise<Language>;
export const grammarFor=(path:string):Grammar|undefined=>{
  const ext=path.toLowerCase().split('.').pop();
  if(['js','mjs','cjs','jsx'].includes(ext??''))return 'javascript';
  if(['ts','mts','cts'].includes(ext??''))return 'typescript';
  if(ext==='tsx')return 'tsx';
  if(['html','htm'].includes(ext??''))return 'html';
  if(ext==='css')return 'css';
  if(ext==='vue')return 'vue';
  if(ext==='py')return 'python';
  if(ext==='java')return 'java';
  if(ext==='c')return 'c';
  if(['cpp','cc','cxx','hpp','hxx'].includes(ext??''))return 'cpp';
  if(ext==='h')return 'c';
  if(ext==='cs')return 'c_sharp';
  return undefined;
};
let initialized:Promise<void>|undefined;
export function initSyntax(locateFile?:()=>string) {
  return initialized??=Parser.init(locateFile?{locateFile}:undefined);
}
export function hashText(s:string) {
  let h=2166136261;
  for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);
  return (h>>>0).toString(36);
}
const functionTypes=new Set(['function_declaration','function_definition','method_definition','method_declaration',
  'local_function_statement','arrow_function','function_expression','generator_function_declaration','constructor_declaration']);
const classTypes=new Set(['class_declaration','class_definition','class_specifier','struct_specifier','interface_declaration']);
const callTypes=new Set(['call_expression','call','method_invocation','invocation_expression']);
const uiTags=new Set(['button','a','input','select','textarea','summary','option']);
const identifier=(s:string)=>/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(s);
const childrenOf=(n:SyntaxNode)=>n.namedChildren.filter((c):c is SyntaxNode=>c!==null);
function named(node:SyntaxNode|null):string {
  if(!node)return '';
  if(['identifier','property_identifier','field_identifier','type_identifier'].includes(node.type))return node.text;
  const n=node.childForFieldName('name')??node.childForFieldName('declarator')??node.childForFieldName('pattern');
  return n&&n.id!==node.id?named(n):'';
}
function functionName(n:SyntaxNode) {
  const direct=named(n.childForFieldName('name')??n.childForFieldName('declarator'));
  if(direct)return direct;
  if(['arrow_function','function_expression'].includes(n.type)) {
    const p=n.parent;
    return p?named(p.childForFieldName('name')??p.childForFieldName('key')):'';
  }
  return '';
}
function callName(n:SyntaxNode) {
  const f=n.childForFieldName('function')??n.childForFieldName('name');
  if(!f)return '';
  if(identifier(f.text))return f.text;
  const tail=f.childForFieldName('property')??f.childForFieldName('name')??f.childForFieldName('attribute');
  return tail?.text??'';
}
function loc(path:string,n:SyntaxNode,kind:Location['kind'],offset=0,symbol?:string):Location {
  return {path,line:n.startPosition.row+1+offset,endLine:n.endPosition.row+1+offset,kind,...(symbol?{symbol}:{})};
}
function attrParts(n:SyntaxNode) {
  const out:Record<string,string>={};
  for(const a of childrenOf(n)) {
    if(!['attribute','directive_attribute','jsx_attribute'].includes(a.type))continue;
    const m=a.text.match(/^([^\s=]+)(?:\s*=\s*([\s\S]+))?$/);
    if(m)out[m[1]]=String(m[2]??'').replace(/^["']|["']$/g,'').replace(/^\{|\}$/g,'').trim();
  }
  return out;
}
function controlsIn(n:SyntaxNode,path:string,offset:number,out:SyntaxFile) {
  const start=n.type==='jsx_self_closing_element'||n.type==='self_closing_tag'?n:childrenOf(n).find(c=>['start_tag','jsx_opening_element','self_closing_tag','jsx_self_closing_element'].includes(c.type));
  if(!start)return;
  const tag=(childrenOf(start).find(c=>['tag_name','identifier'].includes(c.type))?.text??'').toLowerCase();
  const attrs=attrParts(start);
  const bindings=Object.entries(attrs).filter(([k])=>/^(?:on(?:click|submit|change|input|key(?:down|up))|@(?:click|submit|change|input|key(?:down|up))(?:\..*)?|v-on:(?:click|submit|change|input|key(?:down|up))(?:\..*)?)$/i.test(k))
    .flatMap(([,v])=>[...v.matchAll(/[\p{L}_$][\p{L}\p{N}_$]*/gu)].map(x=>x[0]));
  if(!uiTags.has(tag)&&!bindings.length)return;
  const textParts=(node:SyntaxNode,depth:number):string[]=>depth>3?[]:
    childrenOf(node).flatMap(c=>['text','jsx_text'].includes(c.type)?[c.text.trim()]:['element','jsx_element'].includes(c.type)?textParts(c,depth+1):[]);
  const inner=textParts(n,0).filter(Boolean).join(' ');
  const label=(attrs['aria-label']||attrs.title||inner||attrs.placeholder||attrs.value||'').replace(/\s+/g,' ').trim().slice(0,120);
  if(!label)return;
  const selector=attrs.id?'#'+attrs.id:undefined;
  out.controls.push({label,location:loc(path,n,'화면',offset),bindings:[...new Set(bindings)],...(selector?{selector}:{})});
}
function textFallback(out:SyntaxFile,text:string) {
  const lines=text.split('\n');
  for(let i=0;i<Math.min(lines.length,10000)&&out.functions.length<100;i++) {
    const m=lines[i].match(/^\s*(?:export\s+|async\s+|pub(?:lic)?\s+|private\s+|static\s+)*(?:def|function|fn|func)\s+([\w$]+)\s*\(/);
    if(m)out.functions.push({name:m[1],location:{path:out.path,line:i+1,endLine:i+1,kind:'텍스트',symbol:m[1]},
      calls:[],fingerprint:hashText(lines.slice(i,Math.min(i+4,lines.length)).join('\n')),shape:'',limited:true});
  }
}
export async function inspectSyntax(file:SourceFile,provider:SyntaxProvider):Promise<SyntaxFile> {
  const grammar=grammarFor(file.path);
  const out:SyntaxFile={path:file.path,grammar,method:'제외',functions:[],controls:[],listeners:[],classes:[]};
  if(file.text===undefined){out.reason='바이너리 또는 읽을 수 없는 텍스트';return out;}
  if(!grammar){out.method='텍스트 확인';out.reason='전용 구문 분석기 없음';
    if(/\.(?:go|rs|rb|php|swift|dart|lua|kt)$/i.test(file.path))textFallback(out,file.text);
    return out;}
  const text=file.text;
  if(text.length>256000){out.method='텍스트 확인';out.reason='구문 분석 크기 제한';textFallback(out,text);return out;}
  const parse=async (g:Grammar,source:string,offset:number):Promise<void>=>{
    const language=await provider(g), parser=new Parser();let tree:ReturnType<Parser['parse']>|undefined;
    try {
      parser.setLanguage(language);tree=parser.parse(source);
      if(!tree)throw Error('구문 트리를 만들지 못했습니다.');
      let count=0;
      const stack:{node:SyntaxNode;owner?:FunctionFact}[]=[{node:tree.rootNode}];
      while(stack.length&&count++<60000&&out.functions.length+out.controls.length<500) {
        const {node:n,owner}=stack.pop()!;
        let current=owner;
        if(functionTypes.has(n.type)) {
          const name=functionName(n);
          if(name) {
            const body=n.childForFieldName('body')?.text??n.text;
            const prefix=n.parent?.type==='decorated_definition'?childrenOf(n.parent).filter(c=>c.type==='decorator').map(c=>c.text).join(' '):'';
            const route=prefix.match(/(?:route|get|post|put|delete|patch)\s*\(\s*['"]([^'"]+)['"]/i)?.[1];
            current={name,location:loc(file.path,n,'함수',offset,name),calls:[],
              fingerprint:hashText(body.replace(/\s+/g,'')),shape:hashText(n.childForFieldName('body')?.toString()??n.toString()),
              ...(route?{route}:{}),comment:n.previousNamedSibling?.type==='comment',limited:false};
            out.functions.push(current);
          }
        }
        if(classTypes.has(n.type)) {const name=named(n.childForFieldName('name'));if(name)out.classes.push(name);}
        if(callTypes.has(n.type)) {
          const name=callName(n);if(current&&name&&!current.calls.includes(name))current.calls.push(name);
          if(name==='addEventListener') {
            const selector=n.text.match(/(?:querySelector|(?:getElementById))\s*\(\s*['"]([^'"]+)['"]\s*\)/)?.[1];
            const args=n.childForFieldName('arguments')?childrenOf(n.childForFieldName('arguments')!):[];
            const handler=args[1]?.text;
            if(selector&&handler&&identifier(handler))out.listeners.push({selector:selector.startsWith('#')?selector:'#'+selector,handler});
          }
        }
        if(['element','jsx_element','jsx_self_closing_element'].includes(n.type))controlsIn(n,file.path,offset,out);
        if(g==='vue'&&n.type==='script_element') {
          const raw=childrenOf(n).find(c=>c.type==='raw_text');
          if(raw)await parse(/lang\s*=\s*["']ts/i.test(n.text)?'typescript':'javascript',raw.text,offset+raw.startPosition.row);
          continue;
        }
        const children=childrenOf(n);
        for(let i=children.length-1;i>=0;i--)stack.push({node:children[i],owner:current});
      }
      if(count>=60000||out.functions.length+out.controls.length>=500)out.reason='일부 구문만 분석했습니다.';
      else if(tree.rootNode.hasError)out.reason='구문 오류가 있어 확인이 필요합니다.';
    } finally {tree?.delete();parser.delete();}
  };
  try {await parse(grammar,text,0);out.method='구문 분석';}
  catch {out.method='텍스트 확인';out.reason='구문 분석기를 사용할 수 없습니다.';out.functions=[];out.controls=[];out.listeners=[];out.classes=[];}
  if(out.method==='텍스트 확인')textFallback(out,text);
  return out;
}
