import {createAiBridge} from '../runner/ai-bridge.mjs';
import {writeFile,mkdir} from 'node:fs/promises';

const origin='http://127.0.0.1:4173';
const bridge=await createAiBridge({origin,port:0});
const results=[];
try {
  for(const provider of ['openai','gemini','anthropic']) {
    try {
      const response=await fetch('http://127.0.0.1:'+bridge.port+'/connect',{
        method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-PatchScope-Token':bridge.token},
        body:JSON.stringify({provider,key:'patchscope-deliberately-invalid-test-key'}),
        signal:AbortSignal.timeout(20000)
      });
      const data=await response.json();
      let providerReason;
      if(provider==='gemini'){
        const direct=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',{
          headers:{'x-goog-api-key':'patchscope-deliberately-invalid-test-key'},signal:AbortSignal.timeout(20000)});
        const payload=await direct.json();
        providerReason=payload.error?.details?.find(x=>typeof x.reason==='string')?.reason??payload.error?.status;
      }
      results.push({provider,status:response.status,providerReason,
        authenticationRejected:[401,403].includes(response.status)||providerReason==='API_KEY_INVALID',
        message:data.error??'예상하지 못한 연결 응답'});
    } catch {
      results.push({provider,status:null,authenticationRejected:false,message:'연결 응답 확인 실패'});
    }
  }
} finally {await bridge.close();}
await mkdir('evidence',{recursive:true});
await writeFile('evidence/ai-network-verification.json',JSON.stringify({
  at:new Date().toISOString(),scope:'실제 모델 목록 경로에 의도적으로 잘못된 키를 보내 인증 거부를 확인함. 유효한 키의 생성 응답은 검사하지 않음.',
  results
},null,2));
console.log(JSON.stringify(results,null,2));
