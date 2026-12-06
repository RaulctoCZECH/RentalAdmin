import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { formatRealIco } from '../src/shared/ico.js';
import { todayInPrague } from '../src/shared/dates.js';
import {
  czechCount,
  czechCountGenitive,
  czechPluralForm,
  formatCurrency,
  formatDate,
  formatPeriod,
  formatPhone,
  wholeCrownsError,
} from '../../src/utils/formatters.js';
import { sortRows } from '../../src/hooks/useTableSort.js';
import { matchesScheduleMethod } from '../../src/utils/historyFilters.js';
import {
  lastValidPaymentDate,
  paymentConfirmationNumber,
  schedulePaymentMethod,
} from '../../src/utils/paymentPresentation.js';
import { customerPaymentHistory } from '../../src/utils/customerPaymentHistory.js';
import type { BankTransaction, PaymentAllocation, PaymentSchedule } from '../../src/types.js';

test('formatRealIco strips synthetic FO- identifiers and preserves real IČO values', () => {
  assert.equal(formatRealIco('FO-123456'), undefined);
  assert.equal(formatRealIco(' fo-abc-999 '), undefined);
  assert.equal(formatRealIco('12345678'), '12345678');
  assert.equal(formatRealIco(' 00123456 '), '00123456');
  assert.equal(formatRealIco(null), undefined);
});

test('formatters cover Czech plurals, phones, currency -0/NaN, Prague dates, periods, and crown caps', () => {
  assert.equal(czechPluralForm(1, 'dlužník', 'dlužníci', 'dlužníků'), 'dlužník');
  assert.equal(czechPluralForm(2, 'dlužník', 'dlužníci', 'dlužníků'), 'dlužníci');
  assert.equal(czechPluralForm(5, 'dlužník', 'dlužníci', 'dlužníků'), 'dlužníků');
  assert.equal(czechPluralForm(21, 'dlužník', 'dlužníci', 'dlužníků'), 'dlužníků');
  assert.equal(czechCount(21, 'platba', 'platby', 'plateb'), '21 plateb');
  assert.equal(czechCountGenitive(1, 'zákazníka', 'zákazníků'), '1 zákazníka');
  assert.equal(czechCountGenitive(21, 'zákazníka', 'zákazníků'), '21 zákazníků');

  assert.equal(formatPhone('+420 777 123 456'), '+420 777 123 456');
  assert.equal(formatPhone('00420 777 123 456'), '+420 777 123 456');
  assert.equal(formatPhone('420777123456'), '+420777123456');
  assert.equal(formatPhone('777 123 456'), '+420 777 123 456');
  assert.equal(formatPhone('—'), '—');
  assert.equal(formatPhone('-'), '-');

  assert.equal(formatCurrency(-0.4), '0 Kč');
  assert.equal(formatCurrency(Number.NaN), '0 Kč');

  assert.equal(formatDate('2026-02-30'), '2026-02-30');
  assert.equal(formatDate('2026-03-28T23:30:00Z'), '29. 3. 2026');
  assert.equal(formatPeriod('2026-13'), '2026-13');
  assert.equal(formatPeriod('2026-03'), 'Březen 2026');
  assert.equal(formatPeriod('ODKUP'), 'Odkup (jednorázově)');

  assert.equal(wholeCrownsError('9999999999'), null);
  assert.ok(wholeCrownsError('10000000000'));
  assert.ok(wholeCrownsError('12.5'));
  assert.ok(wholeCrownsError('-1'));
});

test('sortRows distinguishes Czech accents, pushes NaN/empty to the end, and ignores missing accessors', () => {
  const rows = [
    { name: 'Cíl', score: 10 },
    { name: 'Čáp', score: Number.NaN },
    { name: 'Cesta', score: 2 },
  ];

  const byName = sortRows(rows, { key: 'name', direction: 'asc' }, { name: r => r.name, score: r => r.score });
  assert.deepEqual(byName.map(r => r.name), ['Cesta', 'Cíl', 'Čáp']);

  const byScore = sortRows(rows, { key: 'score', direction: 'asc' }, { name: r => r.name, score: r => r.score });
  assert.deepEqual(byScore.map(r => r.name), ['Cesta', 'Cíl', 'Čáp']);

  const invalidKey = sortRows(rows, { key: 'unknown' as 'name', direction: 'asc' }, { name: r => r.name, score: r => r.score });
  assert.deepEqual(invalidKey, rows);
});

