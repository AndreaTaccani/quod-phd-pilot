'use strict';

// Research records live on their Quod project. Task completion is never proof evidence.
const Programma = (() => {
  const tabs={home:'Panoramica',road:'Roadmap',result:'Risultati',paper:'Manoscritti',check:'Checklist',ref:'Bibliografia',due:'Scadenze',meeting:'Riunioni'};
  const names={test:'Test',road:'Tappa',result:'Risultato',lemma:'Lemma',calc:'Calcolo',paper:'Manoscritto',ref:'Riferimento',due:'Scadenza',meeting:'Riunione'};
  const proof=['Da verificare','Lacuna aperta','Condizionale','Dimostrato'];
  const stages={test:proof,result:proof,lemma:proof,calc:proof,road:['Da iniziare','In corso','Bloccata','Completata'],
    paper:['Da verificare','Bozza','In revisione','Inviato','In valutazione','Accettato','Pubblicato','Sospeso'],
    ref:['Da leggere','In lettura','Letto','Verificato'],due:['Prevista','In corso','Rinviata','Completata'],
    meeting:['In agenda','Da rivedere','Verbalizzata','Azioni aperte','Conclusa']};
  const priorities=['Alta','Media','Bassa'];
  const projectStates=[['In progress','Attivo'],['Planned','Pianificato'],['Waiting','In attesa'],['Done','Concluso']];
  const verified=x=>x?.status==='Dimostrato' && x.confirmed===true && !!x.source?.trim() && !!x.review?.trim();
  const math=k=>stages[k]===proof;
  const str=(s,max=20000)=>typeof s==='string' && s.length<=max;
  const required=(s,max)=>str(s,max)&&!!s.trim();
  const unique=(list,key)=>new Set(list.map(x=>x[key])).size===list.length;
  const err=msg=>{throw Error(msg);};
  // Legacy lists become interactive without writing to the account on load.
  const taskLine=/^\s*([☐☑✓])\s+(.+?)\s*$/u;
  function parts(x){
    if(!['lemma','calc'].includes(x.kind))return [];
    return (x.note||'').split(/\r?\n/).map(s=>s.match(taskLine)).filter(Boolean)
      .map(m=>({text:m[2],done:m[1]!=='☐',status:proof[0]}));
  }
  const steps=x=>x.steps||parts(x);
  function checkSteps(x){
    if(x.steps===undefined)return;
    const raw=parts(x);
    if(!Array.isArray(x.steps)||raw.length!==x.steps.length||x.steps.some((s,i)=>
      !s||s.text!==raw[i].text||typeof s.done!=='boolean'||!proof.includes(s.status)||
      !['condition','review','source','memo'].every(k=>str(s[k]??''))||
      (s.status==='Dimostrato'&&!verified(s))||(s.status==='Condizionale'&&!required(s.condition))))
      err('Controlla i dati delle singole prove.');
  }
  function reconcile(old,row){
    if(!old?.steps)return row;
    const pool=steps(old).slice();
    row.steps=parts(row).map(s=>{
      const i=pool.findIndex(v=>v.text===s.text);
      return i<0?s:pool.splice(i,1)[0];
    });
    return row;
  }
  function progress(list){
    return list.filter(s=>s.done).length+' / '+list.length+' svolte · '+list.filter(verified).length+' dimostrate';
  }
  function stepList(p,x){
    const list=steps(x);
    const rest=x.note.split(/\r?\n/).filter(s=>!taskLine.test(s)).join('\n').trim();
    return '<div class="pr-parts">'+list.map((s,i)=>{
      if(filter&&filter!==s.status)return '';
      const key=e(frag(p.id,x.id,i)),name=e(x.title+' · prova '+(i+1));
      return '<div class="pr-part"><label><input type="checkbox" name="prDone" data-key="'+key+'" aria-label="Svolta · '+name+'"'+(s.done?' checked':'')+(x.archived?' disabled':'')+'><span>'+e(s.text)+'</span></label>'+
        '<button type="button" class="pr-state" data-action="pr-step" data-value="'+key+'" aria-label="Stato · '+name+' · '+e(s.status)+'">'+badgeText(s.status,color(s))+glyph('chevron')+'</button>'+
        txt([s.condition,s.review,s.memo].filter(Boolean).join(' · '),'pr-note')+'</div>';
    }).join('')+'</div><details class="pr-guidance"><summary>Istruzioni e riferimenti</summary>'+txt(rest,'pr-note')+txt(x.source,'pr-note')+(x.url?external('Apri riferimento',x.url):'')+'</details>';
  }
  function getStep(key){
    const {p,x}=locate(key),i=Number(split(key)[2]),s=steps(x)[i];
    if(!s)err('Prova non disponibile.');
    return {p,x,i,s};
  }
  function setStep(key,changes){
    const {p,x,i,s}=getStep(key);
    if(x.archived)err('Ripristina prima la scheda.');
    const list=steps(x).slice();
    list[i]={...s,...changes};
    const saved=record({...x,steps:list},x,today());
    const rows=p.verification.rows;
    rows[rows.indexOf(x)]=saved;
    p.updated=Date.now();
    return saved;
  }
  function editStep(key){
    const {x,i,s}=getStep(key);
    const occurrence=steps(x).slice(0,i).filter(v=>v.text===s.text).length;
    const trail=x.history.map(h=>({day:h.day,s:steps(h.snapshot).filter(v=>v.text===s.text)[occurrence]}))
      .filter((h,j,a)=>h.s&&JSON.stringify(h.s)!==JSON.stringify(a[j-1]?.s)).reverse()
      .map(h=>txt([formatted(h.day),h.s.done?'Svolta':'Da svolgere',h.s.status,h.s.condition,h.s.review,h.s.memo,h.s.source].filter(Boolean).join(' · '),'pr-history')).join('');
    const body=txt(x.title,'pr-parent')+txt(s.text,'pr-note')+
      '<details><summary>Cronologia della prova</summary>'+trail+'</details>';
    if(x.archived)return show('Prova archiviata',body);
    show('Prova '+(i+1),editor('step',body+tick('done','Svolta senza appunti',s.done)+
      select('Stato','status',proof,s.status)+area('Nota o lacuna','memo',s.memo,'Primo passaggio da riprendere',false,2)+
      area('Fonte o riferimento alla prova','source',s.source??x.source,'',false,2)+evidence(s),'Salva',key));
  }
  function saveStep(key,data){
    const {s}=getStep(key),ok=data.status==='Dimostrato';
    const changes={done:data.done==='on',status:data.status,memo:data.memo,source:data.source,
      confirmed:ok&&data.confirmed==='on',review:ok?data.review:'',condition:data.status==='Condizionale'?data.condition:''};
    if(ok&&!verified(changes))err('Indica la fonte, descrivi il controllo e conferma la verifica.');
    if(ok&&verified(s)&&s.source!==changes.source&&s.review===changes.review)err('Aggiorna il controllo per la nuova fonte.');
    if(changes.status==='Condizionale'&&!required(changes.condition))err('Indica le ipotesi che restano da verificare.');
    setStep(key,changes);
    closeDialog();
    commit('Prova aggiornata.');
  }
  // Recover individual timelines from the immutable group snapshots.
  function proofRows(x){
    const timelines=new Map();
    for(const h of x.history){
      const v=h.snapshot,seen=new Set();
      for(const s of steps(v)){
        let key=s.text;
        while(seen.has(key))key+=' ';
        seen.add(key);
        if(!timelines.has(key))timelines.set(key,[]);
        const events=timelines.get(key);
        const snapshot={...s,title:v.title+' · '+s.text,note:s.memo,kind:v.kind,priority:v.priority,archived:!!v.archived};
        if(JSON.stringify(snapshot)!==JSON.stringify(events.at(-1)?.snapshot))
          events.push({...h,snapshot});
      }
      for(const [key,events] of timelines)if(!seen.has(key)&&!events.at(-1).snapshot.archived)
        events.push({...h,snapshot:{...events.at(-1).snapshot,archived:true}});
    }
    const children=Array.from(timelines.values(),history=>({...history.at(-1).snapshot,history}));
    // Keep parent evidence even when its current status is neutral.
    return [x,...children];
  }
  function checkRow(x) {
    if(x)checkSteps(x);
    if(!x||!Object.hasOwn(names,x.kind)||!required(x.title,250)||!stages[x.kind].includes(x.status)||!priorities.includes(x.priority)
      ||!['note','source','review','condition','url','date','letter','needs'].every(k=>str(x[k]??''))
      ||(x.date&&!validDay(x.date))||(['due','meeting'].includes(x.kind)&&!validDay(x.date))
      ||(x.kind==='test'&&!/^[A-Z]$/.test(x.letter||''))) err('Controlla titolo, stato, priorità e data della voce.');
    if(x.url&&!safeUrl(x.url)) err('Usa un indirizzo http o https.');
    if(x.status==='Dimostrato'&&!verified(x)) err('Indica la fonte, descrivi il controllo e conferma di aver verificato la prova.');
    if(x.status==='Condizionale'&&!required(x.condition)) err('Indica le ipotesi che restano da verificare.');
  }
  function validate(v) {
    if(!v||v.version!==1||!priorities.includes(v.priority)||!str(v.obstacle)||!str(v.rule)||!Array.isArray(v.rows)
      ||!unique(v.rows,'id')||!unique(v.rows.filter(x=>x.kind==='test'),'letter')) err('Programma non valido o voci duplicate.');
    for(const x of v.rows) {
      checkRow(x);
      if(!required(x.id,100)||!Array.isArray(x.history)||!x.history.length) err('Cronologia mancante.');
      for(const event of x.history){
        if(!validDay(event.day)||!event.snapshot||event.snapshot.kind!==x.kind) err('Cronologia non valida.');
        checkRow(event.snapshot);
      }
    }
  }
  function record(data,old,day,baseline=false) {
    checkRow(data);
    const {history,id:unused,...snapshot}=data;
    if(old&&old.kind!==data.kind) err('La categoria è cambiata.');
    const previous=old?.history||[];
    if(previous.length && JSON.stringify(previous.at(-1).snapshot)===JSON.stringify(snapshot)) return old;
    return {...snapshot,id:old?.id||id(),history:[...previous,{day,baseline,snapshot}]};
  }
  function parseTemplate(raw,day) {
    if(!str(raw,500000)) err('Il modello supera il limite di 500 000 caratteri.');
    let parsed;
    try{parsed=JSON.parse(raw);}catch{err('Scegli un modello JSON del programma di ricerca.');}
    const list=parsed?.projects;
    if(parsed?.format!=='quod-programme-1'||!Array.isArray(list)||!list.length||list.length>100) err('Modello non valido. Per un backup completo usa Settings & export.');
    const projects=list.map(p=>{
      if(!required(p?.title,180)||!str(p.outcome)||!Array.isArray(p.rows)||!required(p.obstacle)) err('Scheda di progetto incompleta.');
      const rows=p.rows.map(item=>{
        if(!item||!Object.hasOwn(names,item.kind)) err('Tipo di voce non valido.');
        const row=Object.fromEntries(['title','kind','status','priority','letter','note','source','condition','date','url','needs'].map(k=>[k,item[k]??'']));
        // A template can only propose a claim. It cannot certify a result.
        if(row.status==='Dimostrato') row.status=proof[0];
        return record(row,null,day,true);
      });
      const verification={version:1,primary:p.primary===true,priority:p.priority,rule:p.rule||'',obstacle:p.obstacle,rows};
      validate(verification);
      return {id:id(),title:p.title.trim(),outcome:p.outcome,status:'In progress',verification};
    });
    if(!unique(projects.map(p=>({key:normal(p.title)})),'key')||projects.filter(p=>p.verification.primary).length>1) err('Progetto duplicato o più programmi principali.');
    return projects;
  }
  const normal=s=>s.normalize('NFKC').toLowerCase().trim().replace(/\p{Pd}/gu,'-').replace(/\s+/gu,' ');
  function mergePlan(existing,incoming){
    return incoming.map(p=>{
      const matches=existing.filter(q=>normal(q.title)===normal(p.title));
      const match=matches[0];
      const mode=matches.length>1?'ambiguo':match?.verification?'presente':match?'collega':'aggiungi';
      return {mode,p,match};
    });
  }
  const byPriority=(a,b)=>priorities.indexOf(a.priority)-priorities.indexOf(b.priority);
  const order=(a,b)=>Number(b.verification.primary)-Number(a.verification.primary)||byPriority(a.verification,b.verification);
  const live=p=>p.verification.rows.filter(x=>!x.archived);
  const tests=p=>live(p).filter(x=>x.kind==='test').sort((a,b)=>a.letter.localeCompare(b.letter));
  const formatted=d=>dateIn(d).toLocaleDateString('it-IT',{day:'numeric',month:'short',year:'numeric'});
  const label=x=>(x.kind==='test'?x.letter+' · ':'')+x.title;
  const summaryLine=x=>label(x)+(x.source?' — '+x.source:'')+(x.url?' · '+x.url:'');
  function report(projects,start,now) {
    const end=shift(start,6),cutoff=end<now?end:now;
    const out=['# Verifica settimanale · '+formatted(start)+' – '+formatted(end),'',
      'Registro fino al '+formatted(cutoff)+'. Le prove indicate come verificate richiedono un controllo manuale. Le attività completate non certificano risultati.',''];
    for(const p of [...projects].sort(order)){
      const v=p.verification,rows=[],checks=[],withdrawn=[],work=[];
      for(const parent of v.rows)for(const x of proofRows(parent)){
        const history=x.history.filter(h=>h.day<=cutoff);
        const snapshot=history.at(-1)?.snapshot;
        if(!snapshot) continue;
        // A neutral checklist parent is a container, not another pending proof.
        // Evaluate this at the report cutoff, but still process the parent's history.
        const neutralParent=x===parent&&snapshot.status===proof[0]&&steps(snapshot).length>0;
        if(!snapshot.archived&&!neutralParent) rows.push(snapshot);
        const events=history.filter(h=>h.day>=start&&!h.baseline);
        if(!events.length) continue;
        const prior=history.filter(h=>h.day<start||h.baseline).at(-1)?.snapshot;
        const changed=events.filter(h=>verified(h.snapshot)&&!h.snapshot.archived);
        if(verified(snapshot)&&!snapshot.archived&&changed.length&&(!verified(prior)||prior.archived||prior.title!==snapshot.title||prior.note!==snapshot.note||prior.source!==snapshot.source||prior.review!==snapshot.review||prior.needs!==snapshot.needs||prior.url!==snapshot.url)){
          if(!verified(x)||x.archived||x.title!==snapshot.title||x.note!==snapshot.note||x.source!==snapshot.source||x.review!==snapshot.review||x.needs!==snapshot.needs||x.url!==snapshot.url)
            withdrawn.push(label(snapshot)+' · controllo superato da una modifica successiva');
          else checks.push(formatted(changed.at(-1).day)+' · '+summaryLine(snapshot)+' · '+snapshot.review);
        }else if((verified(prior)&&!prior.archived||changed.length)&&(!verified(snapshot)||snapshot.archived)){
          withdrawn.push(label(snapshot)+' · '+(snapshot.archived?'archiviato':snapshot.status));
        }else if(!neutralParent||(prior&&prior.status!==proof[0])||events.some(h=>h.snapshot.status!==proof[0])){
          work.push(label(snapshot)+' · '+(snapshot.archived?'archiviato':snapshot.status));
        }
      }
      out.push('## '+p.title+(v.primary?' · principale':''),'');
      if(!rows.length&&!work.length&&!withdrawn.length)out.push('Nessuna voce attiva registrata per il periodo.','');
      const section=(title,lines)=>{if(lines.length)out.push('### '+title,...lines.map(x=>'− '+x),'');};
      if(!checks.length) out.push('Nessuna nuova verifica di prova documentata nella settimana.','');
      section('Verifiche documentate nella settimana',checks);
      section('Verifiche ritirate o superate',withdrawn);
      section('Altre modifiche registrate',work);
      const gates=rows.filter(x=>x.kind==='test').sort((a,b)=>a.letter.localeCompare(b.letter));
      if(gates.length)out.push('Test verificati al termine del periodo · '+gates.filter(verified).length+'/'+gates.length+'   |   '+gates.map(x=>x.letter+' · '+x.status).join('   |   '),'');
      section('Risultati condizionali',rows.filter(x=>x.status==='Condizionale').map(x=>label(x)+' — '+x.condition));
      section('Lacune e blocchi',rows.filter(x=>x.status==='Lacuna aperta'||x.status==='Bloccata').sort(byPriority).map(x=>label(x)+(x.note?' — '+x.note:'')));
      section('Da verificare',rows.filter(x=>x.status==='Da verificare'&&x.kind!=='test').sort(byPriority).map(x=>names[x.kind]+' · '+label(x)));
      const pending=rows.filter(x=>x.kind==='meeting'&&x.date<=cutoff&&['Da rivedere','Azioni aperte','In agenda'].includes(x.status));
      section('Riunioni da riprendere',pending.map(x=>formatted(x.date)+' · '+x.title+' — '+x.status));
      section('Scadenze ancora aperte',rows.filter(x=>x.kind==='due'&&x.status!=='Completata'&&x.date<=shift(cutoff,7)).sort(dateOrder).map(x=>formatted(x.date)+' · '+x.title+(x.date<cutoff?' (scaduta)':'')));
      const next=tests(p).find(x=>!verified(x));
      out.push('### Prossimo ostacolo attuale · priorità '+v.priority.toLowerCase(),v.obstacle);
      if(next) out.push('Primo test senza verifica · '+label(next));
      if(v.rule) out.push(v.rule);
      out.push('');
    }
    return out.join('\n');
  }

  function markdown(p){
    const v=p.verification,lines=['Priorità · '+v.priority,v.obstacle,v.rule,''];
    for(const x of v.rows.flatMap(x=>[x,...steps(x).map(s=>({...s,kind:x.kind,title:s.text,note:s.memo,archived:x.archived}))])) lines.push('#### '+names[x.kind]+' · '+label(x)+(x.archived?' (archiviato)':''),...[x.status,x.done===true?'Svolta':x.done===false?'Da svolgere':'',x.priority,x.date,x.note,x.needs,x.source,x.condition,x.review,x.url].filter(Boolean),'');
    return lines.join('\n');
  }
  let selected='',tab='home',filter='',archive=false,week='',scope='all',preview=null;
  const list=()=>state.projects.filter(p=>p.verification).sort(order);
  const current=()=>list().find(p=>p.id===selected)||list()[0];
  const btn=(name,key,value='',style='secondary',icon='')=>button(name,'pr-'+key,value,style,icon);
  const pen=(title,key,value='')=>iconButton(title,'edit','pr-'+key,value);
  const wrap=html=>'<div class="pr-row">'+html+'</div>';
  const badgeText=(text,theme='neutral')=>'<span class="pr-status pr-'+theme+'">'+e(text)+'</span>';
  const color=x=>verified(x)||['Verificato','Completata','Conclusa','Pubblicato','Accettato'].includes(x.status)?'ok':
    x.status==='Condizionale'?'conditional':['Lacuna aperta','Bloccata'].includes(x.status)?'gap':'neutral';
  const dateText=x=>x.date?formatted(x.date)+(x.kind==='due'&&x.date<today()&&x.status!=='Completata'?' · Scaduta':''):'';
  function navigation(){
    const p=current();
    const projects=active==='programma'&&p?'<div class="pr-links"><h2>Progetti di ricerca</h2>'+list().map(q=>
      '<button class="pr-jump" data-action="pr-project" data-value="'+e(q.id)+'"'+(q===p?' aria-current="true"':'')+'>'+
      glyph(q.verification.primary?'star':'folder')+'<span>'+e(q.title)+'</span></button>').join('')+
      btn('Aggiungi progetto','setup','','ghost','plus')+'</div>':'';
    return '<div class="pr-nav" lang="it">'+btn('Programma','open','','nav-button'+(active==='programma'?' active':''),'compass')+projects+'</div>';
  }
  function topbar(){
    return '<header class="topbar pr-bar" lang="it"><div class="crumb"><button class="icon-btn menu-toggle" aria-label="Menu" aria-controls="workspace-menu" aria-expanded="'+menuOpen+'" data-action="menu">'+glyph('menu')+'</button><strong>Programma<span> di ricerca</span></strong></div>'+
      wrap((current()?btn('Riepilogo settimanale','week','','secondary','journal'):'')+btn('Importa','import','','ghost','upload'))+'</header>';
  }
  function diagram(){
    // A decorative family of translated waves, with no numerical meaning.
    let paths='';
    for(let i=0;i<32;i++){
      const n=i/31;
      paths+='<path d="M -10 '+(144+60*n)+' C 100 '+(250-206*n)+',140 '+(-155+480*n)+',260 '+(80+95*n)+' S 423 '+(-70+332*n)+',550 '+(15+125*n)+'"/>';
    }
    return '<svg class="pr-waves" aria-hidden="true" viewBox="0 0 510 210" preserveAspectRatio="xMaxYMid slice" fill="none" stroke="currentColor" stroke-width=".92">'+paths+'</svg>';
  }
  function hero(p) {
    const v=p.verification;
    return '<div class="pr-hero">'+diagram()+'<div class="pr-heading"><div class="pr-kicker">'+glyph(v.primary?'star':'folder')+
      (v.primary?'Programma principale':'Progetto di ricerca')+'<span>·</span>'+e(projectStates.find(x=>x[0]===p.status)?.[1]||'Attivo')+'</div>'+
      '<h1 tabindex="-1">'+e(p.title)+'</h1>'+txt(p.outcome,'pr-goal')+'</div>'+pen('Modifica progetto','settings')+'</div>'+
      '<div class="pr-switch">'+select('Progetto','prProject',list().map(q=>[q.id,q.title]),p.id)+'</div>';
  }
  function moveButtons(x,first,last){
    const arrow=(direction,label,disabled,symbol)=>
      '<button type="button" class="icon-btn" data-action="pr-'+direction+'" data-value="'+e(x.id)+'" title="'+label+'" aria-label="'+label+' · '+e(x.title)+'"'+(disabled?' disabled':'')+'><span aria-hidden="true">'+symbol+'</span></button>';
    return '<div class="pr-move">'+arrow('up','Sposta su',first,'↑')+arrow('down','Sposta giù',last,'↓')+'</div>';
  }
  const isRoad=x=>x.kind==='road';
  const isChecklist=x=>['lemma','calc'].includes(x.kind);
  const matchesFilter=x=>!filter||steps(x).some(s=>s.status===filter)||(x.status===filter&&(!steps(x).length||filter!==proof[0]));
  function orderedRows(p,kind,manual){
    const rows=live(p).filter(kind);
    return p.verification[manual]?rows:rows.sort(byPriority);
  }
  const orderedRoads=p=>orderedRows(p,isRoad,'manualRoadOrder');
  const orderedChecklists=p=>orderedRows(p,isChecklist,'manualChecklistOrder');
  function moveRow(id,delta){
    const p=current();
    if(!p||archive||!['road','check'].includes(tab))return;
    const road=tab==='road',kind=road?isRoad:isChecklist;
    const rows=road?orderedRoads(p):orderedChecklists(p);
    const visible=rows.filter(matchesFilter);
    const i=visible.findIndex(x=>x.id===id);
    if(i<0||!visible[i+delta])return;
    const a=rows.indexOf(visible[i]),b=rows.indexOf(visible[i+delta]);
    [rows[a],rows[b]]=[rows[b],rows[a]];
    // Move whole records; keep other categories, archived rows and proof histories intact.
    let index=0;
    const v=p.verification;
    v.rows=v.rows.map(x=>!x.archived&&kind(x)?rows[index++]:x);
    v[road?'manualRoadOrder':'manualChecklistOrder']=true;
    p.updated=Date.now();
    commit(road?'Tappa spostata.':'Scheda spostata.');
    const buttons=[...workspace.querySelectorAll('.pr-move button:enabled')].filter(el=>el.dataset.value===id);
    (buttons.find(el=>el.dataset.action===(delta<0?'pr-up':'pr-down'))||buttons[0])?.focus();
  }
  function line(p,x,detail=true,controls=''){
    const type=x.kind==='test'?'<span class="pr-letter">'+e(x.letter)+'</span>':
      '<span class="pr-icon">'+glyph(({road:'map',lemma:'checklist',calc:'calc',paper:'paper',ref:'book',due:'calendar',meeting:'people',result:'journal'})[x.kind])+'</span>';
    const meta=[x.kind==='lemma'||x.kind==='calc'?names[x.kind]:'',dateText(x),detail?'Priorità '+x.priority.toLowerCase():''].filter(Boolean).join(' · ');
    const list=detail?steps(x):[];
    const extras=list.length?stepList(p,x)+txt(x.condition||x.review,'pr-note'):detail?txt(x.note,'pr-note')+txt(x.needs?'Dipende da '+x.needs:'','pr-note')+
      txt(x.condition?'Ipotesi · '+x.condition:'','pr-note')+txt(x.source,'pr-note')+txt(x.review,'pr-note'):'';
    const info=frag(p.id,x.id);
    return '<article class="pr-item"><div class="pr-entry">'+(controls||type)+'<div class="pr-copy"><button type="button" class="pr-title" data-action="pr-edit" data-value="'+e(info)+'">'+e(x.title)+'</button>'+
      txt(list.length?progress(list):meta,'pr-meta')+extras+(detail&&!list.length&&x.url?external('Apri riferimento',x.url):'')+'</div>'+
      '<button class="pr-state" type="button" data-action="pr-edit" data-value="'+e(info)+'" aria-label="'+e('Stato di '+label(x)+' · '+x.status)+'">'+badgeText(x.archived?'Archiviato':(list.length?'Scheda · ':'')+x.status,color(x))+glyph('chevron')+'</button></div></article>';
  }
  function box(title,inner,right='',cls=''){
    return '<section class="pr-box '+cls+'"><header><h2>'+e(title)+'</h2>'+right+'</header>'+inner+'</section>';
  }
  function results(p){
    const rows=live(p).filter(x=>math(x.kind)).flatMap(x=>steps(x).length&&x.status===proof[0]?steps(x):[x,...steps(x)]);
    return box('Stato delle prove','<div class="pr-totals">'+[
      ['Dimostrato','Dimostrati','ok'],['Condizionale','Condizionali','conditional'],['Lacuna aperta','Lacune aperte','gap'],['Da verificare','Da verificare','neutral']
    ].map(([status,text,theme])=>'<button data-action="pr-filter" data-value="'+status+'"><span class="pr-mark pr-'+theme+'"></span>'+text+'<b>'+rows.filter(x=>x.status===status).length+'</b></button>').join('')+'</div>');
  }
  function overview(p){
    const v=p.verification,rows=live(p),gates=tests(p),pass=gates.filter(verified).length;
    const next=gates.find(x=>!verified(x)),road=orderedRoads(p).filter(x=>x.status!=='Completata');
    const due=rows.filter(x=>['meeting','due'].includes(x.kind)&&!['Completata','Conclusa','Verbalizzata'].includes(x.status)).sort(dateOrder).slice(0,3);
    const left=(gates.length?box('Test di sopravvivenza',gates.map(x=>line(p,x,false)).join(''),
      '<span class="pr-count">'+pass+' / '+gates.length+' verificati</span>','pr-tests'):'')+
      (v.rule?'<div class="pr-rule">'+glyph('shield')+'<div><strong>Regola di lavoro</strong>'+txt(v.rule,'')+'</div></div>':'')+
      (!gates.length||road.length?box('Roadmap',road.slice(0,4).map(x=>line(p,x)).join('')||txt('Nessuna tappa aperta.','pr-empty'),btn('Tutte le tappe','tab','road','ghost')):'')+
      (due.length?box('In agenda',due.map(x=>line(p,x,false)).join('')):'');
    const right=box('Ostacolo decisivo',txt(v.obstacle,'pr-blocker')+(next?'<button class="pr-next" data-action="pr-edit" data-value="'+e(frag(p.id,next.id))+'">Primo test da verificare · '+e(next.letter)+'</button>':'')+
      wrap(badgeText('Priorità '+v.priority.toLowerCase(),v.priority==='Alta'?'priority':'neutral')+btn('Pianifica','plan','','ghost','calendar')),pen('Modifica ostacolo e priorità','settings'),'pr-focus')+results(p);
    return '<div class="pr-grid"><div class="pr-stack">'+left+'</div><div class="pr-stack">'+right+'</div></div>';
  }
  function collection(p){
    const kinds=tab==='road'?['test','road']:tab==='result'?['test','result','lemma','calc']:tab==='check'?['lemma','calc']:[tab];
    let rows=p.verification.rows.filter(x=>kinds.includes(x.kind)&&!!x.archived===archive);
    if(['due','meeting'].includes(tab)) rows.sort((a,b)=>tab==='due'?dateOrder(a,b):dateOrder(b,a));
    else if(tab==='road'&&!archive) rows=[...tests(p),...orderedRoads(p)];
    else if(tab==='check'&&!archive) rows=orderedChecklists(p);
    else if(tab==='road')rows.sort((a,b)=>Number(b.kind==='test')-Number(a.kind==='test')||(a.letter||'').localeCompare(b.letter||'')||byPriority(a,b));
    else rows.sort(byPriority);
    const all=rows.flatMap(steps);
    const shown=rows.filter(matchesFilter);
    const movable=archive?[]:tab==='road'?shown.filter(isRoad):tab==='check'?shown:[];
    const states=[...new Set(kinds.flatMap(k=>stages[k]))];
    const add=tab==='check'?btn('Lemma','add','lemma','primary','plus')+btn('Calcolo','add','calc','secondary','plus'):
      (tab==='road'?btn('Test','add','test','secondary','plus'):'')+btn('Aggiungi '+names[tab].toLowerCase(),'add',tab,'primary','plus');
    return '<section class="pr-box"><header class="pr-tools"><h2>'+tabs[tab]+' <small>'+shown.length+'</small></h2>'+wrap(
      '<select aria-label="Filtra per stato" name="prStatus">'+options([['','Tutti gli stati'],...states],filter)+'</select>'+add)+'</header>'+
      (all.length?'<div class="pr-progress"><strong>'+progress(all)+'</strong><span>Spunta le prove svolte senza appunti. Usa lo stato a destra per registrare la verifica matematica.</span></div>':'')+
      (tab==='result'?txt('Sono inclusi test, lemmi e calcoli. Per ogni prova registra il riferimento e il controllo svolto.','pr-caption'):'')+
      (shown.map(x=>line(p,x,true,movable.includes(x)&&movable.length>1?moveButtons(x,x===movable[0],x===movable.at(-1)):'')).join('')||txt(archive?'Nessuna voce archiviata.':filter?'Nessuna voce con questo stato.':'Nessuna voce in questa sezione.','pr-empty'))+
      '<footer>'+btn(archive?'Torna alle voci attive':'Voci archiviate','archive','','ghost','archive')+'</footer></section>';
  }
  function start(){
    return '<section class="pr-hero">'+diagram()+'<div class="pr-heading"><div class="pr-kicker">'+glyph('compass')+'Quod</div><h1 tabindex="-1">Programma di ricerca</h1><p class="pr-goal">Organizza le prove, le ipotesi e le lacune di ogni progetto.</p></div></section>'+
      '<div class="pr-grid pr-intro">'+box('Il tuo programma',txt('Importa il modello JSON oppure collega un progetto già presente in Quod. Le attività esistenti restano al loro posto.','pr-blocker')+wrap(btn('Importa programma','import','','primary','upload')+btn('Aggiungi progetto','setup','','secondary','plus')))+
      box('Verifica settimanale',txt('Distingui i controlli documentati dalle attività svolte. Ogni settimana puoi esportare le prove verificate, i punti aperti e il prossimo ostacolo.','pr-blocker'))+'</div>';
  }
  function view(){
    const p=current();
    if(!p) return '<div class="pr" lang="it">'+start()+'</div>';
    if(tab==='week') return '<div class="pr" lang="it">'+weekly()+'</div>';
    return '<div class="pr" lang="it">'+hero(p)+'<nav class="pr-tabs" aria-label="Sezioni del progetto">'+Object.entries(tabs).map(([k,name])=>
      '<button data-action="pr-tab" data-value="'+k+'"'+(tab===k?' aria-current="page"':'')+'>'+name+'</button>').join('')+'</nav>'+
      (tab==='home'?overview(p):collection(p))+'</div>';
  }
  const linesHtml=md=>md.split('\n').map(l=>l.startsWith('# ')?'':l.startsWith('## ')?'<h2>'+e(l.slice(3))+'</h2>':l.startsWith('### ')?'<h3>'+e(l.slice(4))+'</h3>':txt(l,'')).join('');
  const weekText=()=>report(scope==='all'?list():[current()],week,today());
  function weekly(){
    return '<div class="pr-report">'+btn('Torna al progetto','tab','home','ghost','folder')+'<h1 tabindex="-1">Riepilogo settimanale</h1>'+
      '<div class="pr-selectors">'+field('Settimana del','prWeek',week,{type:'date',max:today()})+
      select('Ambito','prScope',[['all','Tutti i progetti'],['one',current().title]],scope)+wrap(btn('Copia','copy','','secondary','copy')+btn('Scarica .md','download','','primary','download'))+'</div>'+
      '<article class="pr-box"><header><h2>'+formatted(week)+' – '+formatted(shift(week,6))+'</h2></header><div class="pr-text">'+linesHtml(weekText())+'</div></article></div>';
  }
  function show(title,html){
    dialog(title,'<div class="pr-dialog" lang="it">'+html+'</div>');
    const close=$('.dialog-head [data-action=close]',modal);
    if(close){close.title='Chiudi';close.setAttribute('aria-label','Chiudi');}
    modal.scrollTop=0;
  }
  const editor=(name,body,saveText,key='',extra='')=>form('pr-'+name,body,saveText,extra,key).replace('>Cancel<','>Annulla<');
  function settings(add=false){
    const p=add?null:current(),v=p?.verification;
    const existing=state.projects.filter(q=>!q.verification);
    show(add?'Aggiungi progetto':'Modifica progetto',editor('settings',
      (add&&existing.length?select('Progetto Quod','linked',[['','Nuovo progetto'],...existing.map(q=>[q.id,q.title])]):'')+
      field('Nome del progetto','title',p?.title,{required:true})+area('Obiettivo','outcome',p?.outcome,'',false,2)+
      pair(select('Stato','status',projectStates,p?.status),select('Priorità','priority',priorities,v?.priority))+
      area('Prossimo ostacolo decisivo','obstacle',v?.obstacle,'Quale passaggio va giustificato?',true,2)+
      area('Regola di lavoro','rule',v?.rule,'',false,2)+tick('primary','Programma principale',v?.primary),
      add?'Aggiungi':'Salva modifiche',p?.id));
  }
  function evidence(x){
    return '<div data-pr-proof'+(x.status==='Dimostrato'?'':' hidden')+'>'+
      area('Controllo della prova','review',x.review,'Quali passaggi e ipotesi hai controllato?',false,2)+
      tick('confirmed','Ho controllato la prova e il riferimento per questo enunciato.')+'</div>'+
      '<div data-pr-condition'+(x.status==='Condizionale'?'':' hidden')+'>'+area('Ipotesi ancora necessarie','condition',x.condition,'',false,2)+'</div>';
  }
  function locate(value){
    const [pid,rid]=split(value),p=find('projects',pid);
    const x=p?.verification?.rows.find(row=>row.id===rid);
    if(!p?.verification||(rid&&!x)) err('Voce non disponibile. Riapri il progetto.');
    return {p,x};
  }
  function editRow(p,k,old){
    const x=old||{kind:k,status:stages[k][0],priority:p.verification.priority};
    const key=frag(p.id,x.id||'',k);
    const letter=k==='test'?field('Lettera del test','letter',x.letter,{maxLength:1,required:true}):'';
    const title=field(k==='ref'?'Titolo del riferimento':'Titolo','title',x.title,{maxLength:250,required:true});
    const noteLabels={paper:'Stato editoriale e prossima revisione',ref:'Uso nel progetto',meeting:'Note, decisioni e azioni',due:'Criterio di completamento',road:'Criterio di riuscita',calc:'Calcolo e risultato atteso'};
    const sourceLabels={paper:'Manoscritto canonico o riferimento',ref:'Autori, anno e pubblicazione',meeting:'Partecipanti',due:'Fonte della scadenza'};
    const dateLabels={meeting:'Data della riunione',due:'Data di scadenza',paper:'Data di riferimento'};
    const trail=old?'<details><summary>Cronologia · '+x.history.length+'</summary>'+[...x.history].reverse().map(h=>'<div class="pr-history"><b>'+formatted(h.day)+' · '+(h.baseline?'Stato iniziale':h.snapshot.archived?'Archiviato':e(h.snapshot.status))+'</b>'+txt([h.snapshot.title,h.snapshot.source,h.snapshot.condition,h.snapshot.review].filter(Boolean).join(' · '),'pr-note')+'</div>').join('')+'</details>':'';
    const controls=old&&k!=='test'?btn(x.archived?'Ripristina':'Archivia','toggle',key,'ghost','archive'):'';
    show((old?'Modifica · ':'Aggiungi · ')+names[k].toLowerCase(),editor('entry',
      txt(p.title,'pr-parent')+(letter?pair(old?letter.replace('<input ','<input readonly '):letter,title):title)+
      pair(select('Stato','status',stages[k],x.status),select('Priorità','priority',priorities,x.priority))+
      (dateLabels[k]?field(dateLabels[k],'date',x.date,{type:'date',required:k!=='paper'}):'')+
      area(noteLabels[k]||(k==='test'?'Criterio di verifica':'Enunciato e dettagli'),'note',x.note,'',false,3)+
      (k==='road'||math(k)?field('Dipendenze','needs',x.needs,{maxLength:600}):'')+
      field(sourceLabels[k]||'Fonte o riferimento alla prova','source',x.source,{maxLength:1000,placeholder:math(k)?'Manoscritto, sezione e lemma':'',required:k==='ref'})+
      (math(k)?evidence(x):'')+field('Link facoltativo','url',x.url,{type:'url',maxLength:2000})+trail,
      'Salva',key,controls));
  }
  function openImport(){
    preview=null;
    show('Importa programma',editor('import',
      txt('Scegli il modello JSON di Quod. Prima del salvataggio vedrai quali progetti verranno aggiunti o collegati.','muted')+
      '<label class="field">Modello JSON<input type="file" accept=".json,application/json" name="modelFile"></label>'+
      '<details><summary>Incolla il modello</summary><label class="field">Testo JSON<textarea name="modelText" rows="5" maxlength="500000"></textarea></label></details>',
      'Anteprima'));
  }
  function reviewImport(incoming){
    const plan=mergePlan(state.projects,incoming);
    preview={incoming,base:JSON.stringify(state.projects)};
    const changes=plan.filter(l=>['aggiungi','collega'].includes(l.mode));
    const explanations={presente:'Già presente · invariato',ambiguo:'Più corrispondenze · invariato',collega:'Collega al progetto esistente',aggiungi:'Nuovo progetto'};
    const info=plan.map(({p,mode})=>'<div class="pr-history"><strong>'+e(p.title)+'</strong>'+txt(explanations[mode]+' · '+p.verification.rows.length+' voci','pr-note')+'</div>').join('');
    show('Anteprima del programma',changes.length?editor('confirm',info+
      txt('Le voci entrano come stato iniziale. Nessun risultato viene conteggiato come nuova prova.','muted'),'Importa '+changes.length+(changes.length===1?' progetto':' progetti')):
      info+txt('Nessuna modifica da applicare.','pr-note')+btn('Apri programma','ready','','primary'));
  }
  function navigate(section='home',pid='',status=''){
    if(pid) selected=pid;
    tab=section;filter=status;archive=false;
    go('programma');
    const activeTab=$('.pr-tabs [aria-current]',workspace);
    if(activeTab) activeTab.parentElement.scrollLeft=Math.max(0,activeTab.offsetLeft-activeTab.parentElement.offsetLeft-16);
  }
  function saveEntry(p,x,k,data){
    if(k==='test'){
      data.letter=data.letter.toUpperCase();
      if(x&&x.letter!==data.letter)err('La lettera identifica il test e non può cambiare.');
      if(p.verification.rows.some(y=>y!==x&&y.kind==='test'&&y.letter===data.letter)) err('Lettera già usata per un altro test.');
    }
    const row={...data,kind:k,archived:!!x?.archived,confirmed:data.status==='Dimostrato'&&data.confirmed==='on'};
    if(!row.confirmed) delete row.review;
    if(x&&verified(x)&&verified(row)&&['title','note','needs','source','review','url'].some(k=>(x[k]||'')!==(row[k]||''))&&data.review===x.review)
      err('Il contenuto della prova è cambiato. Aggiorna anche il controllo svolto.');
    if(data.status!=='Condizionale')delete row.condition;
    const saved=record(reconcile(x,row),x,today());
    const rows=p.verification.rows;
    if(x)rows[rows.indexOf(x)]=saved;
    else rows.push(saved);
    p.updated=Date.now();
    closeDialog();
    if(filter&&filter!==saved.status)filter='';
    commit('Voce salvata.');
  }
  async function submitForm(method,target,data){
    if(!method.startsWith('pr-')) return false;
    const key=target.dataset.key;
    if(method==='pr-import'){
      const input=data.modelFile,session=dialogSession;
      if(input?.size>1600000)err('File troppo grande per un modello.');
      const raw=input?.size?await input.text():data.modelText;
      if(session!==dialogSession)return true;
      if(!raw)err('Scegli il file JSON o incolla il modello.');
      reviewImport(parseTemplate(raw,today()));
    }else if(method==='pr-confirm'){
      if(!preview||preview.base!==JSON.stringify(state.projects))err('Il programma è cambiato. Ripeti l’anteprima.');
      let primary=list().some(q=>q.verification.primary),first='';
      for(const {mode,p,match} of mergePlan(state.projects,preview.incoming)){
        if(mode==='presente'||mode==='ambiguo')continue;
        if(primary)p.verification.primary=false;
        if(p.verification.primary)primary=true;
        if(mode==='collega'){
          match.verification=p.verification;
          if(!match.outcome)match.outcome=p.outcome;
          match.updated=Date.now();
        }else state.projects.push(p);
        if(!first||p.verification.primary)first=(match||p).id;
      }
      preview=null;closeDialog();selected=first;tab='home';filter='';archive=false;
      commit('Programma importato. Nessuna prova certificata.');
    }else if(method==='pr-settings'){
      const old=key||data.linked?find('projects',key||data.linked):null;
      if(!data.title||!data.obstacle)err('Indica progetto e ostacolo decisivo.');
      if(state.projects.some(q=>q!==old&&normal(q.title)===normal(data.title)))err('Esiste già un progetto con questo nome.');
      const p=old||{id:id()};
      if(data.primary)for(const q of list())q.verification.primary=false;
      Object.assign(p,{title:data.title,status:data.status,outcome:data.outcome,updated:Date.now(),verification:{version:1,manualRoadOrder:!!p.verification?.manualRoadOrder,manualChecklistOrder:!!p.verification?.manualChecklistOrder,rows:p.verification?.rows||[],
        primary:!!data.primary,priority:data.priority,obstacle:data.obstacle,rule:data.rule}});
      if(!old)state.projects.push(p);
      selected=p.id;
      if(!key){tab='home';filter='';archive=false;}
      closeDialog();commit('Progetto salvato.');
    }else if(method==='pr-step'){
      saveStep(key,data);
    }else if(method==='pr-entry'){
      const {p,x}=locate(key);saveEntry(p,x,split(key)[2],data);
    }
    return true;
  }
  function change(input){
    const el=input.form;
    if(input.name==='prStatus'){filter=input.value;render();}
    if(input.name==='prProject')navigate('home',input.value);
    if(input.name==='prWeek'&&validDay(input.value)&&input.value<=today()){week=startOfWeek(input.value);render();}
    if(input.name==='prScope'){scope=input.value;render();}
    if(input.name==='prDone'){
      const key=input.dataset.key;
      setStep(key,{done:input.checked});
      commit();
      Array.from(document.querySelectorAll('input[name=prDone]')).find(t=>t.dataset.key===key)?.focus({preventScroll:true});
    }
    if(['pr-step','pr-entry'].includes(el?.dataset.form)&&input.name==='status'&&$('[data-pr-proof]',el)){
      $('[data-pr-proof]',el).hidden=input.value!=='Dimostrato';
      $('[data-pr-condition]',el).hidden=input.value!=='Condizionale';
      el.elements.confirmed.checked=false;
    }
    if(el?.dataset.form==='pr-settings'&&input.name==='linked'){
      const p=find('projects',input.value);
      el.elements.title.value=p?.title||'';
      el.elements.outcome.value=p?.outcome||'';
      el.elements.status.value=p?.status||'In progress';
    }
  }
  const actions={
    'pr-up':id=>moveRow(id,-1),
    'pr-down':id=>moveRow(id,1),
    'pr-step':editStep,
    'pr-open':()=>navigate(),
    'pr-project':pid=>navigate('home',pid),
    'pr-tab':k=>navigate(k),
    'pr-filter':status=>navigate('result','',status),
    'pr-settings':()=>settings(),
    'pr-setup':()=>settings(true),
    'pr-plan':()=>quickTaskDialog({project:current().id,title:current().verification.obstacle.slice(0,180)}),
    'pr-add':kind=>editRow(current(),kind),
    'pr-edit':value=>{const {p,x}=locate(value);editRow(p,x.kind,x);},
    'pr-archive':()=>{archive=!archive;filter='';render();},
    'pr-toggle':value=>{
      const {p,x}=locate(value);
      if(x.kind==='test')return;
      const rows=p.verification.rows;
      // Restoring an archived proof always requires a fresh check.
      const copy={...x,archived:!x.archived};
      if(x.archived&&x.steps)copy.steps=x.steps.map(s=>verified(s)?{...s,status:proof[0],confirmed:false,review:''}:s);
      if(x.archived&&verified(x))Object.assign(copy,{status:proof[0],confirmed:false,review:''});
      rows[rows.indexOf(x)]=record(copy,x,today());
      p.updated=Date.now();closeDialog();commit(x.archived?'Voce ripristinata.':'Voce archiviata.');
    },
    'pr-import':openImport,
    'pr-ready':()=>{closeDialog();navigate();},
    'pr-week':()=>{week=startOfWeek();scope='all';navigate('week');},
    'pr-copy':async()=>{try{await navigator.clipboard.writeText(weekText());notify('Riepilogo copiato.');}catch{show('Copia il riepilogo',area('Testo','manual',weekText(),'',false,12));$('textarea',modal).select();}},
    'pr-download':()=>download('Quod-'+week+'.md',weekText(),'text/markdown;charset=utf-8')
  };
  return {navigation,topbar,view,actions,submitForm,change,validate,markdown,parseTemplate,mergePlan,record,report,verified};
})();
