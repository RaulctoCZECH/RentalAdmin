import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculateCustomerDebt, getCurrentBillingPeriod, isPayableSchedule, isActuallyPaidSchedule, isCurrentDebtSchedule } from '../../src/utils/financeUtils.js';
import { evaluateTransactionPairing, getCustomerAllAccounts, isAccountMatch } from '../../src/utils/pairingEngine.js';
import { formatPhone } from '../../src/utils/formatters.js';
import { matchesScheduleMethod } from '../../src/utils/historyFilters.js';
import { StatusBadge } from '../../src/components/common/StatusBadge.js';
import { documentValidationError, MAX_DOCUMENT_BYTES } from '../src/shared/documentPolicy.js';
import { rentalAttachmentSchema } from '../src/shared/contracts.js';
import { terminationRentCents } from '../src/services/terminationSettlement.service.js';
import type { PaymentSchedule, Customer, BankTransaction, PaymentAllocation } from '../../src/types.js';

const active: PaymentSchedule = { id:'active', customerId:'qa', deviceId:'device', rentalId:'rent', period:'2026-09', dueDate:'2026-09-15', vs:'12345', scheduledAmount:620, remainingAmount:620, paidAmount:0, status:'overdue' };
const cancelled: PaymentSchedule = { ...active, id:'cancelled', period:'2026-10', dueDate:'2026-10-15', scheduledAmount:3100, remainingAmount:3100, status:'cancelled' };
const customer = { id:'qa', name:'QA Customer', variableSymbol:'12345', bankAccounts:[], associatedAccounts:[] } as unknown as Customer;
const transaction = { id:'tx', amount:620, vs:'12345', message:'', date:'2026-10-04', counterAccount:'19-2000145399/0800', status:'unassigned', allocations:[] } as BankTransaction;

test('storno with legacy non-zero balance is neither payable nor debt; 620 + cancelled 3100 = 620', () => {
  assert.equal(isPayableSchedule(cancelled), false);
  assert.equal(isCurrentDebtSchedule(cancelled), false);
  assert.equal(calculateCustomerDebt('qa',[active,cancelled],'2026-10').totalDebtAmount,620);
  const result=evaluateTransactionPairing(transaction,[customer],[],[active,cancelled]);
  assert.ok(result.candidates.length > 0);
  assert.doesNotMatch(JSON.stringify(result.candidates), /"scheduleId":"cancelled"/);
  assert.equal(evaluateTransactionPairing(transaction,[customer],[],[cancelled]).candidates.length,0);
});
test('open balances use the prescription month for inclusion and the due date for arrears', () => {
  const current = getCurrentBillingPeriod();
  const deferred = { ...active, period: '2000-01', dueDate: '2999-01-15' };
  const future = { ...active, period: '2999-01', dueDate: '2000-01-15' };
  const buyout = { ...active, period: 'ODKUP', dueDate: '2000-02-15' };
  const debt = calculateCustomerDebt('qa', [deferred, future, buyout, cancelled], current);
  assert.equal(isCurrentDebtSchedule(future), false);
  assert.equal(debt.totalDebtAmount, 1240);
  assert.equal(debt.inTermDebtAmount, 620);
  assert.equal(debt.overdueDebtAmount, 620);
  assert.equal(debt.oldestDebtPeriod, '2000-02');
  assert.equal(calculateCustomerDebt('qa', [deferred], current).badgeType, 'in_term');
});