test('credit payment presentation, historyFilters, confirmation numbers, and customer history edge cases', () => {
  const creditOnlySchedule: PaymentSchedule = {
    id: 'sch-credit',
    customerId: 'cust-1',
    deviceId: 'dev-1',
    period: '2026-11',
    dueDate: '2026-11-15',
    scheduledAmount: 1000,
    paidAmount: 1000,
    remainingAmount: 0,
    status: 'paid',
    lastPaymentDate: '2026-11-14',
    vs: '1001',
  };
  assert.equal(schedulePaymentMethod(creditOnlySchedule, [], []), 'Kredit');
  assert.equal(lastValidPaymentDate(creditOnlySchedule, [], []), '2026-11-14');
  assert.equal(matchesScheduleMethod(creditOnlySchedule, 'bank', [], []), false);

  const mixedSchedule: PaymentSchedule = {
    ...creditOnlySchedule,
    id: 'sch-mixed',
    paidAmount: 1000,
    remainingAmount: 0,
  };
  const cashTx: BankTransaction = {
    id: 'tx-cash-mix',
    date: '2026-11-12',
    amount: 400,
    counterAccount: 'POKLADNA',
    vs: '',
    status: 'paired',
    paymentType: 'cash',
    allocations: [],
  };
  const cashAlloc: PaymentAllocation = {
    id: 'alloc-cash-mix',
    bankTransactionId: 'tx-cash-mix',
    paymentScheduleId: 'sch-mixed',
    customerId: 'cust-1',
    deviceId: 'dev-1',
    amount: 400,
    allocatedAt: '2026-11-12',
    paymentType: 'cash',
  };
  assert.equal(schedulePaymentMethod(mixedSchedule, [cashAlloc], [cashTx]), 'Kombinovaně');

  const unpaidSchedule: PaymentSchedule = {
    ...creditOnlySchedule,
    id: 'sch-unpaid',
    paidAmount: 0,
    remainingAmount: 1000,
    status: 'unpaid',
    lastPaymentDate: '2026-11-01',
  };
  assert.equal(schedulePaymentMethod(unpaidSchedule, [], []), '—');
  assert.equal(lastValidPaymentDate(unpaidSchedule, [], []), undefined);
  assert.equal(matchesScheduleMethod(unpaidSchedule, 'bank', [], []), true);

  const awaitingTx: BankTransaction = {
    id: '123456',
    date: '2026-11-15',
    amount: 1000,
    counterAccount: '19-1/0800',
    vs: '1001',
    status: 'requires_confirmation',
    paymentType: 'bank',
    customerId: 'cust-1',
    allocations: [],
  };
  assert.equal(paymentConfirmationNumber({ ...awaitingTx, status: 'unassigned' }), undefined);
  assert.equal(paymentConfirmationNumber(awaitingTx), undefined);

  const pairedBankTx: BankTransaction = {
    id: 'tx-bank-hist',
    date: '2026-11-10',
    amount: 1000,
    counterAccount: '19-1/0800',
    vs: '1001',
    status: 'paired',
    paymentType: 'bank',
    customerId: 'cust-1',
    allocations: [
      {
        id: 'alloc-hist',
        bankTransactionId: 'tx-bank-hist',
        paymentScheduleId: 'sch-credit',
        customerId: 'cust-1',
        deviceId: '',
        amount: 1000,
        allocatedAt: '2026-11-10',
      },
    ],
  };

  const bankHistory = customerPaymentHistory(
    [],
    [creditOnlySchedule],
    [],
    'cust-1',
    'bank',
    'dev-1',
    { key: 'date', direction: 'desc' },
    [awaitingTx, pairedBankTx],
  );
  assert.equal(bankHistory.length, 1);
  assert.equal(bankHistory[0].id, 'transaction-tx-bank-hist');
  assert.equal(bankHistory[0].deviceId, 'dev-1');
});

