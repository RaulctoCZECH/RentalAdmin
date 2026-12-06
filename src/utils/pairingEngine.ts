import { canonicalBankAccount } from '../../server/src/shared/accounts';
import { formatCurrency } from './formatters';
import { isPayableSchedule } from './financeUtils';
import { unassignedPaymentAmount } from './paymentPresentation';
import {
  Customer,
  Device,
  PaymentSchedule,
  BankTransaction,
  MatchCandidate,
  MatchCandidateSchedule,
  BankTransactionStatus
} from '../types';
import { isBeyondBillingHorizon } from './financeUtils';

/**
 * Normalizes a bank account number for comparison (removes whitespace, normalizes prefixes)
 */
export function normalizeAccountNumber(acc?: string | null): string {
  if (!acc) return '';
  return canonicalBankAccount(acc) ?? acc.replace(/\s+/g, '').toLowerCase();
}

/**
 * Checks whether an account matches another account string
 */
export function isAccountMatch(acc1?: string, acc2?: string): boolean {
  if (!acc1 || !acc2) return false;
  const n1 = normalizeAccountNumber(acc1);
  const n2 = normalizeAccountNumber(acc2);
  return Boolean(canonicalBankAccount(acc1) && canonicalBankAccount(acc2) && n1 === n2);
}

/**
 * Normalizes text for string matching (lowercase, removes diacritics)
 */
