const CACHE="hisab-v2";
const scope=self.registration.scope;
self.addEventListener("install",e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(["./","index.html","style.css","app.js","ledger.js","manifest.webmanifest","icon-192.png","icon-512.png"].map(s=>new URL(s,scope).href))));});
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
// Serve the cached copy at once and refresh it in the background, so a deploy shows on the next launch.
self.addEventListener("fetch",e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=="GET"||!url.href.startsWith(scope)||url.pathname.endsWith(".apk"))return;
 const network=caches.open(CACHE).then(async cache=>{const response=await fetch(e.request,{cache:"no-cache"});if(response.ok)await cache.put(e.request,response.clone());return response;});
 e.waitUntil(network.catch(()=>{}));
 e.respondWith(caches.match(e.request).then(stored=>stored||network));
});
