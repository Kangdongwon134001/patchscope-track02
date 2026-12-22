const PREFIX='onbit-static-'+encodeURIComponent(new URL(self.registration.scope).pathname)+'-';
const CACHE=PREFIX+'validation-2';
const ASSETS=['./','./index.html','./styles.css','./telemetry.js','./core.js','./art.js','./app.js','./icon.svg','./icon-192.png','./icon-512.png','./manifest.webmanifest','./fonts/PretendardVariable.woff2','./fonts/GmarketSansTTFMedium.ttf'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)));self.skipWaiting();});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
  const url=new URL(event.request.url), scope=new URL(self.registration.scope);
  if(!url.pathname.startsWith(scope.pathname))return;
  event.respondWith(caches.match(event.request).then(hit=>hit||fetch(event.request)));
});