export function normalizeText(text?: string | null): string {
  if (!text) return '';
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Finds all known accounts of a customer (primary, secondary array, and associated payers)
 */
export function getCustomerAllAccounts(customer: Customer): Array<{
  accountNumber: string;
  payerName: string;
  relationship?: string;
  isPrimary: boolean;
}> {
  const result: Array<{
    accountNumber: string;
    payerName: string;
    relationship?: string;
    isPrimary: boolean;
  }> = [];

  if (customer.bankAccount) {
    result.push({
      accountNumber: customer.bankAccount,
      payerName: customer.name,
      relationship: 'Hlavní firemní účet',
      isPrimary: true,
    });
  }

  if (customer.bankAccounts) {
    customer.bankAccounts.forEach((account) => {
      const accStr = typeof account === 'string' ? account : account.account;
      const accNote = typeof account === 'string' ? 'Sekundární účet klienta' : (account.note || 'Sekundární účet klienta');
      if (accStr && !result.some((r) => isAccountMatch(r.accountNumber, accStr))) {
        result.push({
          accountNumber: accStr,
          payerName: customer.name,
          relationship: accNote,
          isPrimary: false,
        });
      }
    });
  }

  if (customer.associatedAccounts) {
    customer.associatedAccounts.forEach((assoc) => {
      if (assoc.accountNumber && !result.some((r) => isAccountMatch(r.accountNumber, assoc.accountNumber))) {
        result.push({
          accountNumber: assoc.accountNumber,
          payerName: assoc.payerName || customer.name,
          relationship: assoc.relationship || 'Přidružený plátce',
          isPrimary: false,
        });
      }
    });
  }

  return result;
}

/**
 * Comprehensive analysis of a bank transaction against customers and schedules.
 * Calculates all matching candidates, their evidence reasons, score, and conservative recommendation.
 */
export function evaluateTransactionPairing(
  tx: BankTransaction,
  customers: Customer[],
  devices: Device[],
  schedules: PaymentSchedule[],
  options?: { autoPairByName?: boolean }
): {
  status: BankTransactionStatus;
  pairingReason?: string;
  pairingPriority?: 1 | 2 | 3 | 4;
  topCandidate?: MatchCandidate;
  candidates: MatchCandidate[];
} {
  if (tx.status === 'cancelled') return { status: 'cancelled', candidates: [] };
  const txAmount = unassignedPaymentAmount(tx);
  if (txAmount <= 0) return { status: tx.status, candidates: [] };
  const unpaidSchedules = schedules.filter((s) => isPayableSchedule(s) && !isBeyondBillingHorizon(s));
  const candidates: MatchCandidate[] = [];

  const normTxVs = tx.vs ? tx.vs.trim() : '';
  const normalizeVs = (value?: string) => value?.trim().replace(/^0+/, '') || '';
  const normTxVsKey = normalizeVs(normTxVs);
  const vsOwners = new Set<string>();
  if (normTxVsKey) {
    for (const customer of customers) {
      if (normalizeVs(customer.variableSymbol) === normTxVsKey) vsOwners.add(customer.id);
    }
    for (const schedule of unpaidSchedules) {
      if (normalizeVs(schedule.vs) === normTxVsKey) vsOwners.add(schedule.customerId);
    }
  }
  const ambiguousVs = Boolean(normTxVsKey) && vsOwners.size > 1;
  const accountOwners = customers.filter(customer => getCustomerAllAccounts(customer).some(account => isAccountMatch(account.accountNumber, tx.counterAccount)));
  const normTxMsg = normalizeText(tx.message);
  const normTxSender = normalizeText(tx.counterAccountName);
  const allowNameMatching = options?.autoPairByName ?? true;
  const exactAmountCustomerIds = new Set<string>();
  const stripLegalForms = (value: string) =>
    value.replace(/\b(?:spol\.\s*s\s*r\.\s*o\.?|s\.\s*r\.\s*o\.?|a\.\s*s\.?|v\.\s*o\.\s*s\.?|k\.\s*s\.?|o\.\s*p\.\s*s\.?|z\.\s*s\.?)\b/gi, ' ');

  // 1. Evaluate every customer with unpaid schedules
  customers.forEach((customer) => {
    const custSchedules = unpaidSchedules
      .filter((s) => s.customerId === customer.id)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate)); // oldest first

    if (custSchedules.length === 0) return;

    const allAccounts = getCustomerAllAccounts(customer);
    const matchedAccount = accountOwners.length === 1 ? allAccounts.find((acc) => isAccountMatch(acc.accountNumber, tx.counterAccount)) : undefined;

    // Name match checks
    const normCustName = normalizeText(customer.name);
    // Extract key name tokens (surnames or major words >= 3 chars, ignoring legal forms/titles)
    const nameTokens = `${stripLegalForms(customer.name || '')} ${stripLegalForms(customer.contactPerson ?? '')}`
      .split(/[\s,.-]+/)
      .map(normalizeText)
      .filter((t) => t.length >= 3 && !['spol', 'sro', 'ing', 'mgr', 'bc', 'mudr', 'judr', 'phdr', 'rndr', 'pan', 'pani'].includes(t));

    const hasNameInMessage =
      allowNameMatching &&
      ((normCustName.length >= 2 && normTxMsg.includes(normCustName)) ||
        (nameTokens.length > 0 && nameTokens.some((t) => normTxMsg.includes(t))));

    const hasSenderNameMatch =
      allowNameMatching &&
      ((normCustName.length >= 2 && normTxSender.includes(normCustName)) ||
        (nameTokens.length > 0 && nameTokens.some((t) => normTxSender.includes(t))));

    // VS match
    const vsMatchingSchedule = normTxVsKey && !ambiguousVs ? custSchedules.find((s) => normalizeVs(s.vs) === normTxVsKey) : undefined;
    const hasExactVs = Boolean(vsMatchingSchedule);

    // Exact single schedule amount match
    const exactAmountSchedule = custSchedules.find((s) => s.remainingAmount === txAmount);
    const hasAmountMatch = Boolean(exactAmountSchedule);

    // Multi-schedule coverage calculation (summing from oldest)
    let accumulated = 0;
    const multiCovered: typeof custSchedules = [];
    for (const sch of custSchedules) {
      if (accumulated + sch.remainingAmount <= txAmount) {
        accumulated += sch.remainingAmount;
        multiCovered.push(sch);
      }
    }
    const isMultiScheduleExact = multiCovered.length > 1 && accumulated === txAmount;

    // Build evidence reasons
    const reasons: string[] = [];
    let score = 0;
    let priority: 1 | 2 | 3 | 4 = 4;

    if (hasExactVs) {
      score += 100;
      priority = 1;
      reasons.push(`✓ Variabilní symbol (${normTxVs}) přesně odpovídá předpisu`);
    }

    if (matchedAccount) {
      score += 60;
      if (priority > 2) priority = 2;
      const relInfo = matchedAccount.relationship
        ? `${matchedAccount.relationship}: ${matchedAccount.payerName}`
        : matchedAccount.payerName;
      reasons.push(`✓ Bankovní účet je evidován u zákazníka (${relInfo})`);
    }

    if (hasSenderNameMatch) {
      score += 25;
      if (priority > 3) priority = 3;
      reasons.push(`✓ Jméno odesílatele odpovídá zákazníkovi ("${tx.counterAccountName}")`);
    }

    if (hasNameInMessage) {
      score += 25;
      if (priority > 3) priority = 3;
      reasons.push(`✓ Jméno zákazníka nalezeno ve zprávě pro příjemce`);
    }

    if (hasAmountMatch) {
      score += 20;
      reasons.push(`✓ Částka ${formatCurrency(txAmount)} přesně odpovídá otevřenému předpisu`);
    } else if (isMultiScheduleExact) {
      score += 30;
      const periodsStr = multiCovered.map((s) => s.period).join(' + ');
      reasons.push(`✓ Platba může pokrýt ${multiCovered.length} nezaplacené předpisy (${periodsStr})`);
    } else if (custSchedules.some((s) => s.remainingAmount > txAmount)) {
      reasons.push(`✓ Částka může sloužit jako částečná úhrada předpisu`);
    }

    reasons.push(`✓ Zákazník má aktuálně nezaplacený předpis (${custSchedules.length} otevřených)`);

    // Prepare matched schedules allocation proposal
    let matchedSchedulesProposal: MatchCandidateSchedule[] = [];
    let totalCovered = 0;

    if (vsMatchingSchedule) {
      const allocAmt = Math.min(txAmount, vsMatchingSchedule.remainingAmount);
      const dev = devices.find((d) => d.id === vsMatchingSchedule.deviceId);
      matchedSchedulesProposal.push({
        scheduleId: vsMatchingSchedule.id,
        period: vsMatchingSchedule.period,
        scheduledAmount: vsMatchingSchedule.scheduledAmount,
        remainingAmount: vsMatchingSchedule.remainingAmount,
        allocatedAmount: allocAmt,
        vs: vsMatchingSchedule.vs,
        deviceCode: dev?.code,
        deviceName: dev?.name,
      });
      totalCovered = allocAmt;
    } else if (exactAmountSchedule) {
      const dev = devices.find((d) => d.id === exactAmountSchedule.deviceId);
      matchedSchedulesProposal.push({
        scheduleId: exactAmountSchedule.id,
        period: exactAmountSchedule.period,
        scheduledAmount: exactAmountSchedule.scheduledAmount,
        remainingAmount: exactAmountSchedule.remainingAmount,
        allocatedAmount: txAmount,
        vs: exactAmountSchedule.vs,
        deviceCode: dev?.code,
        deviceName: dev?.name,
      });
      totalCovered = txAmount;
    } else if (isMultiScheduleExact) {
      matchedSchedulesProposal = multiCovered.map((sch) => {
        const dev = devices.find((d) => d.id === sch.deviceId);
        return {
          scheduleId: sch.id,
          period: sch.period,
          scheduledAmount: sch.scheduledAmount,
          remainingAmount: sch.remainingAmount,
          allocatedAmount: sch.remainingAmount,
          vs: sch.vs,
          deviceCode: dev?.code,
          deviceName: dev?.name,
        };
      });
      totalCovered = accumulated;
    } else {
      // Default to oldest unpaid schedule
      const primarySch = custSchedules[0];
      const allocAmt = Math.min(txAmount, primarySch.remainingAmount);
      const dev = devices.find((d) => d.id === primarySch.deviceId);
      matchedSchedulesProposal.push({
        scheduleId: primarySch.id,
        period: primarySch.period,
        scheduledAmount: primarySch.scheduledAmount,
        remainingAmount: primarySch.remainingAmount,
        allocatedAmount: allocAmt,
        vs: primarySch.vs,
        deviceCode: dev?.code,
        deviceName: dev?.name,
      });
      totalCovered = allocAmt;
    }

    // Determine confidence & suggested action
    let isRecommended = false;
    let suggestedAction: 'auto_pair' | 'requires_confirmation' | 'manual_review' = 'manual_review';
    let confidenceText = 'Nízká shoda';

    if (hasExactVs) {
      isRecommended = true;
      confidenceText = 'Vysoká shoda (VS)';
      suggestedAction = 'auto_pair';
    } else if (matchedAccount && (hasAmountMatch || isMultiScheduleExact)) {
      isRecommended = true;
      confidenceText = 'Vysoká shoda (Účet + Částka)';
      suggestedAction = 'auto_pair';
    } else if (matchedAccount) {
      isRecommended = true;
      confidenceText = 'Střední shoda (Známý účet plátce)';
      suggestedAction = 'requires_confirmation';
    } else if ((hasNameInMessage || hasSenderNameMatch) && (hasAmountMatch || isMultiScheduleExact)) {
      isRecommended = true;
      confidenceText = 'Doporučená shoda (Text + Částka)';
      suggestedAction = 'requires_confirmation';
    } else if (hasAmountMatch) {
      // Amount match alone is NEVER enough to recommend with high confidence
      confidenceText = 'Pouze shoda částky';
      suggestedAction = 'manual_review';
    }

    // Only include candidate if there is at least one non-trivial piece of evidence
    if (hasExactVs || matchedAccount || hasNameInMessage || hasSenderNameMatch || hasAmountMatch || isMultiScheduleExact) {
      if (hasAmountMatch || isMultiScheduleExact) {
        exactAmountCustomerIds.add(customer.id);
      }
      candidates.push({
        customerId: customer.id,
        customerName: customer.name,
        customerIc: customer.ic || customer.ico,
        score,
        isRecommended,
        priority,
        reasons,
        matchedSchedules: matchedSchedulesProposal,
        totalCoveredAmount: totalCovered,
        isMultiSchedule: matchedSchedulesProposal.length > 1,
        suggestedAction,
        matchedAccount,
        confidenceText,
      });
    }
  });

  // Sort candidates by score descending
  candidates.sort((a, b) => b.score - a.score);

  const topCandidate = candidates[0];

  // ----------------------------------------------------
  // CONSERVATIVE PAIRING DECISION ENGINE
  // ----------------------------------------------------

  // Rule: Check if multiple top candidates have equal score/ambiguity
  // PRIORITA 1 — VARIABILNÍ SYMBOL
  if (normTxVsKey) {
    if (ambiguousVs) {
      return {
        status: 'requires_confirmation',
        pairingReason: `Konflikt VS: Variabilní symbol ${normTxVs} patří více zákazníkům`,
        pairingPriority: 1,
        topCandidate,
        candidates,
      };
    }
    const schedulesWithVs = unpaidSchedules.filter((s) => normalizeVs(s.vs) === normTxVsKey);
    if (schedulesWithVs.length === 1 && topCandidate && topCandidate.matchedSchedules.length > 0) {
      const sch = schedulesWithVs[0];
      const isPartial = txAmount < sch.remainingAmount;
      return {
        status: isPartial ? 'partially_allocated' : 'paired',
        pairingReason: `P1: Jednoznačná shoda variabilního symbolu (VS ${normTxVs})`,
        pairingPriority: 1,
        topCandidate,
        candidates,
      };
    } else if (schedulesWithVs.length > 1) {
      // Conflict: Multiple schedules with same VS!
      return {
        status: 'requires_confirmation',
        pairingReason: `Konflikt VS: Nalezeno ${schedulesWithVs.length} předpisů se stejným VS ${normTxVs}`,
        pairingPriority: 1,
        topCandidate,
        candidates,
      };
    }
  }

  // PRIORITA 2 — ZNÁMÝ BANKOVNÍ ÚČET + ČÁSTKA
  if (topCandidate && topCandidate.matchedAccount && exactAmountCustomerIds.has(topCandidate.customerId)) {
    // Check if another customer also has this account
    const accountsMatching = candidates.filter((c) => c.matchedAccount);
    if (accountsMatching.length === 1) {
      const rel = topCandidate.matchedAccount.relationship
        ? `${topCandidate.matchedAccount.relationship}: `
        : '';
      const payer = topCandidate.matchedAccount.payerName || topCandidate.customerName;
      return {
        status: 'paired',
        pairingReason: `P2: Shoda známého účtu plátce (${rel}${payer}, ${topCandidate.matchedAccount.accountNumber}) a částky ${formatCurrency(txAmount)}`,
        pairingPriority: 2,
        topCandidate,
        candidates,
      };
    } else if (accountsMatching.length > 1) {
      return {
        status: 'requires_confirmation',
        pairingReason: `Účet plátce je evidován u více zákazníků (${accountsMatching.length} kandidátů)`,
        pairingPriority: 2,
        topCandidate,
        candidates,
      };
    }
  }

  // PRIORITA 3 — TEXTOVÁ SHODA + ČÁSTKA
  if (
    topCandidate &&
    topCandidate.priority === 3 &&
    topCandidate.score >= 45
  ) {
    return {
      status: 'requires_confirmation',
      pairingReason: `P3: Textová shoda jména ve zprávě/odesílateli a částky — vyžaduje potvrzení`,
      pairingPriority: 3,
      topCandidate,
      candidates,
    };
  }

  // PRIORITA 4 — OSTATNÍ / NIKDY NEPÁROVAT POUZE PODLE ČÁSTKY
  // Even if 1 or more candidates have matching amounts, if there is no VS, no known account, and no text match -> UNASSIGNED
  return {
    status: 'unassigned',
    pairingReason: undefined,
    pairingPriority: 4,
    topCandidate,
    candidates,
  };
}
