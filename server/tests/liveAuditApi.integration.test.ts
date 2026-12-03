import { fixtureSession } from './authFixture.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';

test('independent audit regressions: legacy accounts, stale storno, receipt history, overpayment and document policy', {skip:process.env.AUDIT_INTEGRATION!=='1'},async()=>{
 assert.match(new URL(process.env.DATABASE_URL!).pathname,/^\/audit_/);
 const {buildApp}=await import('../src/index.js');
 const {db,closeDatabase}=await import('../src/db/index.js');
 const {sql}=await import('drizzle-orm');
 const app=await buildApp();await app.ready();
 const token=await fixtureSession(app);
 const call=(method:'GET'|'POST'|'PUT'|'PATCH'|'DELETE',url:string,payload?:unknown)=>app.inject({method,url,payload:payload as object,cookies:{sessionId:token},headers:{'idempotency-key':randomUUID()}});
 const customerId=`QA-${randomUUID()}`;
 try{
  const customer=await call('POST','/api/customers',{id:customerId,name:'QA audit',phone:'+420000000000',variableSymbol:'123456',bankAccount:'19-2000145399/0800',bankAccounts:[{account:'19-2000145399/0800'},{account:'123456789/0100'}]});
  assert.equal(customer.statusCode,201,customer.body);
  let accounts=customer.json().data.bankAccounts;const target=accounts.find((a:{account:string})=>a.account==='19-2000145399/0800');const keep=accounts.find((a:{account:string})=>a.account==='123456789/0100');
  assert.equal((await call('PATCH',`/api/customers/${customerId}/accounts/${target.id}`,{account:'19-2000145398',bankCode:'0800',note:'QA'})).statusCode,200);
  let current=(await call('GET',`/api/customers/${customerId}`)).json().data;assert.equal(current.bankAccount,'19-2000145398/0800');
  assert.equal((await call('DELETE',`/api/customers/${customerId}/accounts/${target.id}`)).statusCode,200);
  current=(await call('GET',`/api/customers/${customerId}`)).json().data;assert.equal(current.bankAccount,null);assert.deepEqual(current.bankAccounts.map((a:{id:string})=>a.id),[keep.id]);
  const added=await call('POST',`/api/customers/${customerId}/accounts`,{account:'19-2000145399',bankCode:'0800',note:'QA'});assert.equal(added.statusCode,201,added.body);
  assert.equal((await call('DELETE',`/api/customers/${customerId}/accounts/${added.json().data.id}`)).statusCode,200);
  await call('PUT',`/api/customers/${customerId}`,{bankAccounts:[]});current=(await call('GET',`/api/customers/${customerId}`)).json().data;assert.equal(current.bankAccount,null);assert.equal(current.bankAccounts.length,0);
  await db.execute(sql`UPDATE customers SET bank_account='19-2000145399/0800' WHERE id=${customerId}`);
  assert.equal((await call('DELETE',`/api/customers/${customerId}/accounts/legacy-primary`)).statusCode,200);assert.equal((await call('GET',`/api/customers/${customerId}`)).json().data.bankAccount,null);

  const bundled=await call('POST','/api/equipment',{name:'QA 620 rent',type:'QA audit',monthlyPrice:'3100',initialRental:{customerId,monthlyPrice:'3100',startDate:'2026-09-15'}});
  assert.equal(bundled.statusCode,201,bundled.body);const bundle=bundled.json().data;const rentalId=bundle.initialRental.rental.id;
  const returned=await call('PATCH',`/api/rentals/${rentalId}/return`,{returnedAt:'2026-09-20',settlementMode:'prorated',settlementPaymentMethod:'bank'});assert.equal(returned.statusCode,200,returned.body);
  const schedules=(await call('GET','/api/finance/schedules')).json().data.filter((s:{customerId:string})=>s.customerId===customerId);
  const active=schedules.find((s:{period:string})=>s.period==='2026-09');const cancelled=schedules.find((s:{period:string})=>s.period==='2026-10');assert.equal(Number(active.scheduledAmount),620);assert.equal(cancelled.status,'cancelled');
  const cash=(scheduleId:string,amount:string,receiptNumber:string)=>call('POST','/api/finance/cash-payments',{customerId,items:[{scheduleId,amount}],paymentDate:'2026-10-04',receiptNumber});
  const stale=await cash(cancelled.id,'3100',`QA-stale-${randomUUID()}`);assert.equal(stale.statusCode,409,stale.body);assert.match(stale.body,/Stornovaný předpis nelze uhradit/);
  const over=await cash(active.id,'621',`QA-over-${randomUUID()}`);assert.equal(over.statusCode,409,over.body);
  const posted=await cash(active.id,'620',`QA-PPD-${randomUUID()}`);assert.equal(posted.statusCode,201,posted.body);const txId=posted.json().data.id;
  assert.equal((await call('POST',`/api/finance/payments/${txId}/cancel`,{note:'Syntetický důvod opravy',cancelledBy:'QA'})).statusCode,200);
  assert.equal((await call('POST',`/api/finance/payments/${txId}/cancel`,{note:'Syntetický důvod opravy',cancelledBy:'QA retry'})).statusCode,200);
  const tx=(await call('GET','/api/finance/transactions')).json().data.find((t:{id:string})=>t.id===txId);assert.equal(tx.status,'cancelled');assert.equal(tx.allocations.length,1);assert.equal(tx.allocations[0].paymentScheduleId,active.id);assert.equal(tx.allocations[0].deviceId,bundle.id);
  assert.ok(!(await call('GET','/api/finance/allocations')).json().data.some((a:{bankTransactionId:string})=>a.bankTransactionId===txId));
  assert.equal((await call('DELETE',`/api/finance/allocations/${tx.allocations[0].id}`)).statusCode,409);
  assert.equal(Number((await call('GET','/api/finance/schedules')).json().data.find((s:{id:string})=>s.id===active.id).remainingAmount),620);
  // Simulate an old build's destructive reversal in the same audited transaction;
  // read-side recovery must recover exactly the original item, not a payment.
  const old=await cash(active.id,'620',`QA-legacy-${randomUUID()}`);assert.equal(old.statusCode,201,old.body);const oldId=old.json().data.id;
  await db.transaction(async t=>{await t.execute(sql`DELETE FROM payment_allocations WHERE bank_transaction_id=${oldId}`);await t.execute(sql`UPDATE bank_transactions SET status='cancelled' WHERE id=${oldId}`);await t.execute(sql`UPDATE payment_schedules SET paid_amount=0, remaining_amount=620, status='unpaid' WHERE id=${active.id}`);});
  const recovered=(await call('GET','/api/finance/transactions')).json().data.find((t:{id:string})=>t.id===oldId);assert.equal(recovered.allocations.length,1);assert.equal(recovered.allocations[0].paymentScheduleId,active.id);

  const bank=await call('POST','/api/finance/transactions',{date:'2026-10-04',amount:'620',counterAccount:'19-2000145399/0800',paymentType:'bank',message:'QA bank cycle'});assert.equal(bank.statusCode,201,bank.body);const bankId=bank.json().data.id;
  const suggestion=(await call('GET','/api/finance/transactions')).json().data.find((t:{id:string})=>t.id===bankId).matchSuggestion;
  assert.notEqual(suggestion?.matchType,'SAVED_ACCOUNT','deleted legacy account must not be associated for matching');
  for(let repeat=0;repeat<2;repeat++){
    const paired=await call('POST',`/api/finance/payments/${bankId}/pair`,{customerId,allocations:[{scheduleId:active.id,amount:'620'}]});assert.equal(paired.statusCode,200,paired.body);
    const unpaired=await call('POST',`/api/finance/payments/${bankId}/unpair`,{note:'Syntetický důvod opravy'});assert.equal(unpaired.statusCode,200,unpaired.body);
    assert.equal(Number((await call('GET','/api/finance/schedules')).json().data.find((s:{id:string})=>s.id===active.id).remainingAmount),620);
  }
  const cancelBank=await call('POST',`/api/finance/payments/${bankId}/cancel`,{note:'Syntetický důvod opravy'});assert.equal(cancelBank.statusCode,409,cancelBank.body);assert.match(cancelBank.json().error.message,/pouze hotovostní platbu/);
  const summary=(await call('GET',`/api/finance/customer-summary/${customerId}`)).json().data;assert.equal(summary.totalDebt,620);

  for(const ext of ['doc','docx']){
   const unsupported=await call('POST','/api/documents',{customerId,fileName:`qa.${ext}`,fileUrl:'data:application/pdf;base64,JVBERi0='});assert.equal(unsupported.statusCode,400,unsupported.body);
  }
  const large=await call('POST','/api/documents',{customerId,fileName:'large.pdf',fileUrl:'data:application/pdf;base64,JVBERi0=',fileSizeBytes:10*1024*1024+1});assert.equal(large.statusCode,400,large.body);
  const pdf=await call('POST','/api/documents',{customerId,fileName:'qa.pdf',fileUrl:'data:application/pdf;base64,JVBERi0=',fileSizeBytes:5,mimeType:'application/pdf'});assert.equal(pdf.statusCode,201,pdf.body);
 }finally{await app.close();await closeDatabase();}
});
