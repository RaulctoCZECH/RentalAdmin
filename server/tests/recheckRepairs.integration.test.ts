import 'dotenv/config';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { randomUUID, randomInt } from 'node:crypto';
import { fixtureSession } from './authFixture.js';
import { todayInPrague } from '../src/shared/dates.js';
import { cents } from '../src/shared/money.js';
import { canonicalBankAccount, resolveBankMatch } from '../src/shared/accounts.js';
import { terminationRentCents } from '../src/shared/terminationSettlement.js';

test('RC-07/08: complete bank identity and conflicting or ambiguous owners',()=>{
  assert.equal(canonicalBankAccount('000019-0000012345 / 0800'),'19-12345/0800');
  assert.equal(canonicalBankAccount('0000190000012345/0800'),'19-12345/0800');
  assert.equal(canonicalBankAccount('0000000000012345/0800'),'12345/0800');
  assert.equal(canonicalBankAccount('12345'),null);
  assert.equal(resolveBankMatch({vs:'0012',counterAccount:'000123/0800'},[{customerId:'a',vs:'12'}],[{customerId:'b',account:'123/0800'}]).customerId,null);
  assert.equal(resolveBankMatch({vs:'',counterAccount:'123/0800'},[],[{customerId:'a',account:'123/0800'},{customerId:'b',account:'123/0800'}]).customerId,null);
  assert.equal(resolveBankMatch({vs:'',counterAccount:'123/2010'},[],[{customerId:'a',account:'123/0800'}]).customerId,null);
  assert.equal(terminationRentCents('310',1,'prorated',new Date('2026-10-15T00:00:00Z'),'2026-10-15'),1000n);
});

function gpcRow(hellers:number,vs:string,movement='2',unique='000001'){
  const row=Array<string>(123).fill(' ');
  const put=(at:number,value:string)=>[...value].forEach((char,i)=>row[at+i]=char);
  put(0,'075');put(3,'0000000000000001');put(19,'0000000000012345');put(35,unique.padStart(13,'0'));put(48,String(hellers).padStart(12,'0'));put(60,movement);put(61,vs.padStart(10,'0'));put(71,'0008000308');put(91,'151026');put(97,'RC1015 source');put(117,'000000');return row.join('');
}

