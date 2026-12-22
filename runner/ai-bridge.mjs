import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const PROVIDERS=new Set(['openai','gemini','anthropic','compatible']);
const messages={
  400:'요청 형식 또는 모델 설정을 확인하세요.',401:'API 키를 확인하세요.',403:'API 사용 권한을 확인하세요.',
  404:'API 주소 또는 모델을 확인하세요.',429:'사용량 또는 요청 한도를 넘었습니다. 잠시 후 다시 시도하세요.',
};
const fail=(status,message)=>Object.assign(Error(message),{status});
const modelName=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(s)&&!s.includes('..');
export function publicAddress(ip) {
  if(net.isIP(ip)!==4)return false; // Custom endpoints require a public IPv4 address.
  const [a,b,c]=ip.split('.').map(Number);
  return a>0&&a<224&&a!==10&&a!==127&&!(a===169&&b===254)&&!(a===172&&b>=16&&b<=31)&&
    !(a===192&&(b===168||b===0||b===2))&&!(a===100&&b>=64&&b<=127)&&
    !(a===198&&(b===18||b===19||b===51))&&!(a===203&&b===0&&c===113);
}
export async function customBase(value,lookup=dns.lookup) {
  let u;try{u=new URL(value);}catch{throw fail(400,'호환 API의 HTTPS 주소를 확인하세요.');}
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.port||net.isIP(u.hostname)||
    !u.hostname.includes('.')||u.hostname.endsWith('.local'))throw fail(400,'공개 HTTPS 호환 API 주소가 필요합니다.');
  let addresses;try{addresses=await lookup(u.hostname,{all:true,family:4});}catch{throw fail(502,'API 주소에 연결할 수 없습니다.');}
  if(!addresses.length||addresses.some(x=>!publicAddress(x.address)))throw fail(400,'내부 네트워크 주소는 사용할 수 없습니다.');
  return {url:u.origin+u.pathname.replace(/\/$/,''),address:addresses[0].address,host:u.hostname};
}
async function transport(url,{method='GET',headers={},body,signal,custom}={}) {
  if(custom) {
    // Pin the validated address for this request. Redirects are never followed.
    return new Promise((resolve,reject)=>{
      const req=https.request(url,{method,headers,signal,servername:custom.host,
        lookup:(_host,opts,cb)=>opts?.all?cb(null,[{address:custom.address,family:4}]):cb(null,custom.address,4)},res=>{
        const chunks=[];let size=0;
        res.on('data',chunk=>{size+=chunk.length;if(size>2*1024*1024){req.destroy();reject(fail(502,'응답 크기 제한을 넘었습니다.'));}else chunks.push(chunk);});
        res.on('end',()=>resolve({status:res.statusCode,data:parse(Buffer.concat(chunks).toString('utf8'))}));
        res.on('error',reject);
      });
      req.on('error',reject);req.end(body);
    });
  }
  const res=await fetch(url,{method,headers,body,signal,redirect:'error'});
  const reader=res.body?.getReader(),chunks=[];let size=0;
  if(reader)for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
    if(size>2*1024*1024){await reader.cancel();throw fail(502,'응답 크기 제한을 넘었습니다.');}chunks.push(value);}
  return {status:res.status,data:parse(Buffer.concat(chunks).toString('utf8'))};
}
function parse(s){try{return JSON.parse(s);}catch{return {};}}
async function callProvider(session,operation,model,prompt,signal,send) {
  const {provider,key,custom}=session;
  let url,headers={'Content-Type':'application/json'},body;
  if(provider==='openai') {
    url='https://api.openai.com/v1/'+(operation==='models'?'models':'responses');
    headers.Authorization='Bearer '+key;
    if(operation!=='models')body={model,input:prompt,max_output_tokens:2048,store:false};
  } else if(provider==='gemini') {
    url='https://generativelanguage.googleapis.com/v1beta/'+(operation==='models'?'models?pageSize=1000':'models/'+encodeURIComponent(model)+':generateContent');
    headers['x-goog-api-key']=key;
    if(operation!=='models')body={contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:2048,responseMimeType:'application/json'}};
  } else if(provider==='anthropic') {
    url='https://api.anthropic.com/v1/'+(operation==='models'?'models?limit=100':'messages');
    headers['x-api-key']=key;headers['anthropic-version']='2023-06-01';
    if(operation!=='models')body={model,max_tokens:2048,messages:[{role:'user',content:prompt}]};
  } else {
    url=custom.url+'/'+(operation==='models'?'models':'chat/completions');
    headers.Authorization='Bearer '+key;
    if(operation!=='models')body={model,max_tokens:2048,messages:[{role:'user',content:prompt}]};
  }
  let result;
  try{result=await send(url,{method:operation==='models'?'GET':'POST',headers,body:body?JSON.stringify(body):undefined,signal,custom});}
  catch(e){if(signal.aborted)throw fail(499,'응답 생성을 중지했습니다.');throw fail(502,'API에 연결할 수 없습니다. 네트워크와 주소를 확인하세요.');}
  if(provider==='gemini'&&result.status===400&&result.data?.error?.details?.some(x=>x.reason==='API_KEY_INVALID'))
    throw fail(401,messages[401]);
  if(result.status<200||result.status>=300)throw fail([400,401,403,404,429].includes(result.status)?result.status:502,
    messages[result.status]||'API 응답을 확인할 수 없습니다. 모델과 서비스 상태를 확인하세요.');
  const d=result.data;
  if(operation==='models') {
    if(provider==='gemini')return (d.models??[]).filter(m=>m.supportedGenerationMethods?.includes('generateContent')).map(m=>String(m.name).replace(/^models\//,'')).filter(modelName);
    return (d.data??[]).map(m=>m.id).filter(modelName).filter(m=>
      provider==='openai'?/^(?:gpt|o[1-9]|chatgpt|codex)/i.test(m):
      provider==='compatible'?!/embed|whisper|tts|dall-e|moderation/i.test(m):true);
  }
  const text=provider==='openai'?(d.output??[]).flatMap(o=>o.content??[]).filter(c=>c.type==='output_text').map(c=>c.text).join('\n'):
    provider==='gemini'?(d.candidates?.[0]?.content?.parts??[]).map(p=>p.text??'').join('\n'):
    provider==='anthropic'?(d.content??[]).filter(c=>c.type==='text').map(c=>c.text).join('\n'):
    d.choices?.[0]?.message?.content;
  if(typeof text!=='string'||!text.trim())throw fail(502,'텍스트 응답이 없습니다. 모델의 출력 한도를 확인하세요.');
  const usage=d.usage??d.usageMetadata??{};
  return {text:text.slice(0,100000),usage:{
    input:usage.input_tokens??usage.prompt_tokens??usage.promptTokenCount,
    output:usage.output_tokens??usage.completion_tokens??usage.candidatesTokenCount}};
}
export async function createAiBridge({origin,port=4181,token=crypto.randomBytes(32).toString('hex'),send=transport,lookup=dns.lookup}={}) {
  const u=new URL(origin);
  if(u.origin!==origin||!(u.protocol==='https:'||(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname))))throw Error('허용할 웹사이트 origin을 지정하세요.');
  let session,actualPort;
  const server=http.createServer(async(req,res)=>{
    const reply=(status,obj)=>{if(res.destroyed||res.writableEnded)return;res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(obj));};
    if(req.headers.host!=='127.0.0.1:'+actualPort||req.headers.origin!==origin){reply(403,{error:'허용되지 않은 출처입니다.'});return;}
    res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');
    if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Methods':'POST,GET,OPTIONS','Access-Control-Allow-Headers':'Content-Type,X-PatchScope-Token','Access-Control-Allow-Private-Network':'true'});res.end();return;}
    const given=Buffer.from(String(req.headers['x-patchscope-token']??'')),expected=Buffer.from(token);
    if(given.length!==expected.length||!crypto.timingSafeEqual(given,expected)){reply(401,{error:'연결 코드가 올바르지 않습니다.'});return;}
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),120000);
    res.on('close',()=>{if(!res.writableEnded)controller.abort();});
    try {
      if(req.method==='GET'&&req.url==='/health'){reply(200,{kind:'patchscope-ai',connected:!!session});return;}
      if(req.method!=='POST')throw fail(404,'요청 경로가 없습니다.');
      let size=0;const chunks=[];
      for await(const chunk of req){size+=chunk.length;if(size>250000)throw fail(413,'요청 크기 제한을 넘었습니다.');chunks.push(chunk);}
      let data;try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail(400,'요청 형식을 확인하세요.');}
      if(req.url==='/connect') {
        session=undefined;
        if(!PROVIDERS.has(data.provider)||typeof data.key!=='string'||!data.key.trim()||data.key.length>512)throw fail(400,'서비스와 API 키를 확인하세요.');
        const custom=data.provider==='compatible'?await customBase(data.base,lookup):undefined;
        const next={provider:data.provider,key:data.key.trim(),custom};
        const models=await callProvider(next,'models',undefined,undefined,controller.signal,send);
        if(!models.length)throw fail(400,'사용 가능한 텍스트 모델을 찾지 못했습니다.');
        next.models=[...new Set(models)].slice(0,1000);session=next;reply(200,{models:next.models,connected:true});return;
      }
      if(req.url==='/disconnect'){session=undefined;reply(200,{connected:false});return;}
      if(req.url!=='/analyze')throw fail(404,'요청 경로가 없습니다.');
      if(!session||!modelName(data.model)||!session.models.includes(data.model))throw fail(400,'연결과 모델을 확인하세요.');
      if(typeof data.prompt!=='string'||!data.prompt.trim()||data.prompt.length>85000)throw fail(400,'분석 요청 범위를 확인하세요.');
      reply(200,await callProvider(session,'analyze',data.model,data.prompt,controller.signal,send));
    } catch(e){reply(e.status??502,{error:e.status?e.message:'연결 처리에 실패했습니다.'});}
    finally{clearTimeout(timer);}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  actualPort=server.address().port;
  return {port:actualPort,token,close:()=>{session=undefined;return new Promise(r=>server.close(r));}};
}
async function main(){
  const args=process.argv.slice(2),get=(name)=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};
  const b=await createAiBridge({origin:get('--origin')??'https://kangdongwon134001.github.io',port:Number(get('--port')??4181)});
  console.log('PatchScope AI 연결 대기 · 127.0.0.1:'+b.port+'\n연결 코드 · '+b.token+'\n종료 · Ctrl+C');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{console.error('AI 연결 프로그램을 시작하지 못했습니다. 포트와 origin을 확인하세요.');process.exitCode=1;});
