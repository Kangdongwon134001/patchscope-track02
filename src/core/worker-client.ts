import type { Version } from './contracts.ts';
import type { Analysis } from './compare.ts';
const cache = new Map<string, Analysis>();
export function analyzeAsync(before: Version, after: Version, progress: (n: number) => void,projectName?:string,signal?:AbortSignal): Promise<Analysis> {
  if(signal?.aborted)return Promise.reject(new DOMException('분석을 취소했습니다.','AbortError'));
  const key = JSON.stringify([before.id, after.id,projectName, before.files.map(f => [f.path, f.hash]), after.files.map(f => [f.path, f.hash])]);
  const saved = cache.get(key);
  if (saved) { progress(100); return Promise.resolve(saved); }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), {type: 'module'});
    const stop=()=>{worker.terminate();signal?.removeEventListener('abort',stop);reject(new DOMException('분석을 취소했습니다.','AbortError'));};
    const finish=()=>{worker.terminate();signal?.removeEventListener('abort',stop);};
    signal?.addEventListener('abort',stop,{once:true});
    worker.onmessage = (e: MessageEvent) => {
      if (e.data.type === 'progress') progress(e.data.value);
      else {
        finish();
        if (e.data.type === 'done') {
          if (cache.size >= 8) cache.delete(cache.keys().next().value!);
          cache.set(key, e.data.result); resolve(e.data.result);
        } else reject(Error(e.data.message));
      }
    };
    worker.onerror = e => { finish(); reject(Error(e.message || '분석 작업자를 실행하지 못했습니다.')); };
    worker.postMessage({before, after,projectName});
  });
}