test('RC repairs: atomic identity checks, source trace, FIFO wallet, cash surplus, same-day return and read-only billing preview',{skip:process.env.AUDIT_INTEGRATION!=='1'},async(t)=>{
  assert.match(new URL(process.env.DATABASE_URL!).pathname,/^\/audit_/);
  const {buildApp}=await import('../src/index.js');const {db}=await import('../src/db/index.js');const {sql}=await import('drizzle-orm');
  const app=await buildApp();await app.ready();let token=await fixtureSession(app);
  const call=(method:'GET'|'POST'|'PATCH',url:string,payload?:unknown,key=randomUUID())=>app.inject({method,url,payload:payload as object,cookies:{sessionId:token},headers:{'idempotency-key':key}});
  const today=todayInPrague(),period=today.slice(0,7);
  const data=async(method:'GET'|'POST'|'PATCH',url:string,payload?:unknown)=>{const response=await call(method,url,payload);assert.ok(response.statusCode<300,response.body);return response.json().data;};
  try{
    const a=await data('POST','/api/customers',{name:'RC1015 identity A',variableSymbol:String(randomInt(10000000,99999999))});
    const b=await data('POST','/api/customers',{name:'RC1015 identity B',variableSymbol:String(randomInt(100000000,999999999)),bankAccounts:['12345/0800']});
    const content=[gpcRow(2350,a.variableSymbol),gpcRow(49,a.variableSymbol),gpcRow(500,a.variableSymbol,'1')].join('\r\n');
    const preview=await data('POST','/api/bank/parse?summary=true',{content});
    assert.equal(preview.totalRecords,3);assert.equal(preview.ignoredRecords.length,2);assert.equal(preview.sourceIncomingHellers,2399);assert.equal(preview.roundingDeltaHellers,1);
    assert.equal(preview.payments[0].counterAccount,'12345/0800');assert.equal(preview.payments[0].status,'UNMATCHED');assert.match(preview.payments[0].matchWarning,/různým/);assert.equal(preview.payments[0].sourceAmountHellers,2350);
    const rejected=await call('POST','/api/bank/commit',{payments:[{...preview.payments[0],status:'MATCHED',customerId:a.id}]});assert.equal(rejected.statusCode,409,rejected.body);
    assert.equal((await db.execute(sql`SELECT id FROM bank_transactions WHERE raw_csv_row=${preview.payments[0].rawLine}`)).length,0);
    const imported=await data('POST','/api/bank/commit',{payments:preview.payments});assert.equal(imported.committed,1);const id=imported.results[0].transactionId;
    let tx=(await data('GET','/api/finance/transactions')).find((row:{id:string})=>row.id===id);assert.equal(tx.matchSuggestion,null,'conflict must not be suggested as HIGH by a second engine');
    assert.equal((await data('POST','/api/bank/parse?summary=true',{content})).payments[0].isDuplicate,true);
    const key=randomUUID();const paired=await call('POST',`/api/finance/payments/${id}/pair`,{customerId:b.id,allocations:[]},key);assert.equal(paired.statusCode,200,paired.body);
    assert.deepEqual((await call('POST',`/api/finance/payments/${id}/pair`,{customerId:b.id,allocations:[]},key)).json(),paired.json());
    tx=(await data('GET','/api/finance/transactions')).find((row:{id:string})=>row.id===id);assert.equal(Number(tx.creditAmount),24);assert.equal(tx.customerId,b.id);assert.equal(tx.status,'paired');
    const before=await data('GET',`/api/customers/${b.id}`);
    assert.equal((await call('POST',`/api/customers/${b.id}/credit/refund`,{amount:1,note:'Syntetický důvod vratky',paymentMethod:'bank',targetAccount:'12345/0800'})).statusCode,400);
    assert.deepEqual(await data('GET',`/api/customers/${b.id}`),before);
    const equip=await data('POST','/api/equipment',{name:'RC1015 FIFO',type:'QA',monthlyPrice:'100'});
    const prevDate=new Date(`${period}-01T00:00:00Z`);prevDate.setUTCMonth(prevDate.getUTCMonth()-1);const previous=prevDate.toISOString().slice(0,10);
    const rental=await data('POST','/api/rentals',{customerId:b.id,equipmentId:equip.id,startDate:previous,monthlyPrice:'100',variableSymbol:b.variableSymbol});
    const wallet=await data('POST','/api/finance/cash-payments',{customerId:b.id,items:[],directAmount:'126',paymentDate:today});
    assert.match(wallet.receiptNumber,/^PPD-/);
    // Rental creation may consume the 24 Kč already in the wallet, but FIFO must use the oldest remaining debt.
    const schedules=(await data('GET','/api/finance/schedules')).filter((s:{rentalId:string})=>s.rentalId===rental.rental.id).sort((x:{period:string},y:{period:string})=>x.period.localeCompare(y.period));
    const balanceBefore=Number((await data('GET',`/api/customers/${b.id}`)).creditBalance);
    const remainderBefore=schedules.map((s:{remainingAmount:string})=>Number(s.remainingAmount));
    await data('POST','/api/finance/settlements',{scheduleIds:schedules.map((s:{id:string})=>s.id).reverse(),useAvailableCredit:true});
    const after=(await data('GET','/api/finance/schedules')).filter((s:{rentalId:string})=>s.rentalId===rental.rental.id).sort((x:{period:string},y:{period:string})=>x.period.localeCompare(y.period));
    assert.equal(Number(after[0].remainingAmount),Math.max(0,remainderBefore[0]-balanceBefore));assert.equal(Number((await data('GET',`/api/customers/${b.id}`)).creditBalance),0);
    const remaining=Number(after[1].remainingAmount);
    const cash=await data('POST','/api/finance/cash-payments',{customerId:b.id,items:[{scheduleId:after[1].id,amount:String(remaining)}],directAmount:String(remaining+70),paymentDate:today});
    assert.equal(Number((await data('GET',`/api/customers/${b.id}`)).creditBalance),70);
    assert.equal((await call('POST',`/api/finance/payments/${cash.id}/cancel`,{note:'Syntetický důvod opravy'})).statusCode,200);
    assert.equal(Number((await data('GET',`/api/customers/${b.id}`)).creditBalance),0);
    const newEquip=await data('POST','/api/equipment',{name:'RC1015 one day',type:'QA',monthlyPrice:'310'});
    const oneDay=await data('POST','/api/rentals',{customerId:a.id,equipmentId:newEquip.id,startDate:today,monthlyPrice:'310',variableSymbol:a.variableSymbol});
    await data('PATCH',`/api/rentals/${oneDay.rental.id}/return`,{returnedAt:today,settlementMode:'prorated'});
    const oneSchedule=(await data('GET','/api/finance/schedules')).find((s:{rentalId:string})=>s.rentalId===oneDay.rental.id);assert.equal(Number(oneSchedule.scheduledAmount),Math.round(310/new Date(Number(today.slice(0,4)),Number(today.slice(5,7)),0).getDate()));
    const futureDate=new Date(`${period}-01T00:00:00Z`);futureDate.setUTCMonth(futureDate.getUTCMonth()+1);const future=futureDate.toISOString().slice(0,7);
    await data('POST','/api/finance/cash-payments',{customerId:a.id,items:[],directAmount:'50',paymentDate:today});
    const active=await data('POST','/api/rentals',{customerId:a.id,startDate:today,monthlyPrice:'100',variableSymbol:a.variableSymbol});
    const snapshot=async()=>db.execute(sql`SELECT (SELECT count(*)::int FROM payment_schedules) AS schedules,(SELECT count(*)::int FROM customer_credit_ledger) AS ledger,(SELECT sum(credit_balance)::text FROM customers) AS credit`);
    assert.equal((await call('GET',`/api/billing/preview-period?period=${future}`)).statusCode,400);
    assert.equal((await call('POST','/api/billing/ensure-period',{period:future})).statusCode,400);
    t.mock.timers.enable({apis:['Date'],now:futureDate});
    token=await fixtureSession(app);
    const snap=await snapshot();const billing=await data('GET',`/api/billing/preview-period?period=${future}`);assert.deepEqual(await snapshot(),snap,'read-only navigation/preview must not spend credit or create schedules');
    assert.ok(billing.created>=1);const ensured=await data('POST','/api/billing/ensure-period',{period:future});assert.equal(ensured.created,billing.created);assert.equal(ensured.creditApplied,billing.creditApplied);
    const newer=(await data('GET','/api/finance/schedules')).find((s:{rentalId:string;period:string})=>s.rentalId===active.rental.id&&s.period===future);assert.equal(Number(newer.paidAmount),0,'older debt must not be skipped by automatic credit');
  }finally{await app.close();}
});

