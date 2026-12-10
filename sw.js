'use strict';
const cacheName='quod-phd-pilot-shell-v19';
const files=["./","./index.html","./welcome.html","./app.html","./research.html","./manifest.webmanifest","./app.css?v=19","./preferences.js?v=19","./preferences.css?v=19","./quod.js?v=19","./workflows.js?v=19","./planning.js?v=19","./recovery.js?v=19","./app.js?v=19","./productivity.js?v=19","./quickstart.js?v=19","./calendar.js?v=19","./calendar.css?v=19","./welcome.css?v=16","./research.css","./pilot-feedback.js?v=16","./forest.jpg","./icon.png","./icon-512.png","./feedback.html"];
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(files.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('quod-phd-pilot-shell-')&&key!==cacheName).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||new URL(request.url).origin!==location.origin) return;
  if(request.mode==='navigate'){
    const name=new URL(request.url).pathname.split('/').at(-1);
    const page=['app.html','feedback.html','research.html','welcome.html'].includes(name)?'./'+name:'./index.html';
    event.respondWith(fetch(request).catch(()=>caches.match(page)));
    return;
  }
  event.respondWith(caches.match(request).then(resource=>resource||fetch(request)));
});
