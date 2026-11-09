import { fixtureSession } from './authFixture.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';

// PP-16: platby přijaté před zkrácením předpisu nesmí při ukončení zmizet; přeplatek musí skončit v kreditu.
test('PP-16: zkrácení předpisu při ukončení převede přeplatek do kreditní knihy', {skip:process.env.AUDIT_INTEGRATION!=='1'},async()=>{
 assert.match(new URL(process.env.DATABASE_URL!).pathname,/^\/audit_/);
 const {buildApp}=await import('../src/index.js');
 const {closeDatabase}=await import('../src/db/index.js');
 const app=await buildApp();await app.ready();
 const token=await fixtureSession(app);
 const call=(method:'GET'|'POST'|'PUT'|'PATCH'|'DELETE',url:string,payload?:unknown)=>app.inject({method,url,payload:payload as object,cookies:{sessionId:token},headers:{'idempotency-key':randomUUID()}});
 const customerId=`QA-${randomUUID()}`;
 try{
  assert.equal((await call('POST','/api/customers',{id:customerId,name:'QA PP-16',phone:'+420000000001',variableSymbol:'160016'})).statusCode,201);
  const created=await call('POST','/api/equipment',{name:'QA PP-16',type:'QA audit',monthlyPrice:'1100',initialRental:{customerId,monthlyPrice:'1100',startDate:'2026-10-14'}});
  assert.equal(created.statusCode,201,created.body);
  const rentalId=created.json().data.initialRental.rental.id;
  const schedule=(await call('GET','/api/finance/schedules')).json().data.find((s:{customerId:string;period:string})=>s.customerId===customerId&&s.period==='2026-10');
  assert.equal(Number(schedule.scheduledAmount),639);
  for(const amount of ['100','538']){
   const paid=await call('POST','/api/finance/cash-payments',{customerId,items:[{scheduleId:schedule.id,amount}],paymentDate:'2026-10-14',receiptNumber:`QA-${randomUUID()}`});
   assert.equal(paid.statusCode,201,paid.body);
  }
  // PP-11: Přehled musí počítat i částečné úhrady (zaplaceno + zbývá = předepsáno).
  const summary=(await call('GET','/api/finance/period-summary/2026-10')).json();
  const sum=summary.data??summary;
  assert.ok(sum.paidAmount>=638,`paidAmount=${sum.paidAmount}`);
  assert.equal(Math.round((sum.paidAmount+sum.remainingAmount)*100),Math.round(sum.scheduledAmount*100));
  const returned=await call('PATCH',`/api/rentals/${rentalId}/return`,{returnedAt:'2026-10-15',settlementMode:'prorated',paymentMethod:'bank'});
  assert.equal(returned.statusCode,200,returned.body);
  const after=(await call('GET','/api/finance/schedules')).json().data.find((s:{id:string})=>s.id===schedule.id);
  const customer=(await call('GET',`/api/customers/${customerId}`)).json().data;
  const ledger=(await call('GET',`/api/customers/${customerId}/credit-ledger`)).json();
  const ledgerRows=Array.isArray(ledger)?ledger:ledger.data;
  const credit=Math.round(Number(customer.creditBalance)*100);
  const paidCents=Math.round(Number(after.paidAmount)*100);
  // Σ přijatých plateb = Σ alokací na předpis + kredit
  assert.equal(paidCents+credit,63800,`paid=${after.paidAmount} credit=${customer.creditBalance} scheduled=${after.scheduledAmount}`);
  assert.equal(ledgerRows.reduce((s:number,r:{amount:string})=>s+Math.round(Number(r.amount)*100),0),credit);
 }finally{await app.close();await closeDatabase();}
});
