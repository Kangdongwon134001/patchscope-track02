import { analyze } from './compare.ts';
import type { Version } from './contracts.ts';
import {analyzeUniversal} from './universal.ts';
import {browserGrammar} from './browser-grammars.ts';
self.onmessage = async (e: MessageEvent<{before: Version; after: Version;projectName?:string}>) => {
  try {
    const result = analyze(e.data.before, e.data.after, value => self.postMessage({type: 'progress', value}));
    self.postMessage({type:'progress',value:-1});
    result.universal=await analyzeUniversal(e.data.before,e.data.after,browserGrammar,e.data.projectName);
    self.postMessage({type:'progress',value:100});
    self.postMessage({type: 'done', result});
  } catch (err) { self.postMessage({type: 'error', message: err instanceof Error ? err.message : String(err)}); }
};
