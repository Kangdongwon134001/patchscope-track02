import { analyze } from './compare.ts';
import type { Version } from './contracts.ts';
self.onmessage = (e: MessageEvent<{before: Version; after: Version}>) => {
  try {
    const result = analyze(e.data.before, e.data.after, value => self.postMessage({type: 'progress', value}));
    self.postMessage({type: 'done', result});
  } catch (err) { self.postMessage({type: 'error', message: err instanceof Error ? err.message : String(err)}); }
};
