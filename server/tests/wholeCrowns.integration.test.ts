import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixtureSession } from './authFixture.js';
import { todayInPrague } from '../src/shared/dates.js';
import { generateBillingSchedule } from '../src/services/billing.service.js';
import { formatCurrency } from '../../src/utils/formatters.js';
import { wholeMoney } from '../src/shared/money.js';

test('whole crowns: consistent billing, manual input rejection, rounded bank import and database enforcement', {skip:process.env.AUDIT_INTEGRATION!=='1'}, async()=>{
 assert.match(new URL(process.env.DATABASE_URL!).pathname,/^\/audit_/);
 const {buildApp}=await import('../src/index.js');const {db,closeDatabase}=await import('../src/db/index.js');const {sql}=await import('drizzle-orm');
 const app=await buildApp();await app.ready();const token=await fixtureSession(app);
 const call=(method:'GET'|'POST'|'PUT',url:string,payload?:unknown)=>app.inject({method,url,payload:payload as object,cookies:{sessionId:token},headers:{'idempotency-key':randomUUID()}});
 try {
  for (const [source,expected] of [['23.20','23.00'],['23.49','23.00'],['23.50','24.00'],['23.99','24.00']]) assert.equal(wholeMoney(source),expected);
  assert.equal(formatCurrency(23.2),'23 Kč');assert.equal(formatCurrency(23.5),'24 Kč');
  const generated=generateBillingSchedule({rentalId:randomUUID(),customerId:'test',monthlyPrice:'1100',startDate:'2026-10-14',endDate:'2026-10-31',throughDate:'2026-10-31',billingDayInMonth:15});
  assert.equal(generated[0].scheduledAmount,'639.00');
  const half=generateBillingSchedule({rentalId:randomUUID(),customerId:'test',monthlyPrice:'1',startDate:'2026-09-16',endDate:'2026-09-30',throughDate:'2026-09-30',billingDayInMonth:15});assert.equal(half[0].scheduledAmount,'1.00');
  const customer=(await call('POST','/api/customers',{name:`Audit whole ${randomUUID()}`})).json().data;
  for(const amount of ['23.20','23.50',23.2]){
   assert.equal((await call('POST','/api/equipment',{name:'Rejected fractional price',type:'QA',monthlyPrice:amount})).statusCode,400);
   assert.equal((await call('POST','/api/finance/cash-payments',{customerId:customer.id,items:[],directAmount:amount,paymentDate:todayInPrague()})).statusCode,400);
   assert.equal((await call('POST','/api/finance/transactions',{date:todayInPrague(),amount,paymentType:'bank'})).statusCode,400);
  }
  const rows=[23.2,23.49,23.5,23.99].map((amount,i)=>({date:todayInPrague(),amount,counterAccount:`WHOLE-${randomUUID()}`,counterAccountName:null,vs:'',message:'Audit whole source',rawLine:`WHOLE-${i}-${randomUUID()}`,customerId:null,status:'UNMATCHED'}));
  const committed=await call('POST','/api/bank/commit',rows);assert.equal(committed.statusCode,200,committed.body);assert.equal(committed.json().data.committed,4);
  const imported=(await call('GET','/api/finance/transactions')).json().data.filter((row:{counterAccount:string})=>rows.some(source=>source.counterAccount===row.counterAccount));
  assert.deepEqual(imported.map((row:{amount:string})=>Number(row.amount)).sort((a:number,b:number)=>a-b),[23,23,24,24]);
  const replay=await call('POST','/api/bank/commit',rows);assert.equal(replay.json().data.duplicates,4);
  await assert.rejects(db.execute(sql`UPDATE customers SET credit_balance=23.2 WHERE id=${customer.id}`),'database must reject fractional money independently of API validation');
  const [stored]=await db.execute(sql`SELECT credit_balance FROM customers WHERE id=${customer.id}`);assert.equal(stored.credit_balance,'0.00');
 }finally{await app.close();await closeDatabase();}
});
