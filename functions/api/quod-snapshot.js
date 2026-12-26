// Write-only sink. The password stays in Postgres. This verifier alone cannot authorize a write.
const verifier='8260e33584c7dcf60f3b23237f6dbcbfaf26f9e724f2a57ff2f6a5b4f8736fb6';
const maxBytes=24*1024*1024;
export const hex=buf=>Array.from(new Uint8Array(buf),n=>n.toString(16).padStart(2,'0')).join('');
const hash=async b=>hex(await crypto.subtle.digest('SHA-256',b));
export async function receive(request,storage,expected,now=Date.now()){
  const respond=(status,text='')=>new Response(text,{status,headers:{'Cache-Control':'no-store','Content-Type':'text/plain'}});
  if(request.method!=='POST'||new URL(request.url).hostname!=='quod-phd-pilot.pages.dev')return respond(404);
  const auth=request.headers.get('Authorization')||'';
  if(!/^Bearer [0-9a-f]{64}$/.test(auth)||await hash(new TextEncoder().encode(auth.slice(7)))!==expected)return respond(403);
  if(!storage)return respond(503);
  if(Number(request.headers.get('Content-Length'))>maxBytes)return respond(413);
  let body;
  try{body=await request.json()}catch{return respond(400)}
  const {stamp,payload,sha256}=body||{};
  if(!/^\d{4}-\d{2}-\d{2}$/.test(stamp)||!Number.isFinite(Date.parse(stamp))||
    Date.parse(stamp)>now||now-Date.parse(stamp)>36*3600000||
    typeof payload!=='string'||payload.length>maxBytes||payload.length<512||
    !/^[a-zA-Z0-9+/]+={0,2}$/.test(payload)||payload.length%4!==0)return respond(400);
  let bytes;
  try{const raw=atob(payload);bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)}catch{return respond(400)}
  if((bytes[0]!==193&&bytes[0]!==133)||await hash(bytes)!==sha256)return respond(422);
  const id='quod/'+stamp+'/'+sha256+'.pgp';
  // Distinct content always gets a new immutable name. No list, read or delete endpoint.
  await storage.put(id,bytes,{expirationTtl:30*86400});
  return respond(201,sha256);
}
export function onRequest({request,env}){return receive(request,env.QUOD_BACKUPS,verifier)}
