import { fixtureSession } from './authFixture.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { todayInPrague } from '../src/shared/dates.js';

// Regresní testy k nálezům PP-23, PP-24, PP-25, PP-26, PP-31, PP-32, PP-33, PP-34 (předprodukční audit).
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const today = () => todayInPrague();
const addDays = (days: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + days); return isoDay(d); };
const monthsAgoStart = (months: number) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - months); return isoDay(d); };

function gpcLine(options: { amount: number; vs?: string; counter: string; date: string }): string {
  const a = Array<string>(123).fill(' ');
  const put = (start: number, value: string) => [...value].forEach((c, i) => { a[start + i] = c; });
  put(0, '075'); put(3, '1234567890'.padStart(16, '0')); put(19, options.counter.padStart(16, '0'));
  put(48, String(Math.round(options.amount * 100)).padStart(12, '0')); put(60, '2');
  put(61, (options.vs ?? '').padStart(10, '0'));
  const [y, m, d] = options.date.split('-'); put(91, `${d}${m}${y.slice(2)}`);
  put(97, 'AUDIT-FIX'); put(117, '000000');
  return a.join('');
}

test('audit fixes: validace vstupů, VS, zpětné datum, import banky', { skip: process.env.AUDIT_INTEGRATION !== '1' }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { buildApp } = await import('../src/index.js');
  const { closeDatabase } = await import('../src/db/index.js');
  const app = await buildApp(); await app.ready();
  const token = await fixtureSession(app);
  const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method, url, payload: payload as object, cookies: { sessionId: token }, headers: { 'idempotency-key': randomUUID(), ...headers } });
  const tag = randomUUID().slice(0, 8);
  try {
    // PP-31: validace zákazníka na serveru
    assert.equal((await call('POST', '/api/customers', {})).statusCode, 400, 'prázdné tělo');
    assert.equal((await call('POST', '/api/customers', { name: '   ', phone: '+420700100200' })).statusCode, 400, 'jméno z mezer');
    assert.equal((await call('POST', '/api/customers', { name: `AF ${tag}`, phone: '+420700100200', email: 'neni-email' })).statusCode, 400, 'e-mail');
    assert.equal((await call('POST', '/api/customers', { name: `AF ${tag}`, phone: '+420700100200', variableSymbol: 'ABC' })).statusCode, 400, 'VS písmena');
    assert.equal((await call('POST', '/api/customers', { name: `AF ${tag}`, variableSymbol: '0000' })).statusCode, 400, 'nulový VS se v bankovním souboru ztrácí');
    assert.equal((await call('POST', '/api/customers', { name: 'x'.repeat(201), phone: '+420700100200' })).statusCode, 400, 'dlouhé jméno');
    const a = await call('POST', '/api/customers', { name: `AF A ${tag}`, phone: '+420700100201', variableSymbol: '7010001' });
    assert.equal(a.statusCode, 201, a.body);
    const aId = a.json().data.id as string;

    // PP-24: VS patří jen jednomu zákazníkovi
    const dup = await call('POST', '/api/customers', { name: `AF B ${tag}`, phone: '+420700100202', variableSymbol: '7010001' });
    assert.equal(dup.statusCode, 409, dup.body);
    assert.match(dup.body, /již používá jiný zákazník/);
    assert.equal((await call('POST', '/api/customers', { name: `AF zero ${tag}`, variableSymbol: '007010001' })).statusCode, 409, 'počáteční nuly neodlišují plátce');
    const b = await call('POST', '/api/customers', { name: `AF B ${tag}`, phone: '+420700100202', variableSymbol: '7010002' });
    assert.equal(b.statusCode, 201, b.body);
    const bId = b.json().data.id as string;
    assert.equal((await call('PUT', `/api/customers/${bId}`, { variableSymbol: '7010001' })).statusCode, 409, 'změna VS na cizí');

    // PP-32 / PP-25: rental validation = 400, retro datum vyžaduje potvrzení
    const eq1 = (await call('POST', '/api/equipment', { name: `AF zař ${tag} 1`, type: 'QA', monthlyPrice: '1000' })).json().data.id as string;
    const eq2 = (await call('POST', '/api/equipment', { name: `AF zař ${tag} 2`, type: 'QA', monthlyPrice: '1000' })).json().data.id as string;
    const eq3 = (await call('POST', '/api/equipment', { name: `AF zař ${tag} 3`, type: 'QA', monthlyPrice: '1000' })).json().data.id as string;
    const base = { customerId: aId, equipmentId: eq1, monthlyPrice: '1000' };
    assert.equal((await call('POST', '/api/rentals', { ...base, startDate: today(), endDate: addDays(-1) })).statusCode, 400, 'konec před začátkem');
    assert.equal((await call('POST', '/api/rentals', { ...base, startDate: today(), quantity: 3 })).statusCode, 400, 'quantity');
    assert.equal((await call('POST', '/api/rentals', { ...base, startDate: today(), billingDayInMonth: 31 })).statusCode, 400, 'den splatnosti');
    assert.equal((await call('POST', '/api/rentals', { monthlyPrice: '1000', equipmentId: eq1, startDate: today() })).statusCode, 400, 'chybí zákazník');
    assert.equal((await call('POST', '/api/rentals', { ...base, startDate: today(), variableSymbol: 'ABC' })).statusCode, 400);
    const retro = await call('POST', '/api/rentals', { ...base, startDate: monthsAgoStart(40) });
    assert.equal(retro.statusCode, 409, retro.body);
    assert.match(retro.body, /Zpětné doúčtování/);
    // PP-24: VS cizího zákazníka u pronájmu
    const vsClash = await call('POST', '/api/rentals', { customerId: bId, equipmentId: eq2, monthlyPrice: '500', startDate: today(), variableSymbol: '7010001' });
    assert.equal(vsClash.statusCode, 409, vsClash.body);
    const ok = await call('POST', '/api/rentals', { customerId: aId, equipmentId: eq1, monthlyPrice: '1000', startDate: monthsAgoStart(14), allowBackfill: true });
    assert.equal(ok.statusCode, 201, ok.body);
    const rental = ok.json().data.rental;

    // PP-33 / PP-26: ukončení
    assert.equal((await call('PATCH', `/api/rentals/${rental.id}/return`, { returnedAt: today(), settlementMode: 'bogus' })).statusCode, 400);
    assert.equal((await call('PATCH', `/api/rentals/${rental.id}/return`, { returnedAt: today(), paymentMethod: 'x' })).statusCode, 400);
    assert.equal((await call('PATCH', `/api/rentals/${rental.id}/return`, { returnedAt: today(), isBuyout: true, buyoutPrice: '100', buyoutPaymentMethod: 'x' })).statusCode, 400);
    assert.equal((await call('PATCH', `/api/rentals/${rental.id}/return`, { returnedAt: addDays(40), settlementMode: 'prorated' })).statusCode, 400, 'budoucí datum');

    // PP-34: datum hotovostní platby
    const schedules = (await call('GET', `/api/rentals/${rental.id}/schedules`)).json().data as Array<{ id: string }>;
    const future = await call('POST', '/api/finance/cash-payments', { customerId: aId, items: [{ scheduleId: schedules[0].id, amount: '1' }], paymentDate: addDays(30), receiptNumber: `AF-${tag}-F` });
    assert.equal(future.statusCode, 400, future.body);

    // PP-23: hotovost nesmí zablokovat bankovní řádek se stejnou částkou, datem a prázdným VS
    const cash = await call('POST', '/api/finance/cash-payments', { customerId: aId, items: [{ scheduleId: schedules[0].id, amount: '500' }], paymentDate: today(), receiptNumber: `AF-${tag}-C` });
    assert.equal(cash.statusCode, 201, cash.body);
    const content = [
      gpcLine({ amount: 500, counter: '1111111', date: today() }),
      gpcLine({ amount: 500, counter: '2222222', date: today() }),
      // Stejný účet, datum, částka a VS; liší se zdrojový záznam banky.
      gpcLine({ amount: 500, counter: '1111111', date: today() }).replace('AUDIT-FIX', 'AUDIT-TWO'),
    ].join('\r\n');
    const parsed = await app.inject({ method: 'POST', url: '/api/bank/parse', payload: content, headers: { 'content-type': 'text/plain', 'idempotency-key': randomUUID() }, cookies: { sessionId: token } });
    assert.equal(parsed.statusCode, 200, parsed.body);
    const rows = parsed.json().data ?? parsed.json();
    const committed = await call('POST', '/api/bank/commit', rows);
    assert.equal(committed.statusCode, 200, committed.body);
    const result = committed.json().data ?? committed.json();
    assert.equal(result.committed, 3, `všechny bankovní platby se uloží: ${JSON.stringify(result)}`);
    assert.equal(result.duplicates, 0);
    const again = await call('POST', '/api/bank/commit', rows);
    assert.equal((again.json().data ?? again.json()).duplicates, 3, 'opakovaný import je duplicita');

    // PP-21: nastavení skutečně čte a aktualizuje DB, nepřepisuje neodeslaná pole.
    assert.equal((await app.inject('/api/settings')).statusCode, 401);
    assert.equal((await call('PUT', '/api/settings', { defaultDueDays: 31 })).statusCode, 400);
    assert.equal((await call('PUT', '/api/settings', { nextReceiptNumber: 0 })).statusCode, 400);
    assert.equal((await call('PUT', '/api/settings', { contactEmail: 'neplatný' })).statusCode, 400);
    const companyName = `AF nastavení ${tag}`;
    assert.equal((await call('PUT', '/api/settings', { companyName, overdueGraceDays: 0 })).statusCode, 200);
    assert.equal((await call('PUT', '/api/settings', { address: 'Syntetická adresa' })).statusCode, 200);
    const settings = (await call('GET', '/api/settings')).json().data;
    assert.equal(settings.companyName, companyName);
    assert.equal(settings.address, 'Syntetická adresa');
    assert.equal(settings.overdueGraceDays, 0);

    // PP-28: archiv je dostupný a obnovitelný; kredit, aktivní pronájem a dluh ho blokují.
    assert.equal((await call('PATCH', `/api/customers/${aId}/archive`, {})).statusCode, 400, 'aktivní pronájem');
    const end = await call('PATCH', `/api/rentals/${rental.id}/return`, { returnedAt: today(), settlementMode: 'none' });
    assert.equal(end.statusCode, 200, end.body);
    assert.equal((await call('PATCH', `/api/customers/${aId}/archive`, {})).statusCode, 409, 'dluh ze starších měsíců');
    const c = await call('POST', '/api/customers', { name: `AF archiv ${tag}`, variableSymbol: '7010003' });
    assert.equal(c.statusCode, 201, c.body);
    const cId = c.json().data.id;
    const credit = await call('POST', '/api/finance/cash-payments', { customerId: cId, items: [], directAmount: '10', paymentDate: today(), receiptNumber: `AF-${tag}-CR` });
    assert.equal(credit.statusCode, 201, credit.body);
    assert.equal((await call('PATCH', `/api/customers/${cId}/archive`, {})).statusCode, 409, 'nevyčerpaný kredit');
    assert.equal((await call('POST', `/api/customers/${cId}/credit/refund`, { amount: '10', note:'Syntetický důvod vratky',paymentMethod: 'cash' })).statusCode, 200);
    assert.equal((await call('PATCH', `/api/customers/${cId}/archive`, {})).statusCode, 200);
    assert.ok(!(await call('GET', '/api/customers')).json().data.some((row: { id: string }) => row.id === cId));
    assert.ok((await call('GET', '/api/customers?includeArchived=true')).json().data.some((row: { id: string; isArchived: boolean }) => row.id === cId && row.isArchived));
    assert.equal((await call('PATCH', `/api/customers/${cId}/restore`, {})).statusCode, 200);
    assert.ok((await call('GET', '/api/customers')).json().data.some((row: { id: string }) => row.id === cId));
  } finally {
    await app.close(); await closeDatabase();
  }
});
