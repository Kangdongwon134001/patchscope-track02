declare const __PATCHSCOPE_BUILD__: string;

// Never reload while a user may have unsaved edits. The browser keeps its project database.
export function checkDeployment() {
  if(!import.meta.env.PROD)return;
  const banner=document.querySelector<HTMLElement>('#deployment-update');if(!banner)return;
  const current=new URL(location.href);
  if(current.searchParams.has('_patchscope_update')) {
    current.searchParams.delete('_patchscope_update');history.replaceState(history.state,'',current);
  }
  let checking=false;
  const check=async()=>{
    if(checking||!banner.hidden)return;
    checking=true;
    try {
      const url=new URL('build-info.json',document.baseURI);url.searchParams.set('t',String(Date.now()));
      const response=await fetch(url,{cache:'no-store'});if(!response.ok)return;
      const info:unknown=await response.json();
      if(!info||typeof info!=='object'||!('build' in info)||typeof info.build!=='string'||info.build===__PATCHSCOPE_BUILD__)return;
      const build=info.build;
      banner.replaceChildren();
      const label=document.createElement('span');label.textContent='새 버전이 있습니다. 작업 내용을 저장한 뒤 새 버전을 열어 주세요.';
      const open=document.createElement('button');open.type='button';open.textContent='새 버전 열기';
      open.addEventListener('click',()=>{const next=new URL(location.href);next.searchParams.set('_patchscope_update',build);location.replace(next.href);});
      const close=document.createElement('button');close.type='button';close.textContent='나중에';
      close.addEventListener('click',()=>{banner.hidden=true;});
      banner.append(label,open,close);banner.hidden=false;
    } catch {/* Offline or an older deployment without build metadata. */}
    finally {checking=false;}
  };
  void check();window.addEventListener('focus',()=>void check());
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void check();});
  window.setInterval(()=>void check(),300000);
}
