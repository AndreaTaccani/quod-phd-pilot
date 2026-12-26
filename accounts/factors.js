const byId=id=>document.getElementById(id);
async function result(op){
  const {data,error}=await op;
  if(error)throw error;
  return data;
}
const enrolled=user=>user?.factors?.filter(f=>f.factor_type==='totp'&&f.status==='verified')||[];
const factorLabel=f=>f.friendly_name||'Authenticator';

export async function verifyLogin(auth,session,showGate){
  const factors=enrolled(session.user);
  if(!factors.length)return;
  const level=await result(auth.mfa.getAuthenticatorAssuranceLevel());
  if(level.currentLevel==='aal2')return;
  showGate('Confirm sign-in','Enter the six-digit code from your authenticator.');
  byId('continue-guest').hidden=true;
  const form=byId('verify-login'),choice=form.elements.factor;
  choice.replaceChildren(...factors.map(f=>new Option(factorLabel(f),f.id)));
  choice.hidden=factors.length===1;
  form.hidden=false;
  form.elements.code.focus();
  byId('cancel-login').onclick=async()=>{
    const {error}=await auth.signOut({scope:'local'});
    if(!error)location.replace('./app?signin=1');
  };
  return new Promise(resolve=>{
    form.onsubmit=async event=>{
      event.preventDefault();
      const submit=form.querySelector('button[type=submit]');
      if(submit.disabled)return;
      submit.disabled=true;
      try{
        await result(auth.mfa.challengeAndVerify({factorId:choice.value,code:form.elements.code.value}));
        form.reset();form.hidden=true;resolve();
      }catch{
        byId('gate-message').textContent='Could not verify the code. Check your connection and try a fresh code.';
      }finally{submit.disabled=false}
    };
  });
}
export function installFactors(auth,menu){
  const panel=byId('two-factor'),button=byId('manage-factor'),note=byId('factor-status');
  const setup=byId('setup-factor'),image=byId('factor-qr');
  let active=null,draft=null;
  panel.hidden=false;
  const clear=()=>{
    image.removeAttribute('src');setup.reset();setup.hidden=true;draft=null;
    button.hidden=false;
  };
  async function refresh(){
    button.disabled=true;
    try{
      const data=await result(auth.mfa.listFactors());
      active=data.totp[0];
      button.textContent=active?'Turn off two-step sign-in':'Set up an authenticator';
      note.textContent=active?'Two-step sign-in is on.':'Optional. Save a backup of your authenticator before enabling it. Losing access can lock you out.';
      button.disabled=false;
    }catch{note.textContent='Connect to manage sign-in protection.'}
  }
  menu.addEventListener('close',()=>{panel.open=false;clear()});
  panel.addEventListener('toggle',()=>{if(panel.open)refresh();else clear()});
  button.onclick=async()=>{
    button.disabled=true;
    try{
      if(active){
        if(!window.confirm('Turn off two-step sign-in for this account?'))return;
        await result(auth.mfa.unenroll({factorId:active.id}));
        await auth.refreshSession();
        await refresh();return;
      }
      const list=await result(auth.mfa.listFactors());
      for(const f of list.all){
        if(f.factor_type==='totp'&&f.status==='unverified'&&f.friendly_name==='Quod')await result(auth.mfa.unenroll({factorId:f.id}));
      }
      const data=await result(auth.mfa.enroll({factorType:'totp',friendlyName:'Quod',issuer:'Quod'}));
      if(!menu.open||!panel.open)return;
      draft=data.id;image.src=data.totp.qr_code;
      button.hidden=true;setup.hidden=false;
      note.textContent='Scan the QR code in your authenticator, then enter the code to finish setup.';
      setup.elements.code.focus();
    }catch{note.textContent='Could not update sign-in protection. Reconnect and try again.'}
    finally{button.disabled=false}
  };
  setup.onsubmit=async event=>{
    event.preventDefault();
    const submit=setup.querySelector('button');
    if(!draft||submit.disabled)return;
    submit.disabled=true;
    try{
      await result(auth.mfa.challengeAndVerify({factorId:draft,code:setup.elements.code.value}));
      clear();await refresh();
    }catch{note.textContent='Could not verify the code. Try again with a fresh code.'}
    finally{submit.disabled=false}
  };
}
