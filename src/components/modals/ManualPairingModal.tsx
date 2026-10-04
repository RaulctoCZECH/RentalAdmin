import { FloatingDropdown } from '../common/FloatingDropdown';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Search,
  Sparkles,
  User,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { isBeyondBillingHorizon } from '../../utils/financeUtils';

export const ManualPairingModal: React.FC = () => {
  const {
    pairingTransaction,
    setPairingTransaction,
    customers,
    devices,
    schedules,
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
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const customerMenuRef = useRef<HTMLDivElement>(null);

  // Multi-schedule allocation selections: map of scheduleId -> amount
  const [allocationsMap, setAllocationsMap] = useState<{ [scheduleId: string]: number }>({});
  const [allocationNote, setAllocationNote] = useState<string>('');
  
  // "Pamatovat si tento bankovní účet" state
  const [rememberAccount, setRememberAccount] = useState<boolean>(false);
  const [rememberPayerName, setRememberPayerName] = useState<string>('');
  const [rememberRelationship, setRememberRelationship] = useState<string>('Přidružený plátce');

  const topCandidate = pairingTransaction?.matchSuggestion;

  // Initialize form when pairingTransaction opens
  useEffect(() => {
    if (pairingTransaction) {
      setRememberPayerName(pairingTransaction.counterAccountName || '');
      setRememberRelationship('Přidružený plátce');
      if (topCandidate) {
        setSelectedCustomerId(topCandidate.customerId);
        setCustomerSearchQuery(topCandidate.customerName);
        // rememberAccount intentionally left at its default (false) – user must opt in

        setAllocationsMap({});
        setAllocationNote('');
      } else {
        setSelectedCustomerId('');
        setCustomerSearchQuery('');
        setAllocationsMap({});
        setAllocationNote('');
      }
    }
  }, [pairingTransaction]);

  // All unpaid/partially paid schedules matching customer
  const availableSchedules = useMemo(() => {
    if (!selectedCustomerId) return [];
    let list = schedules.filter((s) => s.customerId === selectedCustomerId && s.status !== 'paid' && s.remainingAmount > 0 && !isBeyondBillingHorizon(s));
    return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [schedules, selectedCustomerId]);

  // Auto-run FIFO when a customer is pre-selected via topCandidate and their schedules load.
  // A ref tracks whether FIFO has been auto-applied for the current dialog so it only runs once.
  const fifoAutoApplied = useRef(false);
  useEffect(() => {
    if (!pairingTransaction) { fifoAutoApplied.current = false; return; }
    // Only auto-apply when customer came from topCandidate (pre-selected) and allocations are empty
    if (!topCandidate || !selectedCustomerId || fifoAutoApplied.current) return;
    if (availableSchedules.length === 0) return;

    fifoAutoApplied.current = true;
    // Build FIFO allocation map
    let remain = pairingTransaction.amount;
    const next: { [scheduleId: string]: number } = {};
    for (const sch of availableSchedules) {
      if (remain <= 0) break;
      const alloc = Math.min(remain, sch.remainingAmount);
      next[sch.id] = alloc;
      remain -= alloc;
    }
    setAllocationsMap(next);
  }, [pairingTransaction, topCandidate, selectedCustomerId, availableSchedules]);


  useOnClickOutside(customerDropdownRef, () => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen, [customerMenuRef]);
  useOnClickOutside(modalRef, () => setPairingTransaction(null), Boolean(pairingTransaction), [customerMenuRef]);
  useOnEscape(() => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen);
  useOnEscape(() => setPairingTransaction(null), Boolean(pairingTransaction) && !isCustomerDropdownOpen);

  if (!pairingTransaction) return null;

  // Calculate sum of currently allocated amounts
  const totalAllocated: number = (Object.values(allocationsMap) as number[]).reduce((sum, v) => sum + (Number(v) || 0), 0);
  const EPS = 0.005;
  const unallocatedRemainder = pairingTransaction.amount - totalAllocated;
  const hasPartialSchedule = availableSchedules.some((s) => {
    const a = allocationsMap[s.id] || 0;
    return a > 0 && a < s.remainingAmount - EPS;
  });
  // Kredit smí vzniknout jen z přeplatku nad plně uhrazené předpisy.
  const isCreditWithPartial = hasPartialSchedule && unallocatedRemainder > EPS;
  const isOverAllocated = unallocatedRemainder < -EPS;
  const isAllocationInvalid = isCreditWithPartial || isOverAllocated;

  const handleAutoFifo = () => {
    let remain = pairingTransaction.amount;
    const next: { [scheduleId: string]: number } = {};
    for (const sch of availableSchedules) {
      if (remain <= 0) break;
      const alloc = Math.min(remain, sch.remainingAmount);
      next[sch.id] = alloc;
      remain -= alloc;
    }
    setAllocationsMap(next);
  };

  const handleToggleSchedule = (scheduleId: string) => {
    const sch = schedules.find((s) => s.id === scheduleId);
    if (!sch) return;

    setAllocationsMap((prev) => {
      const next: { [scheduleId: string]: number } = { ...prev };
      if (next[scheduleId] !== undefined) {
        delete next[scheduleId];
      } else {
        const currentSum = (Object.values(next) as number[]).reduce((s, v) => s + (Number(v) || 0), 0);
        const unallocated = Math.max(0, pairingTransaction.amount - currentSum);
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

  const handleAmountChange = (scheduleId: string, amount: number, maxAllowed?: number) => {
    const maxVal = maxAllowed !== undefined ? maxAllowed : 999999;
    const capped = Math.max(0, Math.min(amount, maxVal));

    setAllocationsMap((prev) => {
      const next: { [scheduleId: string]: number } = { ...prev };
      if (capped <= 0) {
        delete next[scheduleId];
      } else {
        next[scheduleId] = capped;
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAllocationInvalid) return;

    const validAllocations = (Object.entries(allocationsMap) as [string, number][])
      .filter(([_, amt]) => Number(amt) > 0)
      .map(([schId, amt]) => ({ scheduleId: schId, amount: Number(amt) }));


    const shouldRemember =
      rememberAccount &&
      selectedCustomerId &&
      pairingTransaction.counterAccount &&
      pairingTransaction.counterAccount !== 'POKLADNA';

    setIsSubmitting(true);
    try {
      const success = await allocateTransactionToMultipleSchedules(
        pairingTransaction.id,
        validAllocations,
        allocationNote,
        shouldRemember
          ? {
              customerId: selectedCustomerId,
              payerName: rememberPayerName || pairingTransaction.counterAccountName || undefined,
              relationship: rememberRelationship || 'Přidružený plátce',
            }
          : undefined
      );

      if (success) {
        setPairingTransaction(null);
        addToast(`Platba ${formatCurrency(pairingTransaction.amount)} byla úspěšně spárována (${selectedCustomerObj?.name})`, 'success');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedCustomerObj = customers.find((c) => c.id === selectedCustomerId);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div ref={modalRef} role="dialog" aria-modal="true" className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[calc(100dvh-2rem)] my-auto flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between bg-white shrink-0">
          <h3 className="text-sm font-semibold text-slate-900">
            Párování platby
          </h3>
          <button
            onClick={() => setPairingTransaction(null)}
            className="p-1.5 rounded text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Transakční lišta */}
        <div className="px-4 pt-3 shrink-0">
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2">
            <div className="contents">
              <div>
                <div className="text-slate-500 text-xs uppercase tracking-wider font-bold mb-0.5">Datum</div>
                <div className="text-slate-900 font-medium text-sm">{formatDate(pairingTransaction.date)}</div>
              </div>
              <div>
                <div className="text-slate-500 text-xs uppercase tracking-wider font-bold mb-0.5">Částka</div>
                <div className="font-bold text-slate-900 text-base tabular-nums font-mono">{formatCurrency(pairingTransaction.amount)}</div>
              </div>
              <div className="col-span-full sm:col-span-2 min-w-0 break-words">
                <div className="text-slate-500 text-xs uppercase tracking-wider font-bold mb-0.5">Protiúčet</div>
                <div className="text-slate-900 font-medium text-sm">
                  {pairingTransaction.counterAccountName || 'Neznámý'} <span className="text-slate-500 text-xs font-mono ml-1">({pairingTransaction.counterAccount || 'Bez čísla'})</span>
                </div>
              </div>
            </div>
            
            <div className="col-span-full min-w-0">
              <div className="text-slate-500 text-xs uppercase tracking-wider font-bold mb-0.5">Zpráva pro příjemce</div>
              {pairingTransaction.message ? (
                <div className="text-xs text-slate-700 font-mono break-words">
                  {(() => {
                    const msg = pairingTransaction.message;
                    if (topCandidate?.matchType === 'TEXT_SUBSTRING' && topCandidate?.matchDetails?.field === 'message' && topCandidate?.matchDetails?.matchedValue) {
                      const matchedVal = topCandidate.matchDetails.matchedValue;
                      const parts = msg.split(new RegExp(`(${matchedVal})`, 'gi'));
                      return parts.map((part, i) => 
                        part.toLowerCase() === matchedVal.toLowerCase() ? <span key={i} className="bg-amber-100 text-amber-900 font-semibold px-1 rounded">{part}</span> : part
                      );
                    }
                    return msg;
                  })()}
                </div>
              ) : (
                <div className="text-slate-400 italic text-xs mt-1">Bez zprávy pro příjemce</div>
              )}
            </div>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 text-xs min-h-0">
            <>
              {/* Banner doporučené shody */}
              {selectedCustomerId ? (() => {
                const c = customers.find(x => x.id === selectedCustomerId);
                if (!c) return null;
                const unpaidSchedules = schedules.filter((s) => s.customerId === c.id && s.status !== 'paid' && s.remainingAmount > 0);
                const activeDevices = devices.filter(d => d.customerId === c.id && d.status === 'rented').length;
                const isSmartMatch = topCandidate && selectedCustomerId === topCandidate.customerId;
                const contact = c.phone || c.email || '';
                
                return (
                  <div className={`border rounded-lg px-3 py-1.5 flex items-center justify-between gap-2 ${isSmartMatch ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="flex items-center gap-2 min-w-0">
                      {isSmartMatch ? <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <User className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
                      <div className="flex flex-col min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-bold text-slate-900 text-xs">{c.name}</span>
                          {unpaidSchedules.length > 0 && (
                            <span className="bg-rose-50 text-rose-700 border border-rose-200 px-1.5 rounded text-xs font-bold">
                              {unpaidSchedules.length} dluhů
                            </span>
                          )}
                          {isSmartMatch && topCandidate?.confidence === 'HIGH' && <span className="bg-emerald-100 text-emerald-800 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">Vysoká shoda</span>}
                          {isSmartMatch && topCandidate?.confidence === 'MEDIUM' && <span className="bg-blue-100 text-blue-800 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">Střední shoda</span>}
                          {isSmartMatch && topCandidate?.confidence === 'LOW' && <span className="bg-amber-100 text-amber-800 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">Nízká shoda</span>}
                        </div>
                        <div className="text-xs text-slate-500 font-mono flex items-center gap-x-1.5 whitespace-nowrap overflow-hidden">
                          {c.vs && (
                            <>
                              <span>VS: {c.vs}</span>
                              <span className="text-slate-300">•</span>
                            </>
                          )}
                          {contact && (
                            <>
                              <span>{contact}</span>
                              <span className="text-slate-300">•</span>
                            </>
                          )}
                          <span>{activeDevices} zař.</span>
                          {isSmartMatch && topCandidate?.matchDetails?.explanation && (
                            <>
                              <span className="text-slate-300">•</span>
                              <span className="font-sans font-medium text-emerald-800 truncate">{topCandidate.matchDetails.explanation}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomerId('');
                        setCustomerSearchQuery('');
                        setAllocationsMap({});
                      }}
                      className="text-xs font-semibold text-primary hover:text-blue-800 underline decoration-blue-300 px-1 shrink-0"
                    >
                      Změnit zákazníka
                    </button>
                  </div>
                );
              })() : (
                <div ref={customerDropdownRef} className="block relative">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Vyhledat zákazníka (napište jméno, firmu, telefon, e-mail nebo VS)..."
                      value={customerSearchQuery}
                      autoFocus={!topCandidate}
                      onChange={(e) => {
                        setCustomerSearchQuery(e.target.value);
                        setIsCustomerDropdownOpen(true);
                      }}
                      onFocus={() => setIsCustomerDropdownOpen(true)}
                      onClick={() => setIsCustomerDropdownOpen(true)}
                      className="w-full text-xs py-1.5 pl-10 pr-4 bg-white border border-slate-300 rounded focus:ring-1 focus:ring-blue-500 focus:border-blue-500 font-medium transition-shadow"
                    />
                  </div>
                  {isCustomerDropdownOpen && (
                    <FloatingDropdown anchorRef={customerDropdownRef} menuRef={customerMenuRef} className="bg-white border border-slate-200 rounded-lg shadow-xl divide-y divide-slate-100">
                      {(() => {
                         let filtered = customers.filter(c => c.name.toLowerCase().includes(customerSearchQuery.toLowerCase()) || (c.vs && c.vs.includes(customerSearchQuery)));
                         const candidateCustomer = topCandidate && !customerSearchQuery
                           ? customers.find(c => c.id === topCandidate.customerId)
                           : undefined;
                         if (candidateCustomer) {
                           filtered = filtered.filter(c => c.id !== candidateCustomer.id);
                           filtered.unshift(candidateCustomer);
                         }

                         return filtered.map((c) => {
                           const isRecommended = candidateCustomer?.id === c.id;
                          const unpaidSchedules = schedules.filter((s) => s.customerId === c.id && s.status !== 'paid' && s.remainingAmount > 0);
                          return (
                            <div
                              key={c.id}
                              className="px-3 py-2 hover:bg-slate-50 cursor-pointer flex flex-col gap-0.5"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setSelectedCustomerId(c.id);
                                setCustomerSearchQuery(c.name);
                                setAllocationsMap({});
                                setIsCustomerDropdownOpen(false);
                              }}
                            >
                              <div className="flex justify-between items-center w-full">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-slate-900 text-sm">{c.name}</span>
                                  {isRecommended && (
                                    <span className="bg-emerald-100 text-emerald-800 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">
                                      Doporučeno systémem
                                    </span>
                                  )}
                                </div>
                                {unpaidSchedules.length > 0 && (
                                  <span className="bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-full text-xs font-bold">
                                    {unpaidSchedules.length} dluhů
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 font-mono flex items-center gap-2">
                                {c.vs && (
                                  <>
                                    <span>VS: {c.vs}</span>
                                    <span className="text-slate-300">•</span>
                                  </>
                                )}
                                {(c.phone || c.email) && (
                                  <>
                                    <span>{c.phone || c.email}</span>
                                    <span className="text-slate-300">•</span>
                                  </>
                                )}
                                <span>{devices.filter(d => d.customerId === c.id && d.status === 'rented').length} aktivních zařízení</span>
                              </div>
                            </div>
                          );
                        })})()}
                    </FloatingDropdown>
                  )}
                </div>
              )}

              {/* Step 2: Pick Standard Open Schedules */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Neuhrazené předpisy ({availableSchedules.length} {availableSchedules.length === 1 ? 'otevřený' : (availableSchedules.length > 1 && availableSchedules.length < 5) ? 'otevřené' : 'otevřených'})
                  </label>
                  {availableSchedules.length > 1 && selectedCustomerId && (
                    <button 
                      type="button" 
                      onClick={handleAutoFifo}
                      className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold px-2 py-1 rounded transition-colors"
                    >
                      Zaplatit nejstarší dluhy (FIFO)
                    </button>
                  )}
                </div>

                <div className="border border-slate-200 rounded-lg max-h-[220px] overflow-y-auto divide-y divide-slate-100 bg-white">
                  {availableSchedules.length === 0 ? (
                    <div className="p-3 text-xs">
                      {!selectedCustomerId 
                        ? <div className="text-center text-slate-500">Vyberte zákazníka pro zobrazení jeho předpisů.</div>
                        : (
                          <div className="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-lg p-3 flex flex-col gap-1 items-center text-center">
                            <span className="font-semibold text-sm">Zákazník nemá žádné otevřené závazky.</span>
                            <span>Celá částka bude připsána na jeho kreditní účet pro budoucí zúčtování.</span>
                          </div>
                        )}
                    </div>
                  ) : (
                    availableSchedules.map((sch) => {
                      const dev = devices.find((d) => d.id === sch.deviceId);
                      const isAllocated = allocationsMap[sch.id] !== undefined && allocationsMap[sch.id] > 0;
                      const allocatedAmt = allocationsMap[sch.id] || sch.remainingAmount;

                      return (
                        <label
                          key={sch.id}
                          className={`grid grid-cols-[1rem_minmax(0,1fr)_minmax(0,1fr)] sm:grid-cols-[1rem_repeat(3,minmax(0,1fr))] items-center gap-x-3 gap-y-2 px-3 py-2 text-xs transition-colors cursor-pointer ${
                            isAllocated ? 'bg-emerald-50/50' : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isAllocated}
                            onChange={() => handleToggleSchedule(sch.id)}
                            className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
                          />
                          <div className="min-w-0 whitespace-nowrap">
                            <div className="text-xs uppercase font-bold text-slate-400 leading-tight">Období</div>
                            <div className="font-medium text-slate-900 truncate">{formatPeriod(sch.period)}</div>
                          </div>
                          <div className="min-w-0 sm:col-span-2">
                            <div className="text-xs uppercase font-bold text-slate-400 leading-tight">Zařízení</div>
                            <div className="text-slate-800 font-medium truncate" title={dev?.name}>{dev?.name || dev?.code || 'Neznámé'}</div>
                          </div>
                          <div className="col-start-2 min-w-0">
                            <div className="text-xs uppercase font-bold text-slate-400 leading-tight">Předepsáno</div>
                            <div className="font-mono font-bold tabular-nums text-slate-700">{formatCurrency(sch.scheduledAmount)}</div>
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs uppercase font-bold text-slate-400 leading-tight">Zbývá doplatit</div>
                            <div className={`font-mono font-bold tabular-nums ${isAllocated ? 'text-emerald-700' : 'text-slate-900'}`}>{formatCurrency(sch.remainingAmount)}</div>
                          </div>
                          <div className="col-start-2 col-span-2 sm:col-span-1 sm:col-start-auto flex flex-col items-end gap-0.5 min-w-0">
                            {isAllocated && sch.remainingAmount > 0 && (
                              <>
                                <span className="text-xs font-semibold text-slate-500">Uhradit (Kč)</span>
                                <input
                                  type="number"
                                  min="1"
                                  max={sch.remainingAmount}
                                  value={allocatedAmt}
                                  aria-label="Upravit částku úhrady"
                                  title="Upravit částku úhrady"
                                  onChange={(e) => handleAmountChange(sch.id, Number(e.target.value), sch.remainingAmount)}
                                  className="w-full text-right py-1 px-2 bg-white border border-emerald-300 rounded font-mono font-bold tabular-nums text-emerald-700 text-xs focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                                  onClick={(e) => e.stopPropagation()}
                                />
                                {allocatedAmt < sch.remainingAmount && (
                                  <div className="text-amber-700 text-xs font-medium">
                                    zbývá <span className="font-mono font-bold tabular-nums">{formatCurrency(sch.remainingAmount - allocatedAmt)}</span>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Remember Associated Bank Account Checkbox */}
              {selectedCustomerObj && pairingTransaction.counterAccount && pairingTransaction.counterAccount !== 'POKLADNA' && (
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberAccount}
                      onChange={(e) => setRememberAccount(e.target.checked)}
                      className="w-4 h-4 text-primary rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                    />
                    <span className="text-slate-700 text-sm">
                      Trvale přiřadit bankovní účet <strong className="font-mono">{pairingTransaction.counterAccount}</strong> k zákazníkovi <strong>{selectedCustomerObj.name}</strong>
                    </span>
                  </label>
                  {topCandidate && selectedCustomerObj.id !== topCandidate.customerId && (
                    <div className="ml-6 text-xs text-amber-700 font-medium">
                      Pozor: Protiúčet {pairingTransaction.counterAccountName || pairingTransaction.counterAccount} bude svázán s {selectedCustomerObj.name}.
                    </div>
                  )}
                </div>
              )}

              {/* Note input */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Poznámka k zaúčtování
                </label>
                <input
                  type="text"
                  value={allocationNote}
                  onChange={(e) => setAllocationNote(e.target.value)}
                  className="w-full text-xs py-2 px-3 bg-white border border-slate-300 rounded focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  placeholder="Např. Ruční ověření platebního dokladu"
                />
              </div>
            </>

          </div>

          {/* Pinned Footer Actions */}
          <div className="border-t border-slate-200 bg-slate-50 shrink-0">
            {selectedCustomerId && (() => {
              const rawZ = unallocatedRemainder;
              return (
                <div className="px-3 pt-2 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs font-mono font-bold tabular-nums">
                  <span className="text-slate-500">Platba <span className="text-slate-900 ml-1">{formatCurrency(pairingTransaction.amount)}</span></span>
                  <span className="text-slate-500">Použito <span className="text-emerald-700 ml-1">{formatCurrency(totalAllocated)}</span></span>
                  {isOverAllocated ? (
                    <span className="text-slate-500">Přečerpáno <span className="text-amber-700 ml-1">{formatCurrency(Math.abs(rawZ))}</span></span>
                  ) : isCreditWithPartial ? (
                    <span className="text-slate-500">Nevyužito <span className="text-amber-700 ml-1">{formatCurrency(rawZ)}</span></span>
                  ) : hasPartialSchedule ? (
                    <span className="text-slate-500">Nedoplatek na předpisu</span>
                  ) : (
                    <span className="text-slate-500">Do kreditu <span className={`ml-1 ${rawZ > EPS ? 'text-indigo-700' : 'text-slate-900'}`}>{formatCurrency(Math.max(0, rawZ))}</span></span>
                  )}
                  {isCreditWithPartial && (
                    <span className="basis-full font-sans font-medium text-xs text-amber-700">
                      Kredit lze vytvořit jen když jsou všechny vybrané předpisy uhrazeny celé. Zbytek platby přiřaďte na předpis.
                    </span>
                  )}
                </div>
              );
            })()}
            <div className="px-3 py-2 flex items-center justify-between gap-3">
              <button
                type="button"
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors cursor-pointer"
                onClick={() => setPairingTransaction(null)}
              >
                Zrušit
              </button>
              <button
                type="submit"
                disabled={!selectedCustomerId || isSubmitting || isAllocationInvalid || (availableSchedules.length > 0 && totalAllocated === 0)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded transition-colors shadow-xs flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting ? 'Párování...' : (() => {
                  if (!selectedCustomerId) return 'Vyberte zákazníka a předpis';
                  if (availableSchedules.length > 0 && totalAllocated === 0) return 'Zaškrtněte předpis k úhradě';
                  if (availableSchedules.length === 0) return `Připsat ${formatCurrency(pairingTransaction.amount)} na kredit zákazníka`;
                  
                  if (isAllocationInvalid) return 'Upravte rozdělení platby';
                  if (hasPartialSchedule) return `Spárovat ${formatCurrency(pairingTransaction.amount)} (částečná úhrada)`;
                  if (unallocatedRemainder <= EPS) return `Potvrdit a spárovat ${formatCurrency(pairingTransaction.amount)}`;
                  return `Spárovat ${formatCurrency(totalAllocated)} (+${formatCurrency(unallocatedRemainder)} do kreditu)`;
                })()}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
