// Fixed service endpoints. No caller-supplied payloads, hosts, keys or redirects.
export async function dispatch(req,credential,send){
  const status=(code,body='')=>new Response(body,{status:code,headers:{'Cache-Control':'no-store'}});
  if(req.method!=='POST'||!credential||Number(req.headers.get('Content-Length'))>512)return status(403);
  try{
    const reader=req.body.getReader(), chunks=[];
    let size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>512){await reader.cancel();return status(413)}
      chunks.push(value);
    }
    const {ticket}=JSON.parse(await new Blob(chunks).text());
    if(typeof ticket!=='string'||!/^[a-f0-9]{64}$/.test(ticket))return status(403);
    const post=(url,headers,body)=>send(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
    const result=await post('https://yofjsosrsnbknljewcwd.supabase.co/rest/v1/rpc/quod_claim_delivery',
      {apikey:credential,Authorization:'Bearer '+credential},{ticket});
    if(!result.ok)return status(502);
    const task=await result.json();
    if(!task?.body||!task.token)return status(403);
    const stored=await post('https://quod-phd-pilot.pages.dev/api/quod-snapshot',
      {Authorization:'Bearer '+task.token},task.body);
    if(stored.status!==201||await stored.text()!==task.body.sha256)return status(503);
    return status(201,task.body.sha256);
  }catch{return status(502)}
}