test('RC-01: imported funds are conserved through settlement, cancellation, refund and replay', {skip:process.env.AUDIT_INTEGRATION!=='1'}, async()=>{
  assert.match(new URL(process.env.DATABASE_URL!).pathname,/^\/audit_/);
  const {buildApp}=await import('../src/index.js');
  const {db}=await import('../src/db/index.js');
  const {sql}=await import('drizzle-orm');
  const app=await buildApp();await app.ready();const token=await fixtureSession(app);
  const call=(method:'GET'|'POST'|'PUT'|'PATCH',url:string,payload?:unknown,key=randomUUID())=>app.inject({method,url,payload:payload as object,cookies:{sessionId:token},headers:{'idempotency-key':key}});
  const today=todayInPrague();
  try {
    for(const mode of ['none','prorated','end_of_month','cancel'] as const){
      const customer=(await call('POST','/api/customers',{name:`RC1015 conservation ${randomUUID()}`,variableSymbol:String(randomInt(10000000,999999999))})).json().data;
      const equipment=(await call('POST','/api/equipment',{name:'RC1015 conservation',type:'QA',monthlyPrice:'823'})).json().data;
      const rentalResponse=await call('POST','/api/rentals',{customerId:customer.id,equipmentId:equipment.id,startDate:today.slice(0,7)+'-01',monthlyPrice:'823',variableSymbol:customer.variableSymbol});
      assert.equal(rentalResponse.statusCode,201,rentalResponse.body);
      const {rental,schedules}=rentalResponse.json().data;
      const payload={payments:[{date:today,amount:946,counterAccount:'333333/2010',vs:rental.variableSymbol,rawLine:`RC1015-${randomUUID()}`,customerId:customer.id,status:'MATCHED'}]};
      const key=randomUUID();const imported=await call('POST','/api/bank/commit',payload,key);
      assert.equal(imported.statusCode,200,imported.body);
      assert.deepEqual((await call('POST','/api/bank/commit',payload,key)).json(),imported.json());
      assert.equal((await call('POST','/api/bank/commit',payload)).json().data.duplicates,1);
      const conservation=async()=>{
        const [r]=await db.execute(sql`SELECT
          (SELECT coalesce(sum(paid_amount),0)::text FROM payment_schedules WHERE customer_id=${customer.id} AND status<>'cancelled') AS paid,
          (SELECT credit_balance::text FROM customers WHERE id=${customer.id}) AS credit,
          (SELECT (-coalesce(sum(amount),0))::text FROM customer_credit_ledger WHERE customer_id=${customer.id} AND entry_type='refund') AS refunded`);
        assert.equal(cents(String(r.paid))+cents(String(r.credit))+cents(String(r.refunded)),94600n,'paid + wallet + refunds must equal the single imported receipt');
        return r;
      };
      await conservation();
      if(mode==='cancel'){
        const result=await call('PUT',`/api/finance/schedules/${schedules[0].id}`,{status:'cancelled'});assert.equal(result.statusCode,200,result.body);
      }else{
        const result=await call('PATCH',`/api/rentals/${rental.id}/return`,{returnedAt:today,settlementMode:mode});assert.equal(result.statusCode,200,result.body);
        assert.equal((await call('PATCH',`/api/rentals/${rental.id}/return`,{returnedAt:today,settlementMode:mode})).statusCode,200);
      }
      const state=await conservation();
      if(mode==='none'||mode==='cancel')assert.equal(cents(String(state.credit)),94600n);
      const refund=await call('POST',`/api/customers/${customer.id}/credit/refund`,{amount:1,note:'Syntetický důvod vratky',paymentMethod:'cash'});assert.equal(refund.statusCode,200,refund.body);
      await conservation();
      const before=await call('GET',`/api/customers/${customer.id}`);
      const unpair=await call('POST',`/api/finance/payments/${imported.json().data.results[0].transactionId}/unpair`,{note:'Syntetický důvod opravy'});
      assert.equal(unpair.statusCode,409,unpair.body);
      assert.deepEqual((await call('GET',`/api/customers/${customer.id}`)).json(),before.json(),'rejected reversal must not change the wallet');
      await conservation();
    }
  }finally{await app.close();}
});

