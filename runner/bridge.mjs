import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { scenarioSchema } from '../src/core/contracts.ts';
import { runProject } from './cli.mjs';
const payloadSchema=z.object({versionId:z.string(),scenarios:z.array(scenarioSchema).min(1).max(100),repetitions:z.number().int().min(1).max(3).default(1)});
export async function createBridge({beforeRoot,afterRoot,beforeId,afterId,origin,port=4178,browserPath,token=crypto.randomBytes(32).toString('hex')}) {
  if(!beforeRoot||!afterRoot||!beforeId||!afterId||beforeId===afterId)throw Error('서로 다른 두 버전 ID와 폴더가 필요합니다.');
  const u=new URL(origin);
  if(u.origin!==origin || !['https:','http:'].includes(u.protocol) || (u.protocol==='http:'&&!['localhost','127.0.0.1'].includes(u.hostname)))throw Error('HTTPS 또는 로컬 HTTP origin을 지정하세요.');
  const roots=new Map([[beforeId,await fs.realpath(beforeRoot)],[afterId,await fs.realpath(afterRoot)]]);
  for(const root of roots.values()) if(!(await fs.stat(root)).isDirectory())throw Error('정적 프로젝트 폴더가 필요합니다.');
  let active=false, actualPort=port;
  const server=http.createServer(async(req,res)=>{
    const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
    if(req.headers.host!=='127.0.0.1:'+actualPort || req.headers.origin!==origin){send(403,{error:'허용되지 않은 출처입니다.'});return;}
    res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');
    if(req.method==='OPTIONS'){
      res.writeHead(204,{'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type,X-PatchScope-Token',
        'Access-Control-Allow-Private-Network':'true'});res.end();return;
    }
    const supplied=Buffer.from(String(req.headers['x-patchscope-token']||'')), expected=Buffer.from(token);
    if(supplied.length!==expected.length || !crypto.timingSafeEqual(supplied,expected)){send(401,{error:'연결 코드가 올바르지 않습니다.'});return;}
    if(req.method==='GET'&&req.url==='/health'){send(200,{kind:'patchscope-bridge',versions:[beforeId,afterId]});return;}
    if(req.method!=='POST'||req.url!=='/run'){send(404,{error:'요청 경로가 없습니다.'});return;}
    if(active){send(409,{error:'다른 검증이 실행 중입니다.'});return;}
    let size=0, acquired=false;const chunks=[];
    try{
      for await(const chunk of req){size+=chunk.length;if(size>1024*1024){send(413,{error:'요청 크기 제한을 넘었습니다.'});return;}chunks.push(chunk);}
      const input=payloadSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      const root=roots.get(input.versionId);if(!root){send(400,{error:'시작할 때 지정한 버전만 실행할 수 있습니다.'});return;}
      if(active){send(409,{error:'다른 검증이 실행 중입니다.'});return;}
      active=true;acquired=true;
      const result=await runProject({root,scenarios:input.scenarios,versionId:input.versionId,browserPath,repetitions:input.repetitions});
      send(200,result);
    }catch(e){if(!res.headersSent)send(400,{error:String(e.message||e).slice(0,500)});}
    finally{if(acquired)active=false;}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  actualPort=server.address().port;
  return {port:actualPort,token,close:()=>new Promise(r=>server.close(r))};
}
async function main(){
  const args=process.argv.slice(2), opts={};
  for(let i=0;i<args.length;i++){
    if(args[i]==='--trust')opts.trust=true;
    else if(['--before-root','--after-root','--before-id','--after-id','--origin','--port','--browser-path'].includes(args[i]))opts[args[i].slice(2)]=args[++i];
    else throw Error('알 수 없는 옵션 '+args[i]);
  }
  if(!opts.trust)throw Error('--trust와 두 정적 프로젝트 경로, 버전 ID, 허용할 웹 origin이 필요합니다. README를 확인하세요.');
  const b=await createBridge({beforeRoot:opts['before-root'],afterRoot:opts['after-root'],beforeId:opts['before-id'],afterId:opts['after-id'],
    origin:opts.origin,port:Number(opts.port||4178),browserPath:opts['browser-path']||process.env.PATCHSCOPE_BROWSER});
  console.log('PatchScope 연결 대기 · 127.0.0.1:'+b.port+'\n연결 코드 · '+b.token+'\n종료 · Ctrl+C');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e.message);process.exitCode=1;});
