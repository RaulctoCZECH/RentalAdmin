import assert from 'node:assert/strict';
import { generate } from 'otplib';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const base = 'http://127.0.0.1:3010';
assert.equal((await fetch(base+'/audit-harness').then(res => res.json())).protocol,'release-audit-v1');
const chrome = await chromium.launch({ executablePath:process.env.AUDIT_CHROME, args:['--no-sandbox'] });
const admin = await chrome.newContext({ viewport:{width:1440,height:900}});
const page = await admin.newPage();
page.setDefaultTimeout(18000);
const contexts = [admin];
const password = 'Synthetic-roles-test-phrase-91';

async function call(context, method, path, data, expected) {
  const response = await context.request.fetch(base+'/api'+path, {
    method,data,headers:{'idempotency-key':crypto.randomUUID()}
  });
  const body = await response.json();
  if (expected !== undefined) assert.equal(response.status(),expected,method+' '+path+' '+JSON.stringify(body.error));
  return {status:response.status(),data:body.data,error:body.error};
}
const api = (method,path,data,expected) => call(admin,method,path,data,expected);
const button = name => page.getByRole('button',{name,exact:true});
const roleRow = name => page.getByRole('region',{name:'Role',exact:true}).locator('li').filter({hasText:name});
async function assertNoAction(target,pattern) {
  assert.equal(await target.getByRole('button',{name:pattern}).count(),0,pattern.toString());
}
async function newAccount(email,roleId) {
  const {data} = await api('POST','/access/invitations',{email,fullName:email.split('@')[0],roleId},200);
  const c = await chrome.newContext({viewport:{width:390,height:844}});
  contexts.push(c);
  const p = await c.newPage();
  await p.goto(base+'/#pozvanka='+data.token);
  await p.getByLabel('Nové heslo',{exact:true}).fill(password);
  await p.getByLabel('Potvrďte heslo',{exact:true}).fill(password);
  await p.getByRole('button',{name:'Přijmout pozvánku',exact:true}).click();
  await p.getByText('Účet je aktivní. Přihlaste se novým heslem.').waitFor();
  await call(c,'POST','/auth/login',{email,password},200);
  return {c,p};
}
try {
  await page.goto(base+'/audit-login');
  await page.goto(base+'/settings?tab=access');
  await button('Zkopírovat Uživatele').click();
  await page.getByLabel('Název role').fill('Audit GPC');
  await page.getByRole('checkbox',{name:/^Zaúčtovat GPC/}).check();
  for (const name of [/^Stornovat/,/^Vrátit zákaznický kredit/,/^Změnit existující párování/,/^Potvrdit vrácení/]) {
    const item = page.getByRole('checkbox',{name});
    assert.ok(await item.isDisabled());
    assert.ok(!await item.isChecked());
  }
  await button('Uložit roli').click();
  await roleRow('Audit GPC').waitFor();
  const gpc = (await api('GET','/access',undefined,200)).data.roles.find(r=>r.name==='Audit GPC');
  assert.ok(gpc.permissions.includes('gpc.commit'));
  const operator = await newAccount('role-gpc@example.invalid',gpc.id);
  await operator.p.goto(base+'/import');
  const line = Array(123).fill(' ');
  for (const [offset,part] of [[0,'075'],[3,'1234567890123456'],[19,'9876543210000000'],[48,'000000048200'],[60,'2'],[61,'0000000000'],[91,'101126']])
    [...part].forEach((value,i)=>{line[offset+i]=value;});
  await operator.p.locator('input[type=file]').setInputFiles({name:'fixture.gpc',mimeType:'text/plain',buffer:Buffer.from(line.join(''))});
  await operator.p.getByRole('button',{name:/Zaúčtovat výpis/}).click();
  await operator.p.getByRole('heading',{name:'Výpis byl úspěšně zpracován'}).waitFor();
  await call(operator.c,'GET','/access',undefined,403);
  for (const path of ['/finance/payments/AUDIT/cancel','/finance/payments/AUDIT/unpair','/customers/AUDIT/credit/refund'])
    await call(operator.c,'POST',path,{},403);
  await call(operator.c,'PATCH','/rentals/AUDIT/return',{},403);
  console.log('PASS editor GPC, actual isolated commit, and reserved actions');

  await button('Zkopírovat Uživatele').click();
  await page.getByLabel('Název role').fill('Náhled plateb');
  const form = page.getByRole('form',{name:'Editor role'});
  for (const checkbox of await form.getByRole('checkbox').all()) {
    if (!await checkbox.isChecked() || (await checkbox.evaluate(el=>el.parentElement.textContent))?.startsWith('Zobrazit platby a náhled PPD')) continue;
    await checkbox.click();
    const dialog = page.getByRole('alertdialog');
    if (await dialog.count()) await dialog.getByRole('button',{name:'Vypnout práva'}).click();
  }
  await button('Uložit roli').click();
  await roleRow('Náhled plateb').waitFor();
  const readerRole = (await api('GET','/access',undefined,200)).data.roles.find(r=>r.name==='Náhled plateb');
  assert.deepEqual(readerRole.permissions,['payments.read']);
  const reader = await newAccount('role-viewer@example.invalid',readerRole.id);
  await reader.p.goto(base+'/payments');
  await reader.p.getByRole('heading',{name:'Přehled plateb'}).waitFor();
  await assertNoAction(reader.p,/Přijmout hotovost|Přiřadit|Odpárovat|Stornovat/);
  const txs = (await call(reader.c,'GET','/finance/transactions',undefined,200)).data;
  assert.ok(txs.length>=2);
  for (const tx of txs) {
    assert.ok(Object.hasOwn(tx,'amount') && Object.hasOwn(tx,'status'));
    for (const key of ['rawCsvRow','matchSuggestion','pairingReason','suggestedCandidates','payerBankAccounts'])
      assert.ok(!Object.hasOwn(tx,key),key);
    for (const allocation of tx.allocations) {
      assert.ok(!Object.hasOwn(allocation,'note') && !Object.hasOwn(allocation,'rentalId'));
    }
  }
  for (const path of ['/customers','/equipment','/rentals','/finance/schedules','/finance/allocations','/settings','/access','/access/audit'])
    await call(reader.c,'GET',path,undefined,403);
  for (const path of ['/bank/parse','/bank/commit','/finance/cash-payments','/finance/payments/AUDIT/pair','/finance/payments/AUDIT/cancel','/customers/AUDIT/credit/refund'])
    await call(reader.c,'POST',path,{},403);
  const cash = txs.find(tx=>tx.paymentType==='cash');
  assert.ok(cash.receiptSnapshot?.providerDetails?.companyName);
  await api('PUT','/settings',{companyName:'Nový syntetický vystavitel',address:'Nová testovací adresa'},200);
  await api('POST','/auth/profile',{fullName:'Nové syntetické jméno obsluhy'},200);
  await api('POST','/finance/payments/'+cash.id+'/cancel',{},400);
  await reader.p.reload();
  await reader.p.getByRole('heading',{name:'Přehled plateb'}).waitFor();

  await reader.p.getByRole('searchbox',{name:/Hledat platbu/}).fill(cash.receiptNumber);
  await reader.p.locator('main .list-record-link').filter({visible:true}).first().click();
  await reader.p.getByRole('button',{name:'Náhled PPD'}).click();
  await reader.p.locator('#printable-receipt-card').waitFor();
  assert.match(await reader.p.locator('#printable-receipt-card').innerText(),new RegExp(cash.receiptNumber));
  await assertNoAction(reader.p,/Tisk|Uložit PDF/);
  const receiptBody = await reader.p.locator('#printable-receipt-card').innerText();
  assert.ok(receiptBody.includes(cash.receiptSnapshot.providerDetails.companyName));
  assert.ok(receiptBody.includes(cash.receiptSnapshot.cashierName));
  assert.ok(!receiptBody.includes('Nový syntetický vystavitel') && !receiptBody.includes('Nové syntetické jméno obsluhy'));

  await reader.p.goto(base+'/settings?tab=access');
  await reader.p.getByRole('alert').filter({hasText:'K této části nemáte oprávnění'}).waitFor();
  console.log('PASS viewer projection, GET/write restrictions, available actions and PPD preview');

  const setup = (await call(operator.c,'POST','/auth/2fa/setup',{password},200)).data;
  const recovery = (await call(operator.c,'POST','/auth/2fa/enable',{code:await generate({secret:setup.secret})},200)).data.recoveryCodes;
  const second = await chrome.newContext(); contexts.push(second);
  const operatorLogin = context => call(context,'POST','/auth/login',{email:'role-gpc@example.invalid',password},200);
  const challenge = (await operatorLogin(second)).data;
  await call(second,'POST','/auth/2fa/verify',{tempToken:challenge.tempToken,code:recovery[0]},200);
  const pending = (await operatorLogin(second)).data;
  await roleRow('Audit GPC').getByRole('button',{name:'Upravit roli'}).click();
  await page.getByRole('checkbox',{name:/^Zaúčtovat GPC/}).uncheck();
  await button('Uložit roli').click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Uložit práva'}).click();
  await page.getByRole('status').filter({hasText:'Role byla uložena.'}).waitFor();
  await call(operator.c,'GET','/auth/me',undefined,401);
  await call(second,'GET','/auth/me',undefined,401);
  await call(second,'POST','/auth/2fa/verify',{tempToken:pending.tempToken,code:recovery[1]},401);
  const freshChallenge = (await operatorLogin(second)).data;
  const newLogin = await call(second,'POST','/auth/2fa/verify',{tempToken:freshChallenge.tempToken,code:recovery[1]},200);
  assert.ok(!newLogin.data.user.permissions.includes('gpc.commit'));
  console.log('PASS role edit revokes both sessions and pending 2FA; fresh login has new rights');

  await roleRow('Náhled plateb').getByRole('button',{name:'Smazat roli'}).click();
  await page.getByRole('heading',{name:'Přeřadit účty před smazáním role'}).waitFor();
  await api('DELETE','/access/roles/'+readerRole.id,undefined,409);
  await page.getByLabel('Role účtu role-viewer@example.invalid').selectOption('user');
  await button('Přeřadit účet').click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Potvrdit přeřazení'}).click();
  await page.getByText(/Všechny účty byly přeřazeny/).waitFor();
  await call(reader.c,'GET','/auth/me',undefined,401);
  await roleRow('Náhled plateb').getByRole('button',{name:'Smazat roli'}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Smazat roli'}).click();
  await roleRow('Náhled plateb').waitFor({state:'hidden'});
  console.log('PASS role deletion blocked until accounts reassigned and reassignment revokes session');

  const legacy = (await api('GET','/access',undefined,200)).data.accounts.find(a=>a.email==='legacy-cashier@example.invalid');
  assert.ok(legacy && legacy.state==='inactive' && legacy.roleId===null);
  const legacyContext = await chrome.newContext(); contexts.push(legacyContext);
  await call(legacyContext,'POST','/auth/login',{email:legacy.email,password},403);
  await api('POST','/access/invitations',{fullName:legacy.fullName,email:legacy.email,roleId:'admin'},409);
  const legacySession = await newAccount(legacy.email,'user');
  assert.equal((await call(legacySession.c,'GET','/auth/me',undefined,200)).data.user.id,legacy.id);
  await api('PATCH','/access/accounts/'+legacy.id,{roleId:'user',deactivate:true},200);
  await call(legacySession.c,'GET','/auth/me',undefined,401);
  await call(legacySession.c,'POST','/auth/login',{email:legacy.email,password},403);
  console.log('PASS historical cashier inactive, same identity via invitation, deactivation revokes access');

  const other = await newAccount('roles-second-admin@example.invalid','admin');
  const self = (await api('GET','/auth/me',undefined,200)).data.user.id;
  const otherId = (await call(other.c,'GET','/auth/me',undefined,200)).data.user.id;
  const result = await Promise.all([
    api('PATCH','/access/accounts/'+self,{roleId:'user'}),
    call(other.c,'PATCH','/access/accounts/'+otherId,{roleId:'admin',deactivate:true}),
  ]);
  assert.deepEqual(result.map(r=>r.status).sort(),[200,409]);
  const remaining = result[0].status===409 ? admin : other.c;
  const directory = (await call(remaining,'GET','/access',undefined,200)).data;
  assert.equal(directory.accounts.filter(a=>a.roleId==='admin'&&a.state==='active').length,1);
  const audit = (await call(remaining,'GET','/access/audit',undefined,200)).data;
  for (const action of ['ROLE_NEW','ROLE_EDIT','ROLE_DROP','ASSIGN']) assert.ok(audit.some(e=>e.action===action));
  assert.ok(audit.find(e=>e.action==='ROLE_EDIT').after.affected.length>0);
  console.log('PASS concurrent last Admin safeguard and audited context');
} finally {
  await Promise.all(contexts.map(context => context.close()));
  await chrome.close();
}
