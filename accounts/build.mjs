import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url));
const out=path.join(root,'dist');
const endpoint=new URL(process.env.SUPABASE_URL || 'about:blank');
const key=process.env.SUPABASE_PUBLISHABLE_KEY || '';
const localTest=endpoint.protocol==='http:' && ['localhost','127.0.0.1'].includes(endpoint.hostname);
if ((!localTest && endpoint.protocol!=='https:') || endpoint.username || endpoint.password || endpoint.origin!==endpoint.href.replace(/\/$/,'') || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
  throw Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY to the project URL and its public sb_publishable_ key.');
}
const files=new Map();
const read=name=>fs.readFile(path.join(root,name),'utf8');
for(const name of ['app.html','programma.css','programma.js','events.js','app.js','app.css','productivity.js','calendar.js','calendar.css','quickstart.js','quod.js','planning.js','workflows.js','recovery.js','research.html','research.css','feedback.html','privacy.html','pilot-feedback.js','welcome.css','landing.css','index.html','welcome.html','forest.jpg','icon.png','icon-512.png','manifest.webmanifest']) {
  files.set(name,await fs.readFile(path.join(root,name)));
}
const templates=await read('accounts/shell.html');
const app=await read('app.html');
const scripts=[...app.matchAll(/<script src="([^"]+)" defer><\/script>/g)].map(match=>match[1].split('?')[0].replace(/^\.\//,''));
const expectedScripts=['productivity.js','quod.js','workflows.js','planning.js','calendar.js','quickstart.js','recovery.js','programma.js','events.js','app.js'];
if(JSON.stringify(scripts)!==JSON.stringify(expectedScripts)) throw Error('Review the workspace script list before building.');
files.set('app.html',app.replace(/<script src="[^"]+" defer><\/script>/g,'')
  .replace('</head>','<link rel="stylesheet" href="./account.css"><meta name="referrer" content="no-referrer"></head>')
  .replace('<div id="workspace"></div>',templates+'<div id="workspace"></div>')
  .replace('</body>','<script src="./vendor/supabase.js"></script><script src="./account-config.js"></script><script type="module" src="./account.js"></script></body>'));
for(const name of ['account.js','account.css','sync.js','auth.js','remote.js','history.js','device.js','changes.js','factors.js','metrics.js']) files.set(name,await read('accounts/'+name));
for(const name of await fs.readdir(path.join(root,'node_modules/@supabase/supabase-js/dist/umd'))) {
  if(name.endsWith('.js')) files.set('vendor/'+name,await fs.readFile(path.join(root,'node_modules/@supabase/supabase-js/dist/umd',name)));
}
// Preserve execution order and offline startup without a ten-request waterfall.
const bundle=scripts.map(name=>files.get(name).toString()).join('\n;\n');
const bundleName='workspace-'+createHash('sha256').update(bundle).digest('hex').slice(0,16)+'.js';
files.set(bundleName,bundle);
for(const name of scripts)files.delete(name);
const turnstile=process.env.TURNSTILE_SITE_KEY||'';
if(turnstile&&!/^[a-zA-Z0-9_-]{10,100}$/.test(turnstile))throw Error('Invalid public Turnstile site key.');
files.set('account-config.js','window.quodConfig='+JSON.stringify({url:endpoint.origin,key,scripts:[bundleName],turnstile})+';');
// Serve clean Pages routes without changing the existing installed application ID.
files.set('manifest.webmanifest',files.get('manifest.webmanifest').toString().replace('./app.html','./app'));
// Only the published provider notice uses the address. No build logs or repository copies.
const address=(process.env.QUOD_PROVIDER_ADDRESS||'').trim();
const publicAddress=address.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/\r?\n/g,'<br>');
files.set('privacy.html',files.get('privacy.html').toString().replace('<!-- provider-address -->',()=>publicAddress?'<br><span id="service-address">'+publicAddress+'</span>':''));
const hash=createHash('sha256');
for(const data of files.values()) hash.update(data);
const release=hash.digest('hex').slice(0,16);
const cacheKey='quod-account-shell-'+release;
const secondary=new Set(['welcome.html','research.html','research.css','feedback.html','pilot-feedback.js','forest.jpg']);
const precache=['./',...Array.from(files.keys()).filter(name=>!secondary.has(name)).map(name=>'./'+name)];
// Public application assets only. Never cache authentication or database responses.
files.set('sw.js',`const cacheKey=${JSON.stringify(cacheKey)};
const paths=${JSON.stringify(precache)};
const optional=${JSON.stringify([...secondary].map(n=>'./'+n))};
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheKey).then(c=>c.addAll(paths.map(p=>new Request(p,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('quod-account-shell-')&&k!==cacheKey).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url);
  if(e.request.method!=='GET'||url.origin!==location.origin) return;
  // Pages serves HTML on extensionless URLs after redirecting the .html route.
  const pagePath=e.request.mode==='navigate' && /\\/(app|welcome|feedback|research|privacy)$/.test(url.pathname)?url.pathname+'.html':url.pathname;
  const clean=new URL(pagePath,url.origin).href;
  const deferred=optional.some(p=>new URL(p,self.registration.scope).href===clean);
  if(!deferred&&!paths.some(p=>new URL(p,self.registration.scope).href===clean))return;
  e.respondWith(caches.open(cacheKey).then(async c=>{
    const cached=await c.match(clean);
    if(!cached){
      const response=await fetch(e.request);
      if(deferred&&response.ok&&response.type==='basic')await c.put(clean,response.clone()).catch(()=>{});
      return response;
    }
    return cached.redirected?new Response(cached.body,{status:cached.status,headers:cached.headers}):cached;
  }));
});`);
const challenge=turnstile?' https://challenges.cloudflare.com':'';
const policy="default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'"+challenge+"; frame-src 'self'"+challenge+"; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self'; connect-src 'self' https:"+(localTest?' '+endpoint.origin:'');
files.set('_headers',`/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Strict-Transport-Security: max-age=31536000
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Cross-Origin-Resource-Policy: same-origin
  Content-Security-Policy: ${policy}
  Content-Security-Policy-Report-Only: connect-src 'self' ${endpoint.origin} https://api.zotero.org${challenge}
  Cache-Control: no-cache
/${bundleName}
  ! Cache-Control
  Cache-Control: public, max-age=31536000, immutable
`);
// Keep static routes out of the Worker quota. Never cache probes or backup traffic.
files.set('_routes.json',JSON.stringify({version:1,include:['/api/quod-snapshot'],exclude:[]}));
files.set('health.json',JSON.stringify({app:'quod-phd-pilot',release,commit:process.env.CF_PAGES_COMMIT_SHA||'local'}));
files.set('_redirects','https://app.usequod.com/ https://usequod.com/app 302\nhttps://app.usequod.com/* https://usequod.com/:splat 302\nhttps://www.usequod.com/* https://usequod.com/:splat 302\n');
for(const [name,data] of files){
  const target=path.join(out,name);
  await fs.mkdir(path.dirname(target),{recursive:true});
  await fs.writeFile(target,data);
}
console.log('Built account website in dist.');
