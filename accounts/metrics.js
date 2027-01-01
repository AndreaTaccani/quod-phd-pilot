// Optional, per device and account. Never serialize a workspace, URL or exception.
export function installMetrics(client, owner, panel) {
  const box=panel.querySelector('input'), note=panel.querySelector('[role=status]');
  const key='quod.metrics.1.'+owner;
  const read=()=>{try{return localStorage.getItem(key)}catch{return null}};
  const send=async signal=>{
    const {data,error}=await client.auth.getSession();
    if(error || data?.session?.user?.id!==owner) throw Error('Session changed');
    const result=await client.rpc('quod_signal',{signal});
    if(result.error)throw result.error;
  };
  let queue=Promise.resolve(), sent=new Set(), week;
  const dispatch=signal=>{
    if(read()!=='yes'||!navigator.onLine||document.hidden)return;
    const today=new Date(), epoch=Math.floor(today.getTime()/86400000);
    const start=epoch-(today.getUTCDay()+6)%7;
    if(week!==start){week=start;sent.clear()}
    if(sent.has(signal))return;
    sent.add(signal);
    queue=queue.then(()=>read()==='yes'?send(signal):undefined).catch(()=>sent.delete(signal));
  };
  const remove=()=>{
    note.textContent='Reporting off. Removing previous counts…';
    queue=queue.then(async()=>{
      if(read()!=='forget')return;
      await send('forget');
      if(read()==='forget'){
        localStorage.removeItem(key);
        note.textContent='Reporting off. Previous counts removed.';
      }
    }).catch(()=>{note.textContent='Reporting off. Removal will retry when you reconnect or reopen Quod.'});
  };
  const resume=()=>{if(read()==='forget')remove();else dispatch('open')};
  box.checked=read()==='yes';
  box.onchange=()=>{
    try{localStorage.setItem(key,box.checked?'yes':'forget')}
    catch{box.checked=read()==='yes';note.textContent='Unable to save this choice in this browser.';return}
    sent.clear();
    if(box.checked){note.textContent='Reporting on for this device.';dispatch('open')}
    else remove();
  };
  window.addEventListener('error',()=>dispatch('runtime'));
  window.addEventListener('unhandledrejection',()=>dispatch('runtime'));
  window.addEventListener('online',resume);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)resume()});
  panel.hidden=false;resume();
  return ()=>dispatch('sync');
}