test('API integration: clearing customer address clears structured fields and FO- IČO stays off PPD/VPD', { skip: process.env.AUDIT_INTEGRATION !== '1' }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { buildApp } = await import('../src/index.js');
  const { db, closeDatabase } = await import('../src/db/index.js');
  const { users } = await import('../src/db/schema.js');

  const app = await buildApp();
  await app.ready();

  const email = `${randomUUID()}@audit.invalid`;
  const password = randomUUID();
  await db.insert(users).values({
    email,
    passwordHash: await hash(password),
    role: 'admin',
    fullName: 'Audit Admin',
  });

  try {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password },
    });
    assert.equal(loginRes.statusCode, 200);
    const sessionId = loginRes.cookies.find(c => c.name === 'sessionId')?.value;
    assert.ok(sessionId);

    const req = <T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown) =>
      app.inject({
        method,
        url,
        ...(payload !== undefined ? { payload: payload as object } : {}),
        cookies: { sessionId },
        ...(method !== 'GET' ? { headers: { 'idempotency-key': randomUUID() } } : {}),
      }).then(res => ({
        status: res.statusCode,
        body: (res.body ? res.json() : null) as { success?: boolean; data?: T } & T,
      }));

    // 1. Address clearing on PUT /api/customers/:id
    const createdAddrCustomer = await req<{ id: string }>('POST', '/api/customers', {
      name: `Firma Adresa ${randomUUID().slice(0, 6)}`,
      phone: '777111222',
      street: 'Hlavní 1',
      city: 'Praha',
      zip: '11000',
      address: 'Hlavní 1, 11000 Praha',
    });
    assert.equal(createdAddrCustomer.status, 201);
    const addrId = createdAddrCustomer.body.data?.id ?? createdAddrCustomer.body.id;

    const cleared = await req<{ address?: string | null; street?: string | null; city?: string | null; zip?: string | null }>('PUT', `/api/customers/${addrId}`, {
      name: 'Firma Adresa Upravená',
      address: '',
    });
    assert.equal(cleared.status, 200);
    const clearedData = cleared.body.data ?? cleared.body;
    assert.equal(clearedData.street, null);
    assert.equal(clearedData.city, null);
    assert.equal(clearedData.zip, null);
    assert.equal(clearedData.address || '', '');

    // 2. Archive & restore return full Customer DTOs
    const archived = await req<{ status?: string }>('PATCH', `/api/customers/${addrId}/archive`);
    assert.equal(archived.status, 200);
    assert.equal((archived.body.data ?? archived.body).status, 'archived');

    const restored = await req<{ status?: string }>('PATCH', `/api/customers/${addrId}/restore`);
    assert.equal(restored.status, 200);
    assert.equal((restored.body.data ?? restored.body).status, 'inactive');

    // 3. Natural person FO-... IČO never appears on PPD or VPD receiptSnapshot
    const foCustomerRes = await req<{ id: string; ico?: string }>('POST', '/api/customers', {
      firstName: 'Jana',
      lastName: 'Občanská',
      phone: '777333444',
    });
    assert.equal(foCustomerRes.status, 201);
    const foCustomer = foCustomerRes.body.data ?? foCustomerRes.body;
    assert.match(foCustomer.ico || '', /^FO-/);

    const eqRes = await req<{ id: string }>('POST', '/api/equipment', {
      name: `Zařízení FO ${randomUUID().slice(0, 6)}`,
      type: 'Tiskárna',
    });
    assert.equal(eqRes.status, 201);
    const eqId = (eqRes.body.data ?? eqRes.body).id;

    const today = todayInPrague();
    const rentalRes = await req<{ schedules: Array<{ id: string }> }>('POST', '/api/rentals', {
      customerId: foCustomer.id,
      equipmentId: eqId,
      monthlyPrice: '1000',
      startDate: today,
      firstMonthMode: 'full',
      billingDayInMonth: 15,
    });
    assert.equal(rentalRes.status, 201);
    const scheduleId = (rentalRes.body.data ?? rentalRes.body).schedules[0].id;

    const ppdRes = await req<{ receiptSnapshot?: { payerIc?: string | null } }>('POST', '/api/finance/cash-payments', {
      customerId: foCustomer.id,
      items: [{ scheduleId, amount: 1000 }],
      directAmount: 1500,
      paymentDate: today,
      note: 'PPD test FO IČO',
    });
    assert.equal(ppdRes.status, 201);
    const ppd = ppdRes.body.data ?? ppdRes.body;
    assert.doesNotMatch(ppd.receiptSnapshot?.payerIc || '', /^FO-/i);
    assert.equal(ppd.receiptSnapshot?.payerIc || '', '');

    const vpdRes = await req<{ ledgerEntry?: { receiptSnapshot?: { payerIc?: string | null } } }>('POST', `/api/customers/${foCustomer.id}/credit/refund`, {
      amount: 500,
      paymentMethod: 'cash',
      note: 'VPD test FO IČO',
    });
    assert.equal(vpdRes.status, 200);
    const vpd = vpdRes.body.data ?? vpdRes.body;
    assert.doesNotMatch(vpd.ledgerEntry?.receiptSnapshot?.payerIc || '', /^FO-/i);
    assert.equal(vpd.ledgerEntry?.receiptSnapshot?.payerIc || '', '');
  } finally {
    await app.close();
    await closeDatabase();
  }
});