test('waived and cancelled prescriptions are not presented as actually paid', () => {
  assert.equal(isActuallyPaidSchedule({...active,scheduledAmount:0,remainingAmount:0,status:'paid'}),false);
  assert.equal(isActuallyPaidSchedule({...cancelled,remainingAmount:0}),false);
  assert.equal(isActuallyPaidSchedule({...active,paidAmount:620,remainingAmount:0,status:'paid'}),true);
  assert.equal(isActuallyPaidSchedule({...active,paidAmount:620,remainingAmount:0,status:'prepaid'}),true);
  assert.equal(isActuallyPaidSchedule({...active,scheduledAmount:0,remainingAmount:0,status:'waived'}),false);
});
test('matching has no deleted account when authoritative and legacy representations are cleared', () => {
  const other='123456789/0100';
  const accounts=getCustomerAllAccounts({...customer,bankAccount:undefined,bankAccounts:[{id:'keep',account:other}],associatedAccounts:[]});
  assert.deepEqual(accounts.map(a=>a.accountNumber),[other]);
});
test('cancelled cash allocation does not put a prescription in active cash filter', () => {
  const allocation={paymentScheduleId:active.id,bankTransactionId:transaction.id,paymentType:'cash'} as PaymentAllocation;
  const cancelledPayment={...transaction,status:'cancelled' as const,paymentType:'cash' as const};
  assert.equal(matchesScheduleMethod(active,'cash',[allocation],[cancelledPayment]),false);
  assert.equal(matchesScheduleMethod(active,'bank',[allocation],[cancelledPayment]),true);
});
test('15–20 September inclusive stays 6/30 of 3100 = 620', () => {
  assert.equal(terminationRentCents('3100',1,'prorated',new Date('2026-09-20T00:00:00Z'),'2026-09-15'),62000n);
});
test('shared badges keep cancelled red, stock/waived gray and waiting amber with text', () => {
  const semanticClass: Record<string, string> = { rose: 'text-danger', slate: 'text-ink-secondary', amber: 'text-warning' };
  for(const [type,status,label,color,amount] of [
    ['schedule','cancelled','Storno','rose',3100], ['transaction','cancelled','Stornováno','rose',undefined],
    ['device','available','Skladem','slate',undefined], ['schedule','unpaid','Čeká na úhradu','amber',620],
    ['schedule','paid','Odpuštěno','slate',0], ['transaction','unassigned','K vyřízení','amber',undefined],
  ] as const){
    const html=renderToStaticMarkup(createElement(StatusBadge,{type,status,scheduledAmount:amount}));
    assert.ok(html.includes(label));
    assert.ok(html.includes(semanticClass[color]) || html.includes(`text-${color}-`));
  }
});
test('DOC/DOCX rejected across direct uploads and rental attachment contracts', () => {
  for(const ext of ['doc','docx']){
    assert.ok(documentValidationError({fileName:`qa.${ext}`,fileSizeBytes:1}));
    assert.equal(rentalAttachmentSchema.safeParse({fileName:`qa.${ext}`,fileUrl:'data:application/pdf;base64,JVBERi0='}).success,false);
  }
});
test('10 MB boundary checks both declared size and actual base64 bytes', () => {
  assert.equal(documentValidationError({fileName:'qa.pdf',mimeType:'application/pdf',fileSizeBytes:MAX_DOCUMENT_BYTES}),null);
  assert.match(documentValidationError({fileName:'qa.pdf',fileSizeBytes:MAX_DOCUMENT_BYTES+1})!,/10 MB/);
  for(const size of [MAX_DOCUMENT_BYTES,MAX_DOCUMENT_BYTES+1]){
    const data='data:application/pdf;base64,'+Buffer.alloc(size).toString('base64');
    assert.equal(documentValidationError({fileName:'qa.pdf',fileSizeBytes:1,fileUrl:data})===null,size===MAX_DOCUMENT_BYTES);
  }
});

test('ambiguous symbols and different bank account prefixes never justify automatic pairing', () => {
  assert.equal(isAccountMatch('19-123456/0100','123456/0100'),false);
  const second={...customer,id:'other',variableSymbol:customer.variableSymbol,name:'Jiný zákazník'};
  const schedules=[{...active,vs:'12345'},{...active,id:'other-schedule',customerId:'other',vs:'12345'}];
  const result=evaluateTransactionPairing({...transaction,vs:'12345',counterAccount:''},[customer,second],[],schedules);
  assert.equal(result.candidates.some(candidate=>candidate.suggestedAction==='auto_pair'),false);
});

test('archived customer placeholder never displays a Czech country code', () => {
  assert.equal(formatPhone('—'), '');
  assert.equal(formatPhone(''), '');
  assert.equal(formatPhone('777 000 111'), '+420 777 000 111');
});
