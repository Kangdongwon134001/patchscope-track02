import fs from 'node:fs/promises';
import path from 'node:path';
import {unzipSync,zipSync,strToU8,strFromU8} from 'fflate';

// The original A archive is never changed. B is a test copy with one new feature
// and one deliberately injected defect. C is produced by repairing B.
const dir=path.resolve('public/experience/onbit');
const original=unzipSync(new Uint8Array(await fs.readFile(path.join(dir,'before.zip'))));
const files={...original};
function replaceOnce(s,from,to) {
  if(s.split(from).length!==2)throw Error('Expected one source anchor: '+from);
  return s.replace(from,to);
}
let app=strFromU8(files['app.js']);
app=replaceOnce(app,'hints:0,moves:0,undos:0,history:[]','hints:0,moves:0,waterMoves:0,undos:0,history:[]');
app=replaceOnce(app,'game.board.bottles=game.history.pop();game.undos++;',
  'game.board.bottles=game.history.pop();game.waterMoves=Math.max(0,game.waterMoves-1);game.undos++;');
app=replaceOnce(app,'if(next){game.history.push(b.bottles.map(x=>x.slice()));',
  'if(next){game.waterMoves++;game.history.push(b.bottles.map(x=>x.slice()));');
app=replaceOnce(app,'content=`<p class="stage-guide">옮길 병을 누르고',
  'content=`<p class="move-count" data-action="move-count" role="status">옮긴 횟수 ${game.waterMoves}회</p><p class="stage-guide">옮길 병을 누르고');
files['app.js']=strToU8(app);
files['index.html']=strToU8(replaceOnce(strFromU8(files['index.html']),'</body>','<script src="test-fault.js"></script>\n</body>'));
files['test-fault.js']=strToU8('document.addEventListener(\'click\', function (event) {\n  const button = event.target.closest(\'[data-action="stop"]\');\n  if (button) event.stopImmediatePropagation();\n}, true);\n');
files['styles.css']=strToU8(strFromU8(files['styles.css'])+'\n.move-count{font-weight:700;margin:0 0 .5rem;color:inherit}\n');
const pack=f=>zipSync(f,{level:9});
await fs.writeFile(path.join(dir,'fault.zip'),pack(files));
if(process.argv.includes('--initial-fixed')) {
  const fixed={...files};
  fixed['index.html']=strToU8(strFromU8(fixed['index.html']).replace('<script src="test-fault.js"></script>\n',''));
  // A human follow-up check found that the cache-first service worker otherwise
  // keeps serving B's index.html to existing installations.
  fixed['sw.js']=strToU8(replaceOnce(strFromU8(fixed['sw.js']),"const CACHE=PREFIX+'v6';","const CACHE=PREFIX+'v7';"));
  delete fixed['test-fault.js'];
  await fs.writeFile(path.join(dir,'fixed.zip'),pack(fixed));
}
const scenarios=JSON.parse(await fs.readFile(path.join(dir,'scenarios.json'),'utf8'));
scenarios.scenarios=scenarios.scenarios.filter(s=>s.id!=='q-move-count');
const step=(id,action,target,value='',label='')=>({id:'q-move-'+id,action,target,value,timeoutMs:2500,...(label?{label}:{})});
scenarios.scenarios.push({id:'q-move-count',name:'옮긴 횟수 표시와 되돌리기',introducedIn:'fault',
  viewport:{width:1366,height:768},expectation:'병을 옮기면 횟수가 늘고 한 수 되돌리기를 누르면 줄어듭니다.',
  steps:[step('1','goto','/'),step('2','click','[data-action="mode"][data-mode="water"]','','물병 정렬'),
    step('3','click','[data-action="start"]','','시작하기 버튼'),
    step('4','text','[data-action="move-count"]','옮긴 횟수 0회','처음 옮긴 횟수'),
    step('5','click','[data-action="bottle"][data-index="0"]','','1번 병'),
    step('6','click','[data-action="bottle"][data-index="2"]','','3번 병'),
    step('7','text','[data-action="move-count"]','옮긴 횟수 1회','병을 옮긴 횟수'),
    step('8','click','[data-action="undo"]','','한 수 되돌리기'),
    step('9','text','[data-action="move-count"]','옮긴 횟수 0회','되돌린 뒤 횟수')]});
await fs.writeFile(path.join(dir,'scenarios.json'),JSON.stringify(scenarios,null,2)+'\n');
const expected=JSON.parse(await fs.readFile(path.join(dir,'expected.json'),'utf8'));
expected.versions.before['q-move-count']='not-applicable';
expected.versions.fault['q-move-count']='pass';expected.versions.fixed['q-move-count']='pass';
await fs.writeFile(path.join(dir,'expected.json'),JSON.stringify(expected,null,2)+'\n');
console.log('Memora B와 새 기능 검사 동작을 만들었습니다.');
