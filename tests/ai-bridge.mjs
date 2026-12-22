import assert from 'node:assert/strict';
import {createAiBridge,publicAddress,customBase} from '../runner/ai-bridge.mjs';

const origin='http://127.0.0.1:4173',calls=[];
let mode='normal',aborted=false,started;
const lookup=async()=>[{address:'93.184.216.34',family:4}];
const send=async(url,options)=>{
  calls.push({url,...options});
  if(mode==='network')throw Error('secret must never be displayed');
  if(mode==='invalid-gemini')return {status:400,data:{error:{details:[{reason:'API_KEY_INVALID'}]}}};
  if(mode==='401'||mode==='429')return {status:Number(mode),data:{error:'secret must never be displayed'}};
  if(mode==='wait')return await new Promise((resolve,reject)=>{
    started?.();options.signal.addEventListener('abort',()=>{aborted=true;reject(Error('aborted'));},{once:true});
  });
  if(url.includes('generativelanguage'))return {status:200,data:url.includes('generateContent')?
    {candidates:[{content:{parts:[{text:'{"answer":"Gemini"}'}]}}],usageMetadata:{promptTokenCount:12,candidatesTokenCount:3}}:
    {models:[{name:'models/gemini-test',supportedGenerationMethods:['generateContent']},{name:'models/embedding',supportedGenerationMethods:[]}]}};
  if(url.includes('anthropic.com'))return {status:200,data:url.includes('/messages')?
    {content:[{type:'text',text:'{"answer":"Claude"}'}],usage:{input_tokens:12,output_tokens:3}}:{data:[{id:'claude-test'}]}};
  if(url.includes('/chat/completions'))return {status:200,data:{choices:[{message:{content:'{"answer":"Compatible"}'}}],usage:{prompt_tokens:12,completion_tokens:3}}};
  return {status:200,data:url.includes('/responses')?
    {output:[{content:[{type:'output_text',text:'{"answer":"OpenAI"}'}]}],usage:{input_tokens:12,output_tokens:3}}:
    {data:[{id:'gpt-test'},{id:'text-embedding-test'}]}};
};
const bridge=await createAiBridge({origin,port:0,send,lookup});
const url='http://127.0.0.1:'+bridge.port;
const call=async(route,body,headers={})=>{
  const r=await fetch(url+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-PatchScope-Token':bridge.token,...headers},body:JSON.stringify(body)});
  return {status:r.status,data:await r.json()};
};
try {
  assert.equal((await call('/connect',{provider:'openai',key:'test'},{Origin:'https://evil.example'})).status,403);
  assert.equal((await call('/connect',{provider:'openai',key:'test'},{'X-PatchScope-Token':'wrong'})).status,401);
  for(const ip of ['127.0.0.1','10.1.2.3','192.168.1.2','169.254.1.1','172.16.0.1','::1'])assert.equal(publicAddress(ip),false);
  await assert.rejects(customBase('http://example.com/v1',lookup));
  await assert.rejects(customBase('https://private.example/v1',async()=>[{address:'127.0.0.1',family:4}]));
  for(const [provider,model] of [['openai','gpt-test'],['gemini','gemini-test'],['anthropic','claude-test'],['compatible','gpt-test']]) {
    const r=await call('/connect',{provider,key:'test-key',base:'https://example.com/v1'});
    assert.equal(r.status,200);assert.deepEqual(r.data.models,[model]);assert.doesNotMatch(JSON.stringify(r.data),/test-key/);
    const a=await call('/analyze',{model,prompt:'선택한 코드'});
    assert.equal(a.status,200);assert.ok(a.data.text);assert.deepEqual(a.data.usage,{input:12,output:3});
    assert.equal(calls.at(-1).method,'POST');assert.match(calls.at(-1).body,/선택한 코드/);
    assert.equal((await call('/analyze',{model:'unlisted',prompt:'test'})).status,400);
    assert.equal((await call('/disconnect',{})).status,200);
    assert.equal((await call('/analyze',{model,prompt:'test'})).status,400);
  }
  for(const [m,status] of [['401',401],['429',429],['network',502]]) {
    mode=m;const r=await call('/connect',{provider:'openai',key:'test-key'});
    assert.equal(r.status,status);assert.doesNotMatch(JSON.stringify(r.data),/test-key|secret/);
  }
  mode='invalid-gemini';assert.equal((await call('/connect',{provider:'gemini',key:'test-key'})).status,401);
  mode='normal';await call('/connect',{provider:'openai',key:'test-key'});
  mode='wait';const controller=new AbortController(),ready=new Promise(r=>started=r);
  const pending=fetch(url+'/analyze',{method:'POST',signal:controller.signal,headers:{Origin:origin,'Content-Type':'application/json','X-PatchScope-Token':bridge.token},body:JSON.stringify({model:'gpt-test',prompt:'test'})});
  await ready;controller.abort();await assert.rejects(pending);
  for(let i=0;i<50&&!aborted;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(aborted,true);
  console.log('AI 연결 모의 시험 통과 · 공급자 4종, 출처·키, 오류·중지·연결 해제');
} finally {await bridge.close();}
