const CACHE="hisab-v1";
const scope=self.registration.scope;
self.addEventListener("install",e=>e.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(["./","index.html","style.css","app.js","ledger.js","manifest.webmanifest","icon-192.png","icon-512.png"].map(s=>new URL(s,scope).href)))));
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=="GET"||!url.href.startsWith(scope)||url.pathname.endsWith(".apk"))return;
 e.respondWith(caches.open(CACHE).then(async cache=>{const stored=await cache.match(e.request);if(stored)return stored;const response=await fetch(e.request);if(response.ok)await cache.put(e.request,response.clone());return response;}));
});