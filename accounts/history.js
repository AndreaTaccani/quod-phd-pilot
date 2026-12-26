// Documents are requested only after the owner picks one revision.
export function installHistory(sync,menu){
  const panel=document.getElementById('cloud-history');
  const select=document.getElementById('cloud-version');
  const review=document.getElementById('review-version');
  const note=document.getElementById('history-message');
  const show=text=>{note.textContent=text};
  panel.hidden=false;
  panel.addEventListener('toggle',async()=>{
    if(!panel.open||sync.closed)return;
    review.disabled=true;
    select.replaceChildren();
    show('Loading saved versions…');
    try{
      const history=await sync.remote.history();
      if(sync.closed)return;
      for(const row of history){
        if(row.revision===sync.base.revision)continue;
        select.add(new Option(new Date(row.saved_at).toLocaleString()+' · #'+row.revision,String(row.revision)));
      }
      review.disabled=!select.length;
      show(select.length?'Review a version before restoring. Quod keeps a safety copy of your current work.':'No earlier versions yet.');
    }catch{show('Connect to your account to load earlier versions.')}
  });
  review.addEventListener('click',async()=>{
    if(!select.value||sync.closed)return;
    review.disabled=true;
    try{
      const revision=Number(select.value);
      if(!window.quodDeviceSaved()||!await sync.sync()||sync.conflict){
        show('Sync your changes and resolve any conflicts first.');return;
      }
      const raw=await sync.remote.version(revision);
      if(!menu.open||sync.closed)return;
      window.quodValidateWorkspace(raw);
      panel.open=false;menu.close();window.quodReviewVersion(raw);
    }catch{show('Unable to load that version. Your current workspace is unchanged.')}
    finally{review.disabled=false}
  });
}
