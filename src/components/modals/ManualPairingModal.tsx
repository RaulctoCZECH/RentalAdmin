import { createPortal } from 'react-dom';
import { useAuth, useCan } from '../../context/AuthContext';
import './modal-workspace.css';
import { isPayableSchedule, isBeyondBillingHorizon } from '../../utils/financeUtils';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Search,
  CreditCard,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { czechCount, wholeCrownsError } from '../../utils/formatters';
import { matchesSearch } from '../../utils/search';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';

export const ManualPairingModal: React.FC = () => {
  const can = useCan();
  const {
    pairingTransaction,
    setPairingTransaction,
    customers,
    allCustomers,
    devices,
    schedules,
    transactions,
    allocateTransactionToMultipleSchedules,
    formatCurrency,
    formatDate,
    formatPeriod,
    addToast
  } = useApp();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState<boolean>(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const submitLock = useRef(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const customerMenuRef = useRef<HTMLDivElement>(null);
  const isOpen = Boolean(pairingTransaction);
  const confirmClose = useDirtyForm(modalRef, () => { if (!submitLock.current) setPairingTransaction(null); }, isOpen);
  const requestClose = () => {
    if (!submitLock.current && !isSubmitting) void confirmClose();
  };

  // Multi-schedule allocation selections: map of scheduleId -> amount
  const [allocationsMap, setAllocationsMap] = useState<{ [scheduleId: string]: number }>({});
  const [allocationNote, setAllocationNote] = useState<string>('');
  const [crownError, setCrownError] = useState('');
  const [invalidAmountDrafts, setInvalidAmountDrafts] = useState<Record<string, string>>({});
  const [amountErrors, setAmountErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState(false);

  // "Pamatovat si tento bankovní účet" state
  const mayCreditRemainder = useAuth().user?.role === 'admin';
  const canMatchCustomer = useCan()('customers.matching');
  const mayRememberAccount = mayCreditRemainder && canMatchCustomer;
  const [rememberAccount, setRememberAccount] = useState<boolean>(false);
  const [rememberPayerName, setRememberPayerName] = useState<string>('');
  const [rememberRelationship, setRememberRelationship] = useState<string>('Přidružený plátce');

  const topCandidate = pairingTransaction?.matchSuggestion;

  const fifoAutoApplied = useRef(false);

  // Initialize form once per opened transaction ID
  const initializedTxIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pairingTransaction) {
      initializedTxIdRef.current = null;
      fifoAutoApplied.current = false;
      return;
    }
    if (initializedTxIdRef.current === pairingTransaction.id) return;
    initializedTxIdRef.current = pairingTransaction.id;
    fifoAutoApplied.current = false;

    confirmClose.markClean();
    setSubmitError(false);
    setRememberAccount(false);
    setInvalidAmountDrafts({});
    setRememberPayerName(pairingTransaction.counterAccountName || '');
    setRememberRelationship('Přidružený plátce');
    const allocatedCustomerId = pairingTransaction.customerId ?? pairingTransaction.allocations[0]?.customerId;
    const knownCustomer = allCustomers.find(customer => customer.id === allocatedCustomerId);
    if (knownCustomer || topCandidate) {
      setSelectedCustomerId(knownCustomer?.id ?? topCandidate!.customerId);
      setCustomerSearchQuery(knownCustomer?.name ?? topCandidate!.customerName);

      setAllocationsMap({});
      setAllocationNote('');
      setAmountErrors({});
      setCrownError('');
    } else {
      setSelectedCustomerId('');
      setCustomerSearchQuery('');
      setAllocationsMap({});
      setAllocationNote('');
      setAmountErrors({});
      setCrownError('');
    }
  }, [allCustomers, pairingTransaction, topCandidate]);

  const liveTransaction = useMemo(
    () => (pairingTransaction ? transactions.find((t) => t.id === pairingTransaction.id) || pairingTransaction : null),
    [transactions, pairingTransaction]
  );
  const existingAllocated = (liveTransaction?.allocations ?? []).reduce((sum, row) => sum + (!row.cancelledAt ? (Number(row.amount) || 0) : 0), 0);
  const creditFromPayment = liveTransaction?.creditAmount ?? 0;
  const hasCreditHistory = creditFromPayment > 0.005;
  const isTxCancelled = liveTransaction?.status === 'cancelled';
  const availableToAssign = !liveTransaction || isTxCancelled ? 0 : Math.max(0, liveTransaction.amount - existingAllocated - Math.max(0, creditFromPayment));
  const isCreditExhausted = hasCreditHistory && availableToAssign <= 0.005;
  const hasLockedOwner = Boolean(
    liveTransaction?.allocations?.some((row) => !row.cancelledAt)
    || (liveTransaction?.customerId && liveTransaction.status !== 'unassigned'),
  );
  const canChangeCustomer = !hasLockedOwner && (can('payments.reallocate') || !liveTransaction?.customerId);

  // All unpaid/partially paid schedules matching customer
  const availableSchedules = useMemo(() => {
    if (!selectedCustomerId) return [];
    let list = schedules.filter((s) => s.customerId === selectedCustomerId && isPayableSchedule(s) && !isBeyondBillingHorizon(s));
    return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [schedules, selectedCustomerId]);

  // Auto-run FIFO when a customer is pre-selected via topCandidate and their schedules load.
  // A ref tracks whether FIFO has been auto-applied for the current dialog so it only runs once.
  useEffect(() => {
    if (!pairingTransaction) { fifoAutoApplied.current = false; return; }
    if (isCreditExhausted) return;
    // Only auto-apply when customer came from topCandidate (pre-selected) and allocations are empty
    if (!topCandidate || !selectedCustomerId || fifoAutoApplied.current) return;
    if (availableSchedules.length === 0) return;

    fifoAutoApplied.current = true;
    let remain = availableToAssign;
    const next: { [scheduleId: string]: number } = {};
    for (const sch of availableSchedules) {
      if (remain <= 0) break;
      const alloc = Math.min(remain, sch.remainingAmount);
      next[sch.id] = alloc;
      remain -= alloc;
    }
    setAllocationsMap(next);
  }, [availableToAssign, isCreditExhausted, pairingTransaction, topCandidate, selectedCustomerId, availableSchedules]);


  useOnClickOutside(customerDropdownRef, () => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen, [customerMenuRef]);
  useOnClickOutside(modalRef, requestClose, isOpen, [customerMenuRef]);
  useOnEscape(() => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen);
  useOnEscape(requestClose, isOpen && !isCustomerDropdownOpen);

  if (!pairingTransaction) return null;

  // Calculate sum of currently allocated amounts
  const totalAllocated: number = (Object.values(allocationsMap) as number[]).reduce((sum, v) => sum + (Number(v) || 0), 0);
  const EPS = 0.005;
  const unallocatedRemainder = availableToAssign - totalAllocated;
  const hasStaleScheduleBalance = Object.entries(allocationsMap).some(([schId, amt]) => {
    if (!amt || amt <= EPS) return false;
    const currentSch = availableSchedules.find((s) => s.id === schId);
    return !currentSch || amt > currentSch.remainingAmount + EPS;
  });
  const hasPartialSchedule = availableSchedules.some((s) => {
    const a = allocationsMap[s.id] || 0;
    return a > 0 && a < s.remainingAmount - EPS;
  });
  const isOverAllocated = unallocatedRemainder < -EPS;
  const isAllocationInvalid = isCreditExhausted || isTxCancelled || availableToAssign <= EPS || hasStaleScheduleBalance || isOverAllocated || Boolean(crownError) || Object.keys(amountErrors).length > 0;

  const handleAutoFifo = () => {
    let remain = availableToAssign;
    const next: { [scheduleId: string]: number } = {};
    for (const sch of availableSchedules) {
      if (remain <= 0) break;
      const alloc = Math.min(remain, sch.remainingAmount);
      next[sch.id] = alloc;
      remain -= alloc;
    }
    confirmClose.markDirty();
    setAmountErrors({});
    setInvalidAmountDrafts({});
    setCrownError('');
    setAllocationsMap(next);
  };

  const handleToggleSchedule = (scheduleId: string) => {
    const sch = schedules.find((s) => s.id === scheduleId);
    if (!sch) return;

    confirmClose.markDirty();
    if (allocationsMap[scheduleId] !== undefined) clearAmountError(scheduleId);
    setAllocationsMap((prev) => {
      const next: { [scheduleId: string]: number } = { ...prev };
      if (next[scheduleId] !== undefined) {
        delete next[scheduleId];
      } else {
        const currentSum = (Object.values(next) as number[]).reduce((s, v) => s + (Number(v) || 0), 0);
        const unallocated = Math.max(0, availableToAssign - currentSum);
        const alloc = Math.min(unallocated, sch.remainingAmount);
        if (alloc <= EPS) {
          addToast('Platba je již celá rozdělena. Nejdřív odškrtněte jiný předpis.', 'error');
          return prev;
        }
        next[scheduleId] = alloc;
      }
      return next;
    });
  };

  function clearAmountError(scheduleId: string) {
    const next = { ...amountErrors };
    delete next[scheduleId];
    setAmountErrors(next);
    setInvalidAmountDrafts(previous => {
      const nextDrafts = { ...previous };
      delete nextDrafts[scheduleId];
      return nextDrafts;
    });
    setCrownError(Object.values(next)[0] ?? '');
  }

  const handleAmountChange = (scheduleId: string, raw: string, maxAllowed?: number) => {
    const rejected = wholeCrownsError(raw);
    if (rejected) {
      setAmountErrors((prev) => ({ ...prev, [scheduleId]: rejected }));
      setInvalidAmountDrafts(previous => ({ ...previous, [scheduleId]: raw }));
      setCrownError(rejected);
      confirmClose.markDirty();
      return;
    }
    clearAmountError(scheduleId);
    const amount = raw === '' ? 0 : Number(raw);
    const maxVal = maxAllowed !== undefined ? maxAllowed : 999999;
    const capped = Math.max(0, Math.min(amount, maxVal));

    confirmClose.markDirty();
    setAllocationsMap(previous => ({ ...previous, [scheduleId]: capped }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLock.current || isSubmitting) return;
    const firstErrorId = Object.keys(amountErrors)[0];
    if (firstErrorId) {
      document.getElementById(`pairing-amount-${firstErrorId}`)?.focus();
      return;
    }
    if (isAllocationInvalid || isCreditExhausted) return;

    const validAllocations = (Object.entries(allocationsMap) as [string, number][])
      .filter(([_, amt]) => Number(amt) > 0)
      .map(([schId, amt]) => ({ scheduleId: schId, amount: Number(amt) }));


    const shouldRemember =
      mayRememberAccount && rememberAccount &&
      selectedCustomerId &&
      pairingTransaction.counterAccount &&
      pairingTransaction.counterAccount !== 'POKLADNA';

    submitLock.current = true;
    setSubmitError(false);
    setIsSubmitting(true);
    try {
      const success = await allocateTransactionToMultipleSchedules(
        pairingTransaction.id,
        validAllocations,
        allocationNote,
        shouldRemember
          ? {
              customerId: selectedCustomerId,
              note: rememberPayerName || pairingTransaction.counterAccountName || undefined,
              relationship: rememberRelationship || 'Přidružený plátce',
            }
          : undefined,
        selectedCustomerId
      );

      if (success) {
        setPairingTransaction(null);
        addToast(`Platba ${formatCurrency(pairingTransaction.amount)} byla úspěšně spárována (${selectedCustomerObj?.name})`, 'success');
      } else {
        setSubmitError(true);
      }
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  const selectedCustomerObj = allCustomers.find((c) => c.id === selectedCustomerId);

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div ref={modalRef} role="dialog" aria-label="Párování bankovní platby" aria-modal="true" className="workspace-drawer">

        {/* Header */}
        <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              <CreditCard className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-ink tracking-tight">
                Párování platby
              </h3>
              <p className="text-xs text-muted mt-0.5 tabular-nums truncate">
                {formatDate(pairingTransaction.date)} · {formatCurrency(pairingTransaction.amount)}{pairingTransaction.counterAccountName ? ` · ${pairingTransaction.counterAccountName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <form noValidate onSubmit={handleSubmit} aria-busy={isSubmitting} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="dialog-body flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-surface text-xs min-h-0">
            {pairingTransaction.matchWarning && <p role="alert" className="rounded-control border border-warning-border bg-warning-soft px-3 py-2 text-warning font-semibold break-words">{pairingTransaction.matchWarning}</p>}
        {/* Transakční lišta */}
        <section className="bank-source-panel" aria-label="Příchozí bankovní transakce">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2">
            <div className="contents">
              <div>
                <div className="text-muted text-xs font-bold mb-0.5">Datum</div>
                <div className="text-ink font-medium text-sm tabular-nums">{formatDate(pairingTransaction.date)}</div>
              </div>
              <div>
                <div className="text-muted text-xs font-bold mb-0.5">{existingAllocated > 0 ? 'Původní částka' : 'Částka'}</div>
                <div className="font-bold text-ink text-base tabular-nums">{formatCurrency(pairingTransaction.amount)}</div>
              </div>
              {existingAllocated > 0 && (
                <>
                  <div>
                    <div className="text-muted text-xs font-bold mb-0.5">Již přiřazeno</div>
                    <div className="font-bold text-ink text-base tabular-nums">{formatCurrency(existingAllocated)}</div>
                  </div>
                  <div>
                    <div className="text-muted text-xs font-bold mb-0.5">Dostupné</div>
                    <div className="font-bold text-ink text-base tabular-nums">{formatCurrency(availableToAssign)}</div>
                  </div>
                </>
              )}
              <div className="col-span-full sm:col-span-2 min-w-0 break-words">
                <div className="text-muted text-xs font-bold mb-0.5">Protiúčet</div>
                <div className="text-ink font-medium text-sm">
                  {pairingTransaction.counterAccountName || 'Neznámý'} <span className="text-muted text-xs tabular-nums ml-1">({pairingTransaction.counterAccount || 'Bez čísla'})</span>
                </div>
              </div>
            </div>

            <div className="col-span-full flex gap-2 tabular-nums"><span className="text-muted">Variabilní symbol</span><strong className="text-ink">{pairingTransaction.vs || '—'}</strong></div>
            <div className="col-span-full min-w-0">
              <div className="text-muted text-xs font-bold mb-0.5">Zpráva pro příjemce</div>
              {pairingTransaction.message ? (
                <div className="text-xs text-ink-secondary tabular-nums break-words">
                  {(() => {
                    const msg = pairingTransaction.message;
                    if (topCandidate?.matchType === 'TEXT_SUBSTRING' && topCandidate?.matchDetails?.field === 'message' && topCandidate?.matchDetails?.matchedValue) {
                      const matchedVal = topCandidate.matchDetails.matchedValue;
                      const literalMatch = matchedVal.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&');
                      const parts = msg.split(new RegExp(`(${literalMatch})`, 'gi'));
                      return parts.map((part, i) =>
                        part.toLowerCase() === matchedVal.toLowerCase() ? <span key={i} className="bg-warning-soft text-warning font-semibold px-1 rounded">{part}</span> : part
                      );
                    }
                    return msg;
                  })()}
                </div>
              ) : (
                <div className="text-muted italic text-xs mt-1">Bez zprávy pro příjemce</div>
              )}
            </div>
          </div>
        </section>

            <fieldset disabled={isCreditExhausted || isSubmitting} className="min-w-0 space-y-4 border-0 p-0">
              <h4 className="font-semibold text-ink">Návrh spárování</h4>
              {isCreditExhausted ? (
                <div role="status" className="p-3 border border-warning-border bg-warning-soft text-ink rounded-lg">
                  Platba už byla převedena do kreditu ({formatCurrency(creditFromPayment)}). Další přiřazení server nepřijme, dokud platbu neodpárujete. Nový návrh se proto nenabízí.
                </div>
              ) : hasCreditHistory ? (
                <div role="status" className="p-3 border border-rule bg-surface-subtle text-ink-secondary rounded-lg">
                  Z platby již bylo {formatCurrency(creditFromPayment)} převedeno do kreditu; zbývá přiřadit {formatCurrency(availableToAssign)}.
                </div>
              ) : null}
              {/* Banner doporučené shody */}
              {selectedCustomerId ? (() => {
                const c = allCustomers.find(x => x.id === selectedCustomerId);
                if (!c) return null;
                const unpaidSchedules = schedules.filter((s) => s.customerId === c.id && isPayableSchedule(s));
                const activeDevices = devices.filter(d => d.customerId === c.id && d.status === 'rented').length;
                const isSmartMatch = topCandidate && selectedCustomerId === topCandidate.customerId;
                const contact = c.phone || c.email || '';

                return (
                  <div className="pb-3 border-b border-rule flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">

                      <div className="flex flex-col min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-bold text-ink text-xs">{c.name}</span>
                          {unpaidSchedules.length > 0 && (
                            <span className="bg-danger-soft text-danger border border-danger-border px-1.5 rounded text-xs font-bold">
                              {czechCount(unpaidSchedules.length, 'dluh', 'dluhy', 'dluhů')}
                            </span>
                          )}
                          {isSmartMatch && topCandidate?.confidence === 'HIGH' && <span className="bg-success-soft text-success text-xs font-bold px-1.5 py-0.5 rounded ">Vysoká shoda</span>}
                          {isSmartMatch && topCandidate?.confidence === 'MEDIUM' && <span className="bg-primary-soft text-primary-ink text-xs font-bold px-1.5 py-0.5 rounded ">Střední shoda</span>}
                          {isSmartMatch && topCandidate?.confidence === 'LOW' && <span className="bg-warning-soft text-warning text-xs font-bold px-1.5 py-0.5 rounded ">Nízká shoda</span>}
                        </div>
                        <div className="text-xs text-muted tabular-nums flex items-center gap-x-3 gap-y-1 flex-wrap">
                          {c.vs && (
                            <>
                              <span>VS: {c.vs}</span>

                            </>
                          )}
                          {contact && (
                            <>
                              <span>{contact}</span>

                            </>
                          )}
                          <span>{activeDevices} zař.</span>
                          {isSmartMatch && topCandidate?.matchDetails?.explanation && (
                            <>

                              <span className="font-sans font-medium text-success truncate">{topCandidate.matchDetails.explanation}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    {canChangeCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          confirmClose.markDirty();
                          setSelectedCustomerId('');
                          setCustomerSearchQuery('');
                          setAllocationsMap({});
                          setAmountErrors({});
                          setInvalidAmountDrafts({});
                          setCrownError('');
                        }}
                        className="text-xs font-semibold text-primary-ink hover:text-primary-ink underline decoration-primary px-1 shrink-0"
                      >
                        Změnit zákazníka
                      </button>
                    )}
                  </div>
                );
              })() : (
                <div ref={customerDropdownRef} className="block relative" data-no-dirty>
                  <div className="relative">
                    <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="manual-pairing-customer-search"
                      type="text"
                      aria-label="Vyhledat zákazníka podle jména nebo VS"
                      aria-expanded={isCustomerDropdownOpen}
                      aria-controls="pairing-customer-results"
                      placeholder="Vyhledat zákazníka podle jména nebo VS"
                      value={customerSearchQuery}
                      data-initial-focus={!topCandidate || undefined}
                      onChange={(e) => {
                        setCustomerSearchQuery(e.target.value);
                        setIsCustomerDropdownOpen(true);
                      }}
                      onFocus={() => setIsCustomerDropdownOpen(true)}
                      onClick={() => setIsCustomerDropdownOpen(true)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setIsCustomerDropdownOpen(true);
                          const firstOption = customerMenuRef.current?.querySelector<HTMLElement>('button');
                          firstOption?.focus();
                        }
                      }}
                      className="w-full text-xs py-1.5 pl-10 pr-4 bg-surface border border-field-border rounded focus:ring-1 focus:ring-primary focus:border-primary font-medium transition-shadow"
                    />
                  </div>
                  {isCustomerDropdownOpen && (
                    <FloatingDropdown anchorRef={customerDropdownRef} menuRef={customerMenuRef} className="divide-y divide-rule">
                      <div id="pairing-customer-results" role="group" aria-label="Nalezení zákazníci">
                      {(() => {
                         let filtered = customers.filter(c => matchesSearch(customerSearchQuery, c.name, c.vs));
                         const candidateCustomer = topCandidate && !customerSearchQuery
                           ? customers.find(c => c.id === topCandidate.customerId)
                           : undefined;
                         if (candidateCustomer) {
                           filtered = filtered.filter(c => c.id !== candidateCustomer.id);
                           filtered.unshift(candidateCustomer);
                         }
                         if (filtered.length === 0) {
                           return (
                             <div className="p-3 text-xs text-ink-secondary space-y-2">
                               <p>Žádný zákazník neodpovídá hledání „{customerSearchQuery}“.</p>
                               <button type="button" className="font-semibold text-primary-ink underline" onClick={() => setCustomerSearchQuery('')}>Vymazat hledání</button>
                             </div>
                           );
                         }

                         return filtered.map((c) => {
                           const isRecommended = candidateCustomer?.id === c.id;
                          const unpaidSchedules = schedules.filter((s) => s.customerId === c.id && isPayableSchedule(s));
                          return (
                            <button
                              key={c.id}
                              type="button"
                              className="w-full text-left px-3 py-2 hover:bg-surface-subtle focus:bg-surface-subtle focus:outline-none cursor-pointer flex flex-col gap-0.5"
                              onClick={() => {
                                confirmClose.markDirty();
                                setSelectedCustomerId(c.id);
                                setCustomerSearchQuery(c.name);
                                setAllocationsMap({});
                                setAmountErrors({});
                                setInvalidAmountDrafts({});
                                setCrownError('');
                                setIsCustomerDropdownOpen(false);
                              }}
                            >
                              <div className="flex justify-between items-center w-full">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-ink text-sm">{c.name}</span>
                                  {isRecommended && (
                                    <span className="bg-success-soft text-success text-xs font-bold px-1.5 py-0.5 rounded ">
                                      Doporučeno systémem
                                    </span>
                                  )}
                                </div>
                                {unpaidSchedules.length > 0 && (
                                  <span className="bg-danger-soft text-danger border border-danger-border px-2 py-0.5 rounded-full text-xs font-bold">
                                    {czechCount(unpaidSchedules.length, 'dluh', 'dluhy', 'dluhů')}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-muted tabular-nums flex items-center gap-2">
                                {c.vs && (
                                  <>
                                    <span>VS: {c.vs}</span>

                                  </>
                                )}
                                {(c.phone || c.email) && (
                                  <>
                                    <span>{c.phone || c.email}</span>

                                  </>
                                )}
                                <span>{czechCount(devices.filter(d => d.customerId === c.id && d.status === 'rented').length, 'aktivní zařízení', 'aktivní zařízení', 'aktivních zařízení')}</span>
                              </div>
                            </button>
                          );
                        })})()}
                      </div>
                    </FloatingDropdown>
                  )}
                </div>
              )}

              {/* Step 2: Pick Standard Open Schedules */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="block text-xs font-bold text-ink-secondary ">
                    Neuhrazené předpisy ({availableSchedules.length})
                  </div>
                  {selectedCustomerId && (availableSchedules.length > 1 || hasStaleScheduleBalance) && availableSchedules.length > 0 && (
                    <button
                      type="button"
                      onClick={handleAutoFifo}
                      className="text-xs bg-surface-raised hover:bg-surface-hover text-ink-secondary font-semibold px-2 py-1 rounded transition-colors"
                    >
                      Rozdělit od nejstaršího dluhu
                    </button>
                  )}
                </div>

                <div className="border border-rule rounded-lg max-h-[16.25rem] overflow-y-auto divide-y divide-rule bg-surface">
                  {availableSchedules.length === 0 ? (
                    <div className="p-3 text-xs">
                      {!selectedCustomerId
                        ? <div className="text-center text-muted">Vyberte zákazníka pro zobrazení jeho předpisů.</div>
                        : (
                          <div className="bg-primary-soft border border-primary text-primary-ink rounded-lg p-3 flex flex-col gap-1 items-center text-center">
                            <span className="font-semibold text-sm">Zákazník nemá žádné otevřené závazky.</span>
                            <span>{mayCreditRemainder ? 'Dostupný zůstatek '+formatCurrency(availableToAssign)+' bude připsán na kredit zákazníka.' : 'K přiřazení je potřeba otevřený předpis.'}</span>
                          </div>
                        )}
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-[1.25rem_minmax(0,1fr)_5rem] sm:grid-cols-[1.25rem_4.5rem_minmax(0,1fr)_5.5rem_6rem] items-center gap-2 px-2.5 py-1 bg-surface-subtle text-xs font-bold text-muted sticky top-0 z-1 border-b border-rule">
                        <div></div>
                        <div>Období</div>
                        <div className="hidden sm:block">Zařízení</div>
                        <div className="hidden sm:block text-right">Zbývá</div>
                        <div className="text-right">K úhradě</div>
                      </div>
                      {availableSchedules.map((sch) => {
                        const dev = devices.find((d) => d.id === sch.deviceId);
                        const isAllocated = allocationsMap[sch.id] !== undefined;
                        const allocatedAmt = allocationsMap[sch.id] ?? sch.remainingAmount;
                        const exceedsRemaining = isAllocated && allocatedAmt > sch.remainingAmount + EPS;

                        return (
                          <div
                            key={sch.id}
                            onClick={() => handleToggleSchedule(sch.id)}
                            className={`grid grid-cols-[1.25rem_minmax(0,1fr)_5rem] sm:grid-cols-[1.25rem_4.5rem_minmax(0,1fr)_5.5rem_6rem] items-center gap-2 px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                              isAllocated ? 'bg-success-soft/60' : 'hover:bg-surface-subtle/80'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isAllocated}
                              aria-label={`Vybrat předpis ${dev?.name || dev?.code || 'zařízení'} ${formatPeriod(sch.period)}`}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => handleToggleSchedule(sch.id)}
                              className="w-4 h-4 text-success rounded border-field-border focus:ring-success-border cursor-pointer"
                            />
                            <div className="font-medium text-ink truncate text-xs">
                              {formatPeriod(sch.period)}
                              <span className="sm:hidden block text-muted font-normal truncate">{dev?.name || dev?.code || '—'}</span>
                              <span className="sm:hidden block text-muted font-normal">Zbývá {formatCurrency(sch.remainingAmount)}</span>
                            </div>
                            <div className="hidden sm:block text-ink-secondary truncate text-xs" title={dev?.name || dev?.code || 'Neznámé'}>
                              {dev?.name || dev?.code || '—'}
                            </div>
                            <div className={`hidden sm:block tabular-nums font-semibold text-right text-xs ${isAllocated ? 'text-success' : 'text-ink'}`}>
                              {formatCurrency(sch.remainingAmount)}
                            </div>
                            <div className="text-right" onClick={(e) => e.stopPropagation()}>
                              {isAllocated ? (
                                <>
                                <input
                                  id={`pairing-amount-${sch.id}`}
                                  type="number"
                                  min="1"
                                  max={Math.min(sch.remainingAmount, availableToAssign)}
                                  value={invalidAmountDrafts[sch.id] ?? (allocatedAmt || '')}
                                  aria-invalid={amountErrors[sch.id] || exceedsRemaining ? true : undefined}
                                  aria-describedby={amountErrors[sch.id] ? `pairing-amount-error-${sch.id}` : undefined}
                                  aria-label={`Částka na předpis ${dev?.name || dev?.code || 'zařízení'}, ${formatPeriod(sch.period)}, Kč`}
                                  onChange={(e) => handleAmountChange(sch.id, e.target.value, sch.remainingAmount)}
                                  className="w-full text-right py-0.5 px-1.5 bg-surface border border-success-border rounded tabular-nums font-bold text-success text-xs focus:border-success-border focus:ring-1 focus:ring-success-border"
                                />
                                {amountErrors[sch.id] && <span id={`pairing-amount-error-${sch.id}`} className="block text-left text-danger font-medium">{amountErrors[sch.id]}</span>}
                                </>
                              ) : (
                                <span className="text-muted text-xs tabular-nums">—</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              </div>

              {/* Remember Associated Bank Account Checkbox */}
              {mayRememberAccount && selectedCustomerObj && pairingTransaction.counterAccount && pairingTransaction.counterAccount !== 'POKLADNA' && (
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberAccount}
                      onChange={(e) => setRememberAccount(e.target.checked)}
                      className="w-4 h-4 text-primary-ink rounded border-field-border focus:ring-primary cursor-pointer"
                    />
                    <span className="text-ink-secondary text-xs">
                      Trvale přiřadit bankovní účet <strong className="tabular-nums">{pairingTransaction.counterAccount}</strong> k zákazníkovi <strong>{selectedCustomerObj.name}</strong>
                    </span>
                  </label>
                  {rememberAccount && ((topCandidate && selectedCustomerObj.id !== topCandidate.customerId) || pairingTransaction.matchWarning) && (
                    <div className="ml-6 text-xs text-warning font-medium">
                      Pozor: Protiúčet {pairingTransaction.counterAccountName || pairingTransaction.counterAccount} bude svázán s {selectedCustomerObj.name}.
                    </div>
                  )}
                </div>
              )}

              {/* Note input */}
              <div>
                <label htmlFor="manual-pairing-note" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                  Poznámka k zaúčtování
                </label>
                <input
                  id="manual-pairing-note"
                  type="text"
                  value={allocationNote}
                  onChange={(e) => setAllocationNote(e.target.value)}
                  className="w-full text-xs py-2 px-3 bg-surface border border-field-border rounded focus:border-primary focus:ring-1 focus:ring-primary"
                  placeholder="Např. Ruční ověření platebního dokladu"
                />
              </div>
            </fieldset>

          </div>

          {/* Pinned Footer Actions */}
          <div className="bg-surface shrink-0">
            {submitError && <p role="alert" className="px-5 py-2 text-xs text-danger bg-danger-soft border-t border-danger-border">Párování se nepodařilo dokončit. Zkontrolujte platbu před dalším pokusem.</p>}
            {hasStaleScheduleBalance && (
              <p role="status" className="mx-5 mt-3 text-xs font-semibold text-warning bg-warning-soft border border-warning-border rounded-control px-3 py-2">
                Aktuální nedoplatek u vybraného předpisu se změnil. Před potvrzením zkontrolujte částky.
              </p>
            )}
            {selectedCustomerId && (() => {
              const rawZ = unallocatedRemainder;
              return (
                <div aria-live="polite" aria-atomic="true" className="payment-balance-strip payment-balance-inline tabular-nums">
                  <div><span>Dostupné</span><strong className="text-ink">{formatCurrency(availableToAssign)}</strong></div>
                  <div><span>Nově na předpisy</span><strong className="text-ink">{formatCurrency(totalAllocated)}</strong></div>
                  {isOverAllocated ? (
                    <div><span>Přečerpáno</span><strong className="text-warning">{formatCurrency(Math.abs(rawZ))}</strong></div>
                  ) : (
                    <div><span>{mayCreditRemainder && rawZ > EPS ? 'Zbytek do kreditu' : 'Zbývá rozdělit'}</span><strong className={rawZ > EPS ? 'text-primary-ink' : 'text-success'}>{formatCurrency(Math.max(0, rawZ))}</strong>{hasPartialSchedule && <span className="text-warning">Nedoplatek na předpisu</span>}</div>
                  )}
                  {crownError && (
                    <span className="basis-full font-sans font-medium text-xs text-warning">{crownError}</span>
                  )}
                </div>
              );
            })()}
            <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-control hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={requestClose}
                disabled={isSubmitting}
              >
                Zrušit
              </button>
              <button
                type="submit"
                disabled={!selectedCustomerId || isSubmitting || isAllocationInvalid || ((!mayCreditRemainder || availableSchedules.length > 0) && totalAllocated === 0)}
                className="px-4 py-1.5 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover active:bg-primary-hover rounded-control transition-colors shadow-xs flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting ? 'Páruji…' : (() => {
                  if (isCreditExhausted) return 'Nejdřív odpárovat platbu';
                  if (!selectedCustomerId) return 'Spárovat platbu';
                  if (availableSchedules.length > 0 && totalAllocated === 0) return 'Spárovat platbu';
                  if (mayCreditRemainder && availableSchedules.length === 0) return `Připsat ${formatCurrency(availableToAssign)} na kredit`;

                  if (crownError) return 'Upravte částku';
                  if (isAllocationInvalid) return 'Upravte rozdělení platby';
                  return `Spárovat ${formatCurrency(totalAllocated)}`;
                })()}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
};
