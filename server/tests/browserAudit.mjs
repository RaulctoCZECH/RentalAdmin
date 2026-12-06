/** Opt-in DEV acceptance tests. Never point this at production.
 * PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs AUDIT_STORAGE_STATE=/private/state.json
 * AUDIT_ALLOW_DEV_WRITES=1 node server/tests/browserAudit.mjs
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base=process.env.AUDIT_BASE_URL || 'https://pay.raulcto.dev';
assert.equal(process.env.AUDIT_ALLOW_DEV_WRITES,'1','Explicit DEV opt-in is required');
assert.ok(['pay.raulcto.dev','localhost','127.0.0.1'].includes(new URL(base).hostname));
const evidence=new URL('../../docs/audit-evidence/',import.meta.url).pathname;
mkdirSync(evidence,{recursive:true});
const run=`QA-RECHECK-${new Date().toISOString().replace(/[^0-9]/g,'').slice(0,14)}`;
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const context=await browser.newContext({storageState:process.env.AUDIT_STORAGE_STATE,viewport:{width:1440,height:1100},locale:'en-US'});
let page=await context.newPage(); page.setDefaultTimeout(12000);
const results=[];const errors=[];const dataLeft=[];
page.on('pageerror',e=>errors.push(e.message));
const api=async(method,path,data,expected=200)=>{
 const r=await context.request.fetch(base+'/api'+path,{method,data,headers:{'idempotency-key':crypto.randomUUID()}});
 const body=await r.json();assert.equal(r.status(),expected,`${method} ${path}: ${JSON.stringify(body)}`);return body.data??body;
};
const openCustomer=async(id='CUST-012')=>{await page.goto(base+'/customers/'+id);await page.getByRole('button',{name:'Upravit údaje',exact:true}).waitFor();};
const screenshot=async(name)=>page.screenshot({path:evidence+name+'.png',fullPage:true,timeout:30000});
const scenario=async(name,fn)=>{if(process.env.AUDIT_SCENARIO && !name.includes(process.env.AUDIT_SCENARIO))return;await page.close();page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));try{await fn();results.push({name,status:'PASS'});console.log('PASS',name);}catch(e){results.push({name,status:'FAIL',error:e.message});console.log('FAIL',name,e.stack); await screenshot(name.replace(/[^a-z0-9]/gi,'_')+'-failure');}finally{writeFileSync(evidence+'browser-results.json',JSON.stringify({base,run,results,errors,dataLeft},null,2));}};
try {
 const fixture=await api('GET','/customers/CUST-012');assert.match(fixture.note,/Syntetick/);
 await scenario('B06 U01 customer dirty a11y save failure and success',async()=>{
  await openCustomer();await page.getByRole('button',{name:'Upravit údaje',exact:true}).click();
  let dialog=page.getByRole('dialog');await dialog.waitFor();
  for(const name of ['Jméno','Příjmení','Telefon','E-mail','Adresa','Zákazníkem od','Číslo účtu','Kód banky','Majitel účtu','Interní poznámka']) assert.equal(await dialog.getByLabel(name,{exact:false}).count(),1,name);
  const inaccessible=await dialog.locator('input:not([type=hidden]),select:not([hidden]),textarea,button[role=combobox]').evaluateAll(els=>els.filter(el=>!el.id||(!el.labels?.length&&!el.getAttribute('aria-label'))).map(el=>el.outerHTML));assert.deepEqual(inaccessible,[]);
  const original=await dialog.getByLabel('Jméno',{exact:false}).inputValue();
  await dialog.getByLabel('Jméno',{exact:false}).fill('temporary');await dialog.getByLabel('Jméno',{exact:false}).fill(original);
  await dialog.getByRole('button',{name:'Zrušit',exact:true}).click();assert.equal(await page.getByRole('alertdialog').count(),0);assert.equal(await page.getByRole('dialog').count(),0);
  await page.getByRole('button',{name:'Upravit údaje',exact:true}).click();dialog=page.getByRole('dialog');
  await dialog.getByLabel('Interní poznámka').fill('UNSAVED');await dialog.getByRole('button',{name:'Zrušit',exact:true}).click();await page.getByRole('alertdialog').waitFor();
  await page.getByRole('button',{name:'Pokračovat v úpravách'}).click();assert.equal(await dialog.getByLabel('Interní poznámka').inputValue(),'UNSAVED');
  await page.route('**/api/customers/CUST-012',route=>route.request().method()==='PUT'?route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'QA simulovaná chyba ukládání'})}):route.continue());
  await dialog.getByRole('button',{name:'Uložit změny',exact:true}).click();await dialog.getByRole('alert').waitFor();assert.equal(await dialog.getByLabel('Interní poznámka').inputValue(),'UNSAVED');
  await screenshot('customer-failed-save');await page.unroute('**/api/customers/CUST-012');
  await dialog.getByRole('button',{name:'Zrušit',exact:true}).click();await page.getByRole('button',{name:'Zahodit změny',exact:true}).click();
  await page.goto(base+'/customers');await page.getByRole('button',{name:/Přidat zákazníka|Nový zákazník/}).click();dialog=page.getByRole('dialog');
  await dialog.getByLabel('Jméno',{exact:false}).fill(run);await dialog.getByLabel('Příjmení',{exact:false}).fill('Syntetický');await dialog.getByLabel('Telefon',{exact:false}).fill('+420000000000');await dialog.getByLabel('Interní poznámka').fill('Syntetická DEV regresní data, bez reálných peněz.');
  await dialog.getByRole('button',{name:'Vytvořit zákazníka'}).click();await page.waitForURL(/\/customers\/CUST-/);assert.equal(await page.getByRole('alertdialog').count(),0);assert.equal(await page.getByRole('dialog').count(),0);
  const id=page.url().split('/').pop();dataLeft.push({customerId:id,name:run,archived:true});await screenshot('customer-saved-no-dirty');await api('PATCH',`/customers/${id}/archive`,{});
 });
 await scenario('B04 bank remove reload add edit remove keeps other accounts',async()=>{
  await openCustomer();let current=await api('GET','/customers/CUST-012');
  if(current.bankAccount==='19-2000145399/0800'){
   await page.getByTitle('Odebrat účet z párování').first().click();await page.getByRole('button',{name:'Odebrat účet',exact:true}).click();await page.waitForTimeout(500);
   await page.reload();await page.getByRole('button',{name:'Upravit údaje',exact:true}).waitFor();assert.equal(await page.getByText('19-2000145399',{exact:true}).count(),0);
  }
  for(const a of current.bankAccounts.filter(a=>['19-2000145399/0800','19-2000145398/0800'].includes(a.account)))await api('DELETE',`/customers/CUST-012/accounts/${a.id}`);
  const keep=await api('POST','/customers/CUST-012/accounts',{account:'999000111',bankCode:'0100',note:run+' KEEP'},201);
  const added=await api('POST','/customers/CUST-012/accounts',{account:'19-2000145399',bankCode:'0800',note:run},201);
  await api('PATCH',`/customers/CUST-012/accounts/${added.id}`,{account:'19-2000145398',bankCode:'0800',note:run+' edited'});
  await api('DELETE',`/customers/CUST-012/accounts/${added.id}`);current=await api('GET','/customers/CUST-012');assert.ok(current.bankAccounts.some(a=>a.id===keep.id));assert.ok(!current.bankAccount);assert.ok(!current.bankAccounts.some(a=>a.account.includes('200014539')));
  await page.reload();await page.getByRole('button',{name:'Upravit údaje',exact:true}).waitFor();assert.equal(await page.getByText('19-2000145398',{exact:true}).count(),0);await screenshot('bank-removed-other-preserved');
  await api('DELETE',`/customers/CUST-012/accounts/${keep.id}`);await page.reload();await page.getByRole('button',{name:'Upravit údaje',exact:true}).waitFor();
  await page.getByRole('button',{name:'+ Přidat účet',exact:true}).click();await page.getByPlaceholder('123456789',{exact:true}).fill('invalid');await page.getByPlaceholder('0100',{exact:true}).fill('12');
  const form=page.locator('form').filter({has:page.getByPlaceholder('123456789',{exact:true})});await form.getByRole('button',{name:'Přidat',exact:true}).click();await page.getByText(/Neplatné číslo|Zadejte.*účet|Číslo účtu|kód banky/).first().waitFor();assert.equal(await form.evaluate(el=>el.noValidate),true);await screenshot('bank-czech-validation');
  await page.getByPlaceholder('123456789',{exact:true}).fill('19-2000145399');await page.getByPlaceholder('0100',{exact:true}).fill('0800');await form.getByRole('button',{name:'Přidat',exact:true}).click();await form.waitFor({state:'hidden'});
  await page.getByTitle('Upravit účet',{exact:true}).click();await page.getByPlaceholder('123456789',{exact:true}).fill('19-2000145398');await page.getByRole('button',{name:'Uložit',exact:true}).click();await form.waitFor({state:'hidden'});
  await page.getByTitle('Odebrat účet z párování').click();await page.getByRole('button',{name:'Odebrat účet',exact:true}).click();await page.waitForTimeout(400);await page.reload();await page.getByRole('button',{name:'Upravit údaje',exact:true}).waitFor();assert.equal(await page.getByText('19-2000145398',{exact:true}).count(),0);
 });
 await scenario('storno excluded cash 620 stale selection blocked and PPD reversal history print',async()=>{
  await openCustomer();let schedules=await api('GET','/finance/schedules');const cancelled=schedules.find(s=>s.customerId==='CUST-012'&&s.status==='cancelled');const active=schedules.find(s=>s.customerId==='CUST-012'&&s.status!=='cancelled');
  const stale=await context.request.post(base+'/api/finance/cash-payments',{headers:{'idempotency-key':crypto.randomUUID()},data:{customerId:'CUST-012',items:[{scheduleId:cancelled.id,amount:'3100'}],paymentDate:'2026-10-04',receiptNumber:run+'-INVALID'}});assert.ok(stale.status()>=400);assert.match(await stale.text(),/Stornovaný předpis nelze uhradit/);
  await page.getByRole('button',{name:'Přijmout hotovost',exact:true}).click();let dialog=page.getByRole('dialog');const text=await dialog.innerText();assert.match(text,/620 Kč/);assert.doesNotMatch(text,/3\s?100/);await screenshot('cash-only-active-620');
  await dialog.getByLabel('Číslo pokladního dokladu (PPD)',{exact:true}).fill(run+'-PPD');await dialog.getByPlaceholder('např. Úhrada nájmu v hotovosti na provozovně').fill(run+' syntetická hotovost, bez reálných peněz');
  await dialog.getByRole('button',{name:'Zaevidovat platbu & vystavit PPD'}).click();await page.waitForTimeout(1200);assert.equal(await page.getByRole('alertdialog').count(),0);assert.equal(await page.getByRole('dialog').count(),0);
  const txs=await api('GET','/finance/transactions');const tx=txs.find(t=>t.receiptNumber===run+'-PPD');assert.ok(tx);dataLeft.push({paymentId:tx.id,receipt:tx.receiptNumber,target:'cancelled'});
  await api('POST',`/finance/payments/${tx.id}/cancel`,{cancelledBy:run});
  const reversed=(await api('GET','/finance/transactions')).find(t=>t.id===tx.id);assert.equal(reversed.status,'cancelled');assert.equal(reversed.allocations.length,1);assert.equal(reversed.allocations[0].paymentScheduleId,active.id);assert.ok(reversed.allocations[0].deviceId);
  assert.equal((await api('GET','/finance/allocations')).some(a=>a.bankTransactionId===tx.id),false);
  const restored=(await api('GET','/finance/schedules')).find(s=>s.id===active.id);assert.equal(Number(restored.remainingAmount),620);
  await page.reload();await page.getByRole('button',{name:'Upravit údaje',exact:true}).waitFor();await page.getByText(/Bankovní úhrady & pohyby/).click();
  await page.getByRole('button',{name:run+'-PPD',exact:true}).waitFor();assert.match(await page.locator('body').innerText(),/Celkem zaúčtováno:\s*0 Kč/);await screenshot('cancelled-ppd-history');
  await page.getByRole('button',{name:run+'-PPD',exact:true}).click();dialog=page.getByRole('dialog');await dialog.waitFor();const receipt=await page.locator('#printable-receipt-card').innerText();assert.match(receipt,/STORNOVÁNO/);assert.match(receipt,/QA-VERIFY-20261004 Poměrné/);assert.doesNotMatch(receipt,/undefined|Originál dokladu/i);await screenshot('cancelled-receipt');
  await dialog.getByRole('button',{name:'Uložit PDF',exact:true}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll('iframe')].some(f=>f.contentDocument?.body.textContent.includes('STORNOVÁNO')));
  const printHtml=await page.locator('iframe').last().evaluate(f=>f.contentDocument.documentElement.outerHTML);
  assert.match(printHtml,/STORNOVÁNO/);assert.doesNotMatch(printHtml,/ORIGINÁL DOKLADU|CELKEM PŘIJATO/i);
  const printPage=await context.newPage();await printPage.setContent(printHtml);await printPage.pdf({path:evidence+'cancelled-receipt.pdf',format:'A4',printBackground:true});await printPage.close();
 });
 await scenario('B11 filtered badge and ROUTING device F5 direct URL Back',async()=>{
  await openCustomer('CUST-004');await page.getByRole('button',{name:/^Neuhrazené \(/}).click();const count=Number((await page.getByRole('button',{name:/^Neuhrazené \(/}).innerText()).match(/\((\d+)\)/)[1]);assert.equal(count,9);await screenshot('filtered-count-nine');
  await openCustomer();await page.getByRole('button',{name:/Ukončené pronájmy/}).click();await page.getByText('15. 9. 2026 — 20. 9. 2026',{exact:true}).waitFor();const equipment=page.getByRole('row').filter({hasText:'15. 9. 2026 — 20. 9. 2026'});await equipment.click();await page.waitForURL(/\/devices\/[^/]+$/);const url=page.url();await page.reload();await page.getByText('EQ-0023',{exact:false}).first().waitFor();assert.equal(page.url(),url);await screenshot('device-stable-url');await page.goBack();await page.waitForURL(/\/customers\/CUST-012$/);await page.getByRole('button',{name:'Upravit údaje',exact:true}).waitFor();
  const before=await page.evaluate(()=>history.length);await page.getByRole('button',{name:'Upravit údaje',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Zrušit',exact:true}).click();assert.equal(await page.evaluate(()=>history.length),before);
 });

 await scenario('B01 termination warning matches 620 settlement and future cancellation',async()=>{
  const customer=await api('POST','/customers',{name:run+' Termination',firstName:run,lastName:'Termination',phone:'+420000000000',note:'Syntetická DEV data pro regresi ukončení.'},201);
  const equipment=await api('POST','/equipment',{name:run+' Device',type:'QA regresní test',monthlyPrice:'3100',initialRental:{customerId:customer.id,monthlyPrice:'3100',startDate:'2026-09-15'}},201);
  dataLeft.push({customerId:customer.id,equipmentId:equipment.id,rentalId:equipment.initialRental.rental.id,reason:'termination regression',expectedDebt:620});
  await page.goto(base+'/devices/'+equipment.id);await page.getByRole('button',{name:'Ukončit pronájem (na sklad)',exact:true}).click();const dialog=page.getByRole('dialog');
  await dialog.getByPlaceholder('DD. MM. YYYY').fill('20. 09. 2026');await dialog.getByText('Poměrná část',{exact:true}).click();
  const preview=await dialog.innerText();assert.match(preview,/620 Kč/);assert.match(preview,/6\/30/);assert.doesNotMatch(preview,/Další neuhrazené|další neuhrazené|3\s?100 Kč \(/);await screenshot('termination-preview-620');
  await dialog.getByRole('button',{name:'Potvrdit ukončení a převést na sklad'}).click();await dialog.waitFor({state:'hidden'});assert.equal(await page.getByRole('alertdialog').count(),0);
  const schedules=(await api('GET','/finance/schedules')).filter(s=>s.rentalId===equipment.initialRental.rental.id);assert.equal(Number(schedules.find(s=>s.period==='2026-09').scheduledAmount),620);assert.ok(schedules.filter(s=>s.period>'2026-09').every(s=>s.status==='cancelled'));
  assert.equal((await api('GET','/equipment/'+equipment.id)).status,'available');await screenshot('termination-result-stock');
  // A new separate rental on the same physical device stays a separate history entry.
  const second=await api('POST','/rentals',{customerId:customer.id,equipmentId:equipment.id,monthlyPrice:'3100',startDate:'2026-10-01'},201);
  const secondId=second.rental?.id||second.id;assert.notEqual(secondId,equipment.initialRental.rental.id);
  await api('PATCH',`/rentals/${secondId}/return`,{returnedAt:'2026-10-02',settlementMode:'none'});
  dataLeft.push({rentalId:secondId,reason:'separate repeat rental, waived'});
 });
 await scenario('U07 upload UI and API reject DOCX and above 10 MB',async()=>{
  await openCustomer();await page.getByRole('button',{name:'Správa dokumentů',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.waitFor();
  assert.doesNotMatch(await dialog.innerText(),/DOCX|DOC\b/);const input=dialog.locator('input[type=file]');assert.doesNotMatch(await input.getAttribute('accept'),/\.doc/);
  await input.setInputFiles({name:'QA.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:Buffer.from('QA')});await dialog.getByText(/Povoleny jsou PDF a obrázky/).waitFor();
  await input.setInputFiles({name:'QA-too-large.pdf',mimeType:'application/pdf',buffer:Buffer.alloc(10*1024*1024+1)});await dialog.getByText(/nejvýše 10 MB/).waitFor();await screenshot('upload-policy-10mb');
  for(const payload of [{fileName:'QA.docx',fileUrl:'data:application/pdf;base64,JVBERi0='},{fileName:'QA.pdf',fileUrl:'data:application/pdf;base64,JVBERi0=',fileSizeBytes:10*1024*1024+1}]){
   const r=await context.request.post(base+'/api/documents',{data:{customerId:'CUST-012',...payload},headers:{'idempotency-key':crypto.randomUUID()}});assert.equal(r.status(),400);
  }
 });
 await scenario('contrast small secondary text and placeholders WCAG AA',async()=>{
  await openCustomer();await page.getByRole('button',{name:'Upravit údaje',exact:true}).click();const dialog=page.getByRole('dialog');
  const measured=await dialog.evaluate(root=>{
   const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d');
   const rgb=s=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=s;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3);};
   const lum=c=>c.map(x=>{x/=255;return x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4;}).reduce((v,x,i)=>v+x*[0.2126,0.7152,0.0722][i],0);
   const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
   const background=el=>{while(el){const v=getComputedStyle(el).backgroundColor;if(v!=='rgba(0, 0, 0, 0)'&&v!=='transparent')return rgb(v);el=el.parentElement;}return [255,255,255];};
   return [...root.querySelectorAll('.text-slate-400,.text-slate-500,input[placeholder],textarea[placeholder]')].filter(el=>el.getBoundingClientRect().height>0).map(el=>{const pseudo=el.matches('input,textarea')?'::placeholder':null;const fg=rgb(getComputedStyle(el,pseudo).color);const bg=background(el);return {text:el.getAttribute('placeholder')||el.textContent.trim().slice(0,80),foreground:fg,background:bg,ratio:ratio(fg,bg)};});
  });
  assert.ok(measured.length>0);assert.ok(measured.every(x=>x.ratio>=4.5),JSON.stringify(measured));writeFileSync(evidence+'contrast.json',JSON.stringify(measured,null,2));
  writeFileSync(evidence+'customer-accessibility.txt',await dialog.ariaSnapshot());await screenshot('customer-accessible-labels');
 });
} finally {await browser.close();writeFileSync(evidence+'browser-results.json',JSON.stringify({base,run,results,errors,dataLeft},null,2));}
if(results.some(r=>r.status==='FAIL')||errors.length)process.exitCode=1;
