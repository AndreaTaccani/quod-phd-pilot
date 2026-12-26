import assert from 'node:assert/strict';

export async function checkProgramme(browser,origin){
  const context=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
  try{
    const page=await context.newPage();
    page.setDefaultTimeout(9000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const button=name=>page.getByRole('button',{name,exact:true});
    const tap=name=>button(name).click();
    const modal=page.getByRole('dialog');
    const template={format:'quod-programme-1',projects:['Studio 1','Studio 2'].map((title,i)=>({
      title,outcome:'Obiettivo',priority:'Alta',obstacle:'Controllo',primary:!i,
      rows:i?[]:[{title:'Primo controllo',letter:'A',kind:'test',status:'Da verificare',priority:'Alta'}]
    }))};
    await page.goto(origin+'/app.html?view=programma');
    await tap('Importa programma');
    await modal.locator('input[type=file]').setInputFiles({name:'template.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(template))});
    await tap('Anteprima');
    await tap('Importa 2 progetti');
    await tap('Primo controllo');
    await modal.getByLabel('Stato',{exact:true}).selectOption('Dimostrato');
    await tap('Salva');
    await modal.getByText(/Indica la fonte/).waitFor();
    await modal.getByLabel('Fonte o riferimento alla prova').fill('Appunti, §2');
    await modal.getByLabel('Controllo della prova').fill('Verificati i passaggi 1 e 2');
    await modal.getByRole('checkbox').check();
    await tap('Salva');
    await page.getByText('1 / 1 verificati').waitFor();
    await page.reload();
    await page.getByText('1 / 1 verificati').waitFor();
    await tap('Riepilogo settimanale');
    await page.getByRole('heading',{name:'Verifiche documentate nella settimana'}).waitFor();
    await tap('Torna al progetto');
    await tap('Primo controllo');
    await modal.getByLabel('Stato',{exact:true}).selectOption('Lacuna aperta');
    await tap('Salva');
    await page.getByText('0 / 1 verificati').waitFor();
    await tap('Riepilogo settimanale');
    await page.getByRole('heading',{name:'Verifiche ritirate o superate'}).waitFor();
    await tap('Torna al progetto');
    await tap('Studio 2');
    assert.equal(await button('Primo controllo').count(),0);
    await tap('Studio 1');
    await tap('Checklist');
    await tap('Lemma');
    await modal.getByLabel('Titolo',{exact:true}).fill('Gruppo');
    await modal.getByLabel('Enunciato e dettagli').fill('☐ Alfa\n☐ Beta\n☐ Gamma');
    await tap('Salva');
    const box=n=>page.getByRole('checkbox',{name:'Svolta · Gruppo · prova '+n});
    await box(2).check();
    await tap('Stato · Gruppo · prova 1 · Da verificare');
    await modal.getByLabel('Stato',{exact:true}).selectOption('Condizionale');
    await modal.getByLabel('Ipotesi ancora necessarie').fill('Ipotesi H');
    await tap('Salva');
    await page.reload();
    await tap('Checklist');
    await button('Stato · Gruppo · prova 1 · Condizionale').waitFor();
    assert.equal(await box(1).isChecked(),false);
    assert.equal(await box(2).isChecked(),true);
    await page.getByLabel('Filtra per stato').selectOption('Condizionale');
    assert.equal(await page.getByRole('checkbox',{name:/Svolta · Gruppo/}).count(),1);
    await page.getByLabel('Filtra per stato').selectOption('');
    // The group is a separate mathematical claim; withdrawing it must not hide its history.
    await tap('Gruppo');
    await modal.getByLabel('Stato',{exact:true}).selectOption('Dimostrato');
    await modal.getByLabel('Fonte o riferimento alla prova').fill('Fonte del gruppo');
    await modal.getByLabel('Controllo della prova').fill('Verificati tutti i passaggi del gruppo');
    await modal.getByRole('checkbox').check();
    await tap('Salva');
    await tap('Riepilogo settimanale');
    await page.getByText(/Gruppo — Fonte del gruppo/).waitFor();
    await tap('Torna al progetto');
    await tap('Checklist');
    await tap('Gruppo');
    await modal.getByLabel('Stato',{exact:true}).selectOption('Da verificare');
    await tap('Salva');
    await tap('Riepilogo settimanale');
    const report=page.locator('.pr-report .pr-text');
    await report.getByText('− Gruppo · Da verificare',{exact:true}).waitFor();
    await report.getByText('− Lemma · Gruppo · Gamma',{exact:true}).waitFor();
    assert.equal(await report.getByText('− Lemma · Gruppo',{exact:true}).count(),0);
    assert.equal(await report.getByText(/Gruppo — Fonte del gruppo/).count(),0);
    await tap('Torna al progetto');
    await tap('Checklist');
    await tap('Calcolo');
    await modal.getByLabel('Titolo',{exact:true}).fill('Calcolo aggiuntivo');
    await tap('Salva');
    const cardTitles=()=>page.locator('.pr-item .pr-title').allTextContents();
    const beforeOrder=await cardTitles();
    assert.equal(beforeOrder.length,2);
    await tap('Sposta giù · '+beforeOrder[0]);
    assert.deepEqual(await cardTitles(),[beforeOrder[1],beforeOrder[0]]);
    await page.reload();
    await tap('Checklist');
    assert.deepEqual(await cardTitles(),[beforeOrder[1],beforeOrder[0]]);
    assert.equal(await box(2).isChecked(),true);
    await button('Stato · Gruppo · prova 1 · Condizionale').waitFor();
    await tap('Sposta su · '+beforeOrder[0]);
    assert.deepEqual(await cardTitles(),beforeOrder);
    await page.setViewportSize({width:375,height:812});
    for(const section of ['Panoramica','Roadmap','Risultati','Manoscritti','Checklist','Bibliografia','Scadenze','Riunioni','Riepilogo settimanale']){
      await tap(section);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile overflow in '+section);
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
}
