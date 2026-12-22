import {Language} from 'web-tree-sitter';
import runtime from 'web-tree-sitter/tree-sitter.wasm?url';
import javascript from 'tree-sitter-wasms/out/tree-sitter-javascript.wasm?url';
import typescript from 'tree-sitter-wasms/out/tree-sitter-typescript.wasm?url';
import tsx from 'tree-sitter-wasms/out/tree-sitter-tsx.wasm?url';
import html from 'tree-sitter-wasms/out/tree-sitter-html.wasm?url';
import css from 'tree-sitter-wasms/out/tree-sitter-css.wasm?url';
import vue from 'tree-sitter-wasms/out/tree-sitter-vue.wasm?url';
import python from 'tree-sitter-wasms/out/tree-sitter-python.wasm?url';
import java from 'tree-sitter-wasms/out/tree-sitter-java.wasm?url';
import c from 'tree-sitter-wasms/out/tree-sitter-c.wasm?url';
import cpp from 'tree-sitter-wasms/out/tree-sitter-cpp.wasm?url';
import c_sharp from 'tree-sitter-wasms/out/tree-sitter-c_sharp.wasm?url';
import {initSyntax, type Grammar, type SyntaxProvider} from './syntax.ts';
const urls:Record<Grammar,string>={javascript,typescript,tsx,html,css,vue,python,java,c,cpp,c_sharp};
const cache=new Map<Grammar,Promise<Language>>();
export const browserGrammar:SyntaxProvider=async grammar=>{
  await initSyntax(()=>runtime);
  let lang=cache.get(grammar);
  if(!lang){lang=Language.load(urls[grammar]);cache.set(grammar,lang);}
  return lang;
};
