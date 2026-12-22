// Optional network probe. No valid credentials or project code are sent.
import {createAiBridge} from '../runner/ai-bridge.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
await mkdir('evidence',{recursive:true});
const origin='http://127.0.0.1:4173',results=[];
for(const provider of ['openai','gemini','anthropic','compatible']) {
  const bridge=await createAiBridge({origin,port:0});
  try {
    const r=await fetch('http://127.0.0.1:'+bridge.port+'/connect',{method:'POST',signal:AbortSignal.timeout(25000),
      headers:{Origin:origin,'Content-Type':'application/json','X-PatchScope-Token':bridge.token},
      body:JSON.stringify({provider,key:'patchscope-invalid-key-no-access',base:'https://api.openai.com/v1'})});
    const body=await r.json();results.push({provider,status:r.status,message:body.error??'모델 목록 응답'});
  } catch {results.push({provider,status:null,message:'연결 시간 초과 또는 네트워크 실패'});}
  finally {await bridge.close();}
}
await writeFile('evidence/invalid-key-probe.json',JSON.stringify({at:new Date().toISOString(),
  scope:'의도적으로 잘못된 키로 모델 목록만 요청. 유효 키와 코드 미사용',results},null,2));
console.log(results);
