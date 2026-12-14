// Cache application code only; never cache Firebase data, authentication or documents.
const CACHE='projects-board-shell-v20';
const FILES=['./index.html','./app.js?v=20261214-unifiednotebook','./config.js','./board-sync.js?v=20261212-hybrid1','./cloud.js?v=20261212-ocr1','./diary.js?v=20261212-layout2','./documents.js?v=20261214-notebookattachments'];
const SDK=['firebase-app.js','firebase-auth.js','firebase-firestore.js','firebase-storage.js'].map(f=>'https://www.gstatic.com/firebasejs/13.4.0/'+f);
self.addEventListener('install',e=>{e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(FILES);await Promise.allSettled(SDK.map(x=>c.add(x)));await self.skipWaiting()})())});
self.addEventListener('activate',e=>{e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('projects-board-shell-')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})())});
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;const u=new URL(e.request.url),scope=new URL(self.registration.scope);
 const local=u.origin===scope.origin&&u.pathname.startsWith(scope.pathname)&&(/\.(js|css|html)$/.test(u.pathname)||u.pathname===scope.pathname);
 const sdk=u.origin==='https://www.gstatic.com'&&u.pathname.startsWith('/firebasejs/13.4.0/')&&u.pathname.endsWith('.js');
 if(!local&&!sdk)return;
 e.respondWith((async()=>{const c=await caches.open(CACHE);try{const r=await fetch(e.request,{cache:'no-cache'});if(r.ok){await c.put(e.request,r.clone());return r}const cached=await c.match(e.request);if(cached)return cached;return r}catch(err){const cached=await c.match(e.request);if(cached)return cached;if(e.request.mode==='navigate'){const fallback=await c.match(new URL('./index.html',scope));if(fallback)return fallback}throw err}})());
});