test('GPC preview and commit accept a large statement and replay without duplicating money', {
  skip: process.env.AUDIT_INTEGRATION !== '1',
}, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { buildApp } = await import('../src/index.js');
  const app = await buildApp();
  await app.ready();
  try {
    const sessionId = await fixtureSession(app);
    const call = (path: string, payload: object, key = randomUUID()) => app.inject({
      method: 'POST', url: '/api/bank/' + path, payload, cookies: { sessionId }, headers: { 'idempotency-key': key },
    });
    const text = ('076' + ' '.repeat(17) + 'Úhrada nájmu').padEnd(160);
    const prefix = randomUUID().replace(/[^0-9]/g, '').slice(0, 9);
    const rows = Array.from({ length: 1000 }, (_, index) =>
      [gpcRow(2350, '', '2', prefix + String(index).padStart(4, '0')), ...Array<string>(7).fill(text)].join('\n'));
    const content = '\uFEFF' + [...rows, gpcRow(120, '', '5')].join('\r\n');
    assert.ok(Buffer.byteLength(content) > 1024 * 1024);
    const invalid = await call('parse?summary=true', { content: 'syntetický neplatný formát' });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error.message, 'Soubor nemá platný formát bankovního výpisu GPC.');
    const preview = await call('parse?summary=true', { content });
    assert.equal(preview.statusCode, 200, preview.body.slice(0, 300));
    const { payments, ...summary } = preview.json().data;
    assert.equal(summary.totalRecords, 1001);
    assert.equal(summary.ignoredRecords.length, 1);
    assert.equal(summary.roundedIncomingHellers, 2_400_000);
    assert.equal(payments.length, 1000);
    assert.match(payments[0].message, /Úhrada nájmu/);
    const body = { payments };
    const key = randomUUID();
    const commit = await call('commit', body, key);
    assert.equal(commit.statusCode, 200, commit.body.slice(0, 300));
    assert.equal(commit.json().data.committed, 1000);
    assert.deepEqual((await call('commit', body, key)).json(), commit.json());
    const duplicate = await call('commit', body);
    assert.equal(duplicate.statusCode, 200, duplicate.body.slice(0, 300));
    assert.equal(duplicate.json().data.committed, 0);
    assert.equal(duplicate.json().data.duplicates, 1000);
  } finally { await app.close(); }
});

after(async()=>{if(process.env.AUDIT_INTEGRATION==='1'){const {closeDatabase}=await import('../src/db/index.js');await closeDatabase();}});