test('api client handles AbortSignal isolation, inFlight/Idempotency-Key reuse, logout clearing, and /2fa/disable 401 guard', async () => {
  const { build } = await import('esbuild');
  const { dirname, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const entry = resolve(dirname(fileURLToPath(import.meta.url)), '../../src/api/client.ts');
  const bundled = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    define: { 'import.meta.env': '{"VITE_API_URL":""}' },
  });
  const code = bundled.outputFiles[0]?.text;
  assert.ok(code);
  const clientMod = await import(`data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`) as {
    api: {
      get: <T>(endpoint: string, options?: RequestInit) => Promise<T>;
      put: <T>(endpoint: string, data: unknown) => Promise<T>;
      post: <T, TBody = unknown>(endpoint: string, data?: TBody, options?: RequestInit) => Promise<T>;
    };
    clearPendingIdempotencyKeys: () => void;
  };

  const origFetch = globalThis.fetch;
  const origWindow = globalThis.window;
  const origSessionStorage = globalThis.sessionStorage;

  const store = new Map<string, string>();
  const dispatchedEvents: string[] = [];
  const calls: Array<{ url: string; method: string; idempotencyKey: string | null }> = [];

  type FetchHandler = (url: string, init?: RequestInit) => Promise<Response>;
  let fetchHandler: FetchHandler = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { dispatchEvent: (ev: Event) => { dispatchedEvents.push(ev.type); return true; } },
  });
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      get length() { return store.size; },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method ?? 'GET', idempotencyKey: headers.get('Idempotency-Key') });
    return fetchHandler(url, init);
  }) as typeof fetch;

  try {
    // 1. Aborting GET with signal must not abort concurrent identical GET
    let releaseSecond!: () => void;
    const secondBarrier = new Promise<void>((r) => { releaseSecond = r; });
    fetchHandler = (_url, init) => new Promise<Response>((resolveResp, rejectResp) => {
      if (init?.signal) {
        if (init.signal.aborted) {
          rejectResp(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          return;
        }
        init.signal.addEventListener('abort', () => {
          rejectResp(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        }, { once: true });
        return;
      }
      void secondBarrier.then(() => resolveResp(new Response(JSON.stringify({ companyName: 'Test' }), { status: 200 })));
    });
    const ac = new AbortController();
    const pAborted = clientMod.api.get('/settings', { signal: ac.signal });
    const pConcurrent = clientMod.api.get<{ companyName: string }>('/settings');
    ac.abort();
    releaseSecond();
    await assert.rejects(pAborted, (err: Error) => err.name === 'AbortError');
    assert.deepEqual(await pConcurrent, { companyName: 'Test' });

    // 2. Concurrent double-submit shares inFlight & Idempotency-Key; 500 retry preserves key; clearPendingIdempotencyKeys resets it
    calls.length = 0;
    fetchHandler = async () => new Response(JSON.stringify({ error: 'Dočasná chyba serveru' }), { status: 500 });
    await assert.rejects(Promise.all([
      clientMod.api.put('/customers/cust-idem', { name: 'Test' }),
      clientMod.api.put('/customers/cust-idem', { name: 'Test' }),
    ]));
    assert.equal(calls.length, 1);
    const firstKey = calls[0].idempotencyKey;
    assert.ok(firstKey);

    fetchHandler = async () => new Response(JSON.stringify({ id: 'cust-idem', name: 'Test' }), { status: 200 });
    await clientMod.api.put('/customers/cust-idem', { name: 'Test' });
    assert.equal(calls.length, 2);
    assert.equal(calls[1].idempotencyKey, firstKey);

    // Put back a pending 500 failure and test clearPendingIdempotencyKeys()
    fetchHandler = async () => new Response(JSON.stringify({ error: 'Chyba 500' }), { status: 500 });
    await assert.rejects(clientMod.api.put('/customers/cust-idem', { name: 'Test 2' }));
    const keyBeforeLogout = calls[2].idempotencyKey;
    assert.ok(store.size >= 1);
    clientMod.clearPendingIdempotencyKeys();
    assert.equal(store.size, 0);
    fetchHandler = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
    await clientMod.api.put('/customers/cust-idem', { name: 'Test 2' });
    assert.notEqual(calls[3].idempotencyKey, keyBeforeLogout);

    // 3. 401 on /auth/2fa/disable wrong code stays silent vs 401 on /auth/password dispatches rental:unauthorized
    dispatchedEvents.length = 0;
    fetchHandler = async (url) => {
      if (url.endsWith('/auth/2fa/disable')) {
        return new Response(JSON.stringify({ error: 'Nesprávný ověřovací nebo obnovovací kód.' }), { status: 401 });
      }
      return new Response(JSON.stringify({ error: 'Relace vypršela.' }), { status: 401 });
    };
    await assert.rejects(clientMod.api.post('/auth/2fa/disable', { password: 'x', code: '000000' }));
    assert.deepEqual(dispatchedEvents, []);
    await assert.rejects(clientMod.api.post('/auth/password', { currentPassword: 'x', newPassword: 'y' }));
    assert.deepEqual(dispatchedEvents, ['rental:unauthorized']);
  } finally {
    globalThis.fetch = origFetch;
    if (origWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
    }
    if (origSessionStorage === undefined) {
      delete (globalThis as Record<string, unknown>).sessionStorage;
    } else {
      Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: origSessionStorage });
    }
  }
});
