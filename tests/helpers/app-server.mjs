import {build,preview} from 'vite';

// Browser workflows use the same static build that is published to Pages.
export async function startTestApp() {
  if(process.env.PATCHSCOPE_PREBUILT!=='1')await build({logLevel:'error'});
  const server=await preview({preview:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'error'});
  return {httpServer:server.httpServer,close:()=>new Promise((resolve,reject)=>server.httpServer.close(error=>error?reject(error):resolve()))};
}
