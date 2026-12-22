import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'dist');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.json':'application/json; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.zip':'application/zip',
  '.md':'text/plain; charset=utf-8','.woff2':'font/woff2','.map':'application/json','.wasm':'application/wasm'};
const server=http.createServer(async(req,res)=>{
  try {
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
    const p=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    const file=path.resolve(root,'.'+(p==='/'?'/index.html':p));
    if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
    const data=await fs.readFile(file);
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff'});
    res.end(req.method==='HEAD'?undefined:data);
  } catch {res.writeHead(404).end('Not found');}
});
const preferred=Number(process.env.PATCHSCOPE_PORT??4173);
if(!Number.isInteger(preferred)||preferred<0||preferred>65535){
  console.error('포트 번호는 0~65535 사이의 정수여야 합니다.');process.exitCode=1;
} else {
  const listen=(port,remaining)=>{
    const onError=e=>{
      if(e.code==='EADDRINUSE'&&port>0&&port<65535&&remaining>0){listen(port+1,remaining-1);return;}
      console.error('실행 실패:',e.message);process.exitCode=1;
    };
    server.once('error',onError);
    server.listen(port,'127.0.0.1',()=>{
      server.removeListener('error',onError);
      const url='http://127.0.0.1:'+server.address().port+'/';
      console.log('PatchScope · '+url+'\n종료하려면 Ctrl+C를 누르세요.');
      if(process.argv.includes('--open')&&process.platform==='win32'){
        execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true},err=>{
          if(err)console.warn('브라우저 주소창에 위 주소를 입력하세요.');
        });
      }
    });
  };
  listen(preferred,10);
}
