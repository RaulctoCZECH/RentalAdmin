import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Link,
  CheckCircle2,
  AlertCircle,
  Building,
  HardDrive,
  Calendar,
  CreditCard,
  Search,
  ArrowRight,
  Sparkles,
  UserCheck, User,
  Check,
  Plus,
  ShieldCheck,
  Info,
  Zap,
  Trash2,
  Coins
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { PaymentSchedule, Device } from '../../types';
import { getNextPeriod, formatCzechDate } from '../../utils/exportUtils';
import { Button } from '../ui/Button';

export const ManualPairingModal: React.FC = () => {
  const {
    pairingTransaction,
    setPairingTransaction,
    customers,
    devices,
    schedules,
    allocateTransactionToMultipleSchedules,
    getOrCreateScheduleForDevice,
    formatCurrency,
    formatDate,
    formatPeriod
  } = useApp();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState<boolean>(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Multi-schedule allocation selections: map of scheduleId -> amount
  const [allocationsMap, setAllocationsMap] = useState<{ [scheduleId: string]: number }>({});
  const [allocationNote, setAllocationNote] = useState<string>('');
  
  // Custom dynamic future schedules created during breakdown
  const [customFutureSchedules, setCustomFutureSchedules] = useState<PaymentSchedule[]>([]);

  // "Pamatovat si tento bankovní účet" state
  const [rememberAccount, setRememberAccount] = useState<boolean>(true);
  const [rememberPayerName, setRememberPayerName] = useState<string>('');
  const [rememberRelationship, setRememberRelationship] = useState<string>('Přidružený plátce');

  const topCandidate = pairingTransaction?.matchSuggestion;

  // Initialize form when pairingTransaction opens
  useEffect(() => {
    if (pairingTransaction) {
      setSuccessMessage(null);
      setRememberPayerName(pairingTransaction.counterAccountName || '');
      setRememberRelationship('Přidružený plátce');
      setCustomFutureSchedules([]);

      if (topCandidate) {
        setSelectedCustomerId(topCandidate.customerId);
        setCustomerSearchQuery(topCandidate.customerName);
        setRememberAccount(true);

        const initialMap: { [scheduleId: string]: number } = {};
        let remain = pairingTransaction.amount;
        if (topCandidate.suggestedPrescriptionIds) {
          topCandidate.suggestedPrescriptionIds.forEach((id: string) => {
             const sch = schedules.find(s => s.id === id);
             if (sch && remain > 0) {
                const alloc = Math.min(remain, sch.remainingAmount);
                initialMap[id] = alloc;
                remain -= alloc;
             }
          });
        }
        setAllocationsMap(initialMap);
        setAllocationNote('');
      } else {
        setSelectedCustomerId('');
        setCustomerSearchQuery('');
        setAllocationsMap({});
        setAllocationNote('');
        setRememberAccount(false);
      }
    }
  }, [pairingTransaction]);

  // Active devices of currently selected customer
  const customerActiveDevices = useMemo(() => {
    if (!selectedCustomerId) return [];
    return devices.filter((d) => d.customerId === selectedCustomerId && d.status === 'rented');
  }, [selectedCustomerId, devices]);

  // All unpaid/partially paid schedules matching customer
  const availableSchedules = useMemo(() => {
    if (!selectedCustomerId) return [];
    let list = schedules.filter((s) => s.customerId === selectedCustomerId && s.status !== 'paid' && s.remainingAmount > 0);
    return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [schedules, selectedCustomerId]);

  // Identify all active allocations that are future/prepayment schedules
  const allKnownSchedules = useMemo(() => {
    return [...schedules, ...customFutureSchedules];
  }, [schedules, customFutureSchedules]);

  // Determine latest period already allocated to propose next period
  const latestPeriodInBreakdown = useMemo(() => {
    let maxP = '2026-09';
    Object.keys(allocationsMap).forEach((id) => {
      const sch = allKnownSchedules.find((s) => s.id === id);
      if (sch && sch.period > maxP) {
        maxP = sch.period;
      }
    });
    return maxP;
  }, [allocationsMap, allKnownSchedules]);

  if (!pairingTransaction) return null;

  // Celkový součet všech dlužných předpisů zákazníka
  const totalCustomerDebt = availableSchedules.reduce((sum, sch) => sum + sch.remainingAmount, 0);
  const isOverpayment = pairingTransaction.amount > totalCustomerDebt;

  // Calculate sum of currently allocated amounts
  const totalAllocated: number = (Object.values(allocationsMap) as number[]).reduce((sum, v) => sum + (Number(v) || 0), 0);
  const remainingTxAmount: number = Math.max(0, pairingTransaction.amount - totalAllocated);

  const getBannerReasonText = () => {
    if (!topCandidate || !topCandidate.matchDetails) return '';
    return topCandidate.matchDetails.explanation;
  };


  const futureAllocatedSchedules = Object.keys(allocationsMap)
    .filter((id) => allocationsMap[id] > 0)
    .map((id) => {
      let sch = allKnownSchedules.find((s) => s.id === id);
      if (!sch && id.startsWith('SCH-')) {
        const parts = id.replace('SCH-', '').split('-');
        if (parts.length >= 3) {
          const period = `${parts[parts.length - 2]}-${parts[parts.length - 1]}`;
          const devId = parts.slice(0, parts.length - 2).join('-');
          sch = getOrCreateScheduleForDevice(devId, period);
        }
      }
      return sch;
    })
    .filter((s): s is PaymentSchedule => s !== undefined && (s.period > '2026-09' || s.isPrepaid === true || !availableSchedules.some(as => as.id === s.id)));

  const nextSuggestedPeriod = getNextPeriod(latestPeriodInBreakdown);

  // Toggle selection of standard schedule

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
    const sch = allKnownSchedules.find((s) => s.id === scheduleId);
    if (!sch) return;

    setAllocationsMap((prev) => {
      const next: { [scheduleId: string]: number } = { ...prev };
      if (next[scheduleId] !== undefined) {
        delete next[scheduleId];
      } else {
        const currentSum = (Object.values(next) as number[]).reduce((s, v) => s + (Number(v) || 0), 0);
        const unallocated = Math.max(0, pairingTransaction.amount - currentSum);
        const alloc = Math.min(unallocated, sch.remainingAmount);
        next[scheduleId] = alloc > 0 ? alloc : sch.remainingAmount;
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

  const handleRemoveFutureSchedule = (scheduleId: string) => {
    setAllocationsMap((prev) => {
      const next = { ...prev };
      delete next[scheduleId];
      return next;
    });
    setCustomFutureSchedules((prev) => prev.filter((s) => s.id !== scheduleId));
  };

  // ⚡ INTELLIGENT AUTO-BREAKDOWN of overpayment across future months
  const handleAutoBreakdownOverpayment = () => {
    if (remainingTxAmount <= 0) return;

    const targetDevice = customerActiveDevices[0] || (devices.length > 0 ? devices[0] : null);
    if (!targetDevice) return;

    let unallocated = remainingTxAmount;
    let currPeriod = latestPeriodInBreakdown;
    const newAllocations = { ...allocationsMap };
    const newFutureList: PaymentSchedule[] = [...customFutureSchedules];

    while (unallocated > 0) {
      currPeriod = getNextPeriod(currPeriod);
      const monthlyRent = targetDevice.monthlyRent || 5000;
      const allocAmt = Math.min(unallocated, monthlyRent);

      const sch = getOrCreateScheduleForDevice(targetDevice.id, currPeriod);
      if (!newFutureList.some((s) => s.id === sch.id)) {
        newFutureList.push(sch);
      }
      newAllocations[sch.id] = allocAmt;
      unallocated -= allocAmt;
    }

    setCustomFutureSchedules(newFutureList);
    setAllocationsMap(newAllocations);
  };

  // Add a specific future period for prepayment
  const handleAddFuturePeriod = (targetDev?: Device, periodToAdd?: string) => {
    const dev = targetDev || customerActiveDevices[0];
    if (!dev) return;

    const period = periodToAdd || nextSuggestedPeriod;
    const sch = getOrCreateScheduleForDevice(dev.id, period);

    if (!customFutureSchedules.some((s) => s.id === sch.id)) {
      setCustomFutureSchedules((prev) => [...prev, sch]);
    }

    const allocAmt = Math.min(remainingTxAmount > 0 ? remainingTxAmount : dev.monthlyRent, dev.monthlyRent);
    setAllocationsMap((prev) => ({
      ...prev,
      [sch.id]: allocAmt,
    }));
  };

  // Quick 1-click accept candidate
  const handleApplyCandidate = (cand: any) => {
    setSelectedCustomerId(cand.customerId);
    setCustomerSearchQuery(cand.customerName);
    const initialMap: { [scheduleId: string]: number } = {};
    cand.matchedSchedules.forEach((ms) => {
      initialMap[ms.scheduleId] = ms.allocatedAmount;
    });
    setAllocationsMap(initialMap);
    // Poznámku necháme prázdnou, uživatel vyplní dle potřeby
    setAllocationNote('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const validAllocations = (Object.entries(allocationsMap) as [string, number][])
      .filter(([_, amt]) => Number(amt) > 0)
      .map(([schId, amt]) => ({ scheduleId: schId, amount: Number(amt) }));

    if (validAllocations.length === 0) return;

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
              payerName: rememberPayerName || pairingTransaction.counterAccountName,
              relationship: rememberRelationship || 'Přidružený plátce',
            }
          : undefined
      );

      if (success) {
        setSuccessMessage('Platba byla úspěšně spárována a zaúčtována na vybraná období!');
        setTimeout(() => {
          setPairingTransaction(null);
        }, 1200);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedCustomerObj = customers.find((c) => c.id === selectedCustomerId);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-white">
          <h3 className="text-lg font-bold text-slate-900">
            Párování platby
          </h3>
          <button
            onClick={() => setPairingTransaction(null)}
            className="p-1.5 rounded text-slate-600 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Transakční lišta */}
        <div className="px-6 pt-5 pb-2">
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between gap-6">
            <div className="flex items-center gap-6">
              <div>
                <div className="text-slate-500 text-[10px] uppercase tracking-wider font-bold mb-0.5">Datum</div>
                <div className="text-slate-900 font-medium text-sm">{formatDate(pairingTransaction.date)}</div>
              </div>
              <div className="w-px h-8 bg-slate-200"></div>
              <div>
                <div className="text-slate-500 text-[10px] uppercase tracking-wider font-bold mb-0.5">Částka</div>
                <div className="font-bold text-slate-900 text-base tabular-nums">{formatCurrency(pairingTransaction.amount)}</div>
              </div>
              <div className="w-px h-8 bg-slate-200"></div>
              <div>
                <div className="text-slate-500 text-[10px] uppercase tracking-wider font-bold mb-0.5">Protiúčet</div>
                <div className="text-slate-900 font-medium text-sm">
                  {pairingTransaction.counterAccountName || 'Neznámý'} <span className="text-slate-500 text-xs font-mono ml-1">({pairingTransaction.counterAccount || 'Bez čísla'})</span>
                </div>
              </div>
            </div>
            
            <div className="flex-1 max-w-sm text-right overflow-hidden">
              <div className="text-slate-500 text-[10px] uppercase tracking-wider font-bold mb-0.5">Zpráva pro příjemce</div>
              {pairingTransaction.message ? (
                <div className="bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg text-xs text-slate-700 font-mono inline-block max-w-full truncate">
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
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-2 pb-6 space-y-5 text-xs">
          {successMessage ? (
            <div className="p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h4 className="text-base font-bold text-slate-900">{successMessage}</h4>
              <p className="text-xs text-slate-500">
                Předpisy i budoucí předplatby byly zaevidovány a nastaveny do stavu Zaplaceno / Předplaceno.
              </p>
            </div>
          ) : (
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
                  <div className={`border rounded-xl p-3 flex items-start justify-between gap-3 ${isSmartMatch ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="flex gap-3">
                      {isSmartMatch ? <Sparkles className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" /> : <User className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />}
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 text-sm">{c.name}</span>
                          {unpaidSchedules.length > 0 && (
                            <span className="bg-rose-50 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded text-[10px] font-bold">
                              {unpaidSchedules.length} dluhů
                            </span>
                          )}
                        </div>
                        {isSmartMatch && (
                          <div className="flex items-center gap-2 mt-0.5">
                            {topCandidate?.confidence === 'HIGH' && <span className="bg-emerald-100 text-emerald-800 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">Vysoká shoda</span>}
                            {topCandidate?.confidence === 'MEDIUM' && <span className="bg-blue-100 text-blue-800 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">Střední shoda</span>}
                            {topCandidate?.confidence === 'LOW' && <span className="bg-amber-100 text-amber-800 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider">Nízká shoda</span>}
                            <span className="text-emerald-800 text-xs font-medium">{topCandidate?.matchDetails?.explanation}</span>
                          </div>
                        )}
                        <div className="text-xs text-slate-500 font-mono flex items-center gap-2 mt-0.5">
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
                          <span>{activeDevices} aktivních zařízení</span>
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
                      className="text-xs font-semibold text-blue-600 hover:text-blue-800 underline decoration-blue-300 px-2 py-1 shrink-0"
                    >
                      Změnit zákazníka
                    </button>
                  </div>
                );
              })() : (
                <div className="block relative">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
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
                      onBlur={() => setTimeout(() => setIsCustomerDropdownOpen(false), 200)}
                      className="w-full text-sm py-2.5 pl-10 pr-4 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-medium shadow-sm transition-shadow"
                    />
                  </div>
                  {isCustomerDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-52 overflow-y-auto divide-y divide-slate-100">
                      {(() => {
                         let filtered = customers.filter(c => c.name.toLowerCase().includes(customerSearchQuery.toLowerCase()) || (c.vs && c.vs.includes(customerSearchQuery)));
                         
                         // Put recommended candidate on top
                         let candCust = null;
                         if (topCandidate && !customerSearchQuery) {
                           candCust = customers.find(c => c.id === topCandidate.customerId);
                           if (candCust) {
                             filtered = filtered.filter(c => c.id !== candCust.id);
                             filtered.unshift(candCust);
                           }
                         }

                         return filtered.map((c) => {
                           const isRecommended = candCust && c.id === candCust.id;
                          const unpaidSchedules = schedules.filter((s) => s.customerId === c.id && s.status !== 'paid' && s.remainingAmount > 0);
                          return (
                            <div
                              key={c.id}
                              className="px-3 py-2 hover:bg-slate-50 cursor-pointer flex flex-col gap-0.5"
                              onMouseDown={(e) => {
                                e.preventDefault();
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
                                  <span className="bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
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
                    </div>
                  )}
                </div>
              )}

              {/* Step 2: Pick Standard Open Schedules */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Neuhrazené předpisy ({availableSchedules.length} {availableSchedules.length === 1 ? 'otevřený' : (availableSchedules.length > 1 && availableSchedules.length < 5) ? 'otevřené' : 'otevřených'})
                  </label>
                  {availableSchedules.length > 1 && selectedCustomerId && (
                    <button 
                      type="button" 
                      onClick={handleAutoFifo}
                      className="text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold px-2 py-1 rounded transition-colors"
                    >
                      Zaplatit nejstarší dluhy (FIFO)
                    </button>
                  )}
                </div>

                <div className="border border-slate-200 rounded-xl max-h-[200px] overflow-y-auto divide-y divide-slate-100 bg-white">
                  {availableSchedules.length === 0 ? (
                    <div className="p-4 text-xs">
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
                      const cust = customers.find((c) => c.id === sch.customerId);
                      const isAllocated = allocationsMap[sch.id] !== undefined && allocationsMap[sch.id] > 0;
                      const allocatedAmt = allocationsMap[sch.id] || sch.remainingAmount;

                      return (
                        <label
                          key={sch.id}
                          className={`flex items-center justify-between p-2.5 text-xs transition-colors cursor-pointer ${
                            isAllocated ? 'bg-blue-50 border-l-2 border-blue-600' : 'hover:bg-slate-50 border-l-2 border-transparent'
                          }`}
                        >
                          <div className="flex items-center gap-3 flex-1 min-w-0 pr-4">
                            <input
                              type="checkbox"
                              checked={isAllocated}
                              onChange={() => handleToggleSchedule(sch.id)}
                              className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                            />
                            <div className="flex-1 grid grid-cols-4 gap-4 items-center whitespace-nowrap">
                              <div>
                                <div className="text-[10px] uppercase font-bold text-slate-400">Období</div>
                                <div className="font-medium text-slate-900">{formatPeriod(sch.period)}</div>
                              </div>
                              <div className="min-w-0">
                                <div className="text-[10px] uppercase font-bold text-slate-400">Zařízení</div>
                                <div className="text-slate-800 font-medium" title={dev?.name}>{dev?.name || dev?.code || 'Neznámé'}</div>
                              </div>
                              <div className="text-right">
                                <div className="text-[10px] uppercase font-bold text-slate-400">Předepsáno</div>
                                <div className="text-slate-700 tabular-nums">{formatCurrency(sch.scheduledAmount)}</div>
                              </div>
                              <div className="text-right">
                                <div className="text-[10px] uppercase font-bold text-slate-400">Zbývá doplatit</div>
                                <div className="font-semibold text-slate-900 tabular-nums">{formatCurrency(sch.remainingAmount)}</div>
                              </div>
                            </div>
                          </div>
                          {isAllocated && sch.remainingAmount > 0 && (
                            <div className="flex flex-col gap-1.5 items-end">
                              <div className="flex items-center gap-2">
                                <span className="text-slate-500 text-[11px] hidden sm:inline">Upravit částku:</span>
                                <input
                                  type="number"
                                  min="1"
                                  max={sch.remainingAmount}
                                  value={allocatedAmt}
                                  onChange={(e) => handleAmountChange(sch.id, Number(e.target.value), sch.remainingAmount)}
                                  className="w-24 text-right py-1 px-2 bg-white border border-blue-300 rounded font-mono font-bold text-blue-800 text-xs focus:ring-1 focus:ring-blue-500"
                                  onClick={(e) => e.stopPropagation()}
                                />
                              </div>
                              {allocatedAmt < sch.remainingAmount && (
                                <div className="text-orange-600 font-medium text-[10px] bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded">
                                  Částečná úhrada (zbývá doplatit {formatCurrency(sch.remainingAmount - allocatedAmt)})
                                </div>
                              )}
                            </div>
                          )}
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Step 3: Rozpad úhrady a přeplatku (Zobrazeno pouze u neshod) */}
              {selectedCustomerId && totalAllocated > 0 && (() => {
                const Z = pairingTransaction.amount - totalAllocated;
                if (Z === 0) return null;
                return (
                  <div className="mt-4">
                    {Z > 0 ? (
                      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 font-medium text-xs">
                        Přeplatek +{formatCurrency(Z)} bude uložen do kreditu klienta.
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-50 border border-orange-200 text-orange-800 font-medium text-xs">
                        Částečná úhrada, zbývá doplatit {formatCurrency(Math.abs(Z))}.
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Step 4: Remember Associated Bank Account Checkbox */}
              {selectedCustomerObj && pairingTransaction.counterAccount && pairingTransaction.counterAccount !== 'POKLADNA' && (
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberAccount}
                      onChange={(e) => setRememberAccount(e.target.checked)}
                      className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                    />
                    <span className="text-slate-700 text-[13px]">
                      Trvale přiřadit bankovní účet <strong className="font-mono">{pairingTransaction.counterAccount}</strong> k zákazníkovi <strong>{selectedCustomerObj.name}</strong>
                    </span>
                  </label>
                  {topCandidate && selectedCustomerObj.id !== topCandidate.customerId && (
                    <div className="ml-6 text-[11px] text-amber-700 font-medium">
                      Pozor: Protiúčet {pairingTransaction.counterAccountName || pairingTransaction.counterAccount} bude svázán s {selectedCustomerObj.name}.
                    </div>
                  )}
                </div>
              )}

              {/* Note input */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Poznámka k zaúčtování
                </label>
                <input
                  type="text"
                  value={allocationNote}
                  onChange={(e) => setAllocationNote(e.target.value)}
                  className="w-full text-xs py-1.5 px-3 bg-white border border-slate-300 rounded focus:ring-1 focus:ring-blue-500"
                  placeholder="Např. Ruční ověření platebního dokladu"
                />
              </div>
            </>
          )}

          {/* Footer Actions */}
          <div className="pt-5 border-t border-slate-200 mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            {selectedCustomerId ? (() => {
              const Z = Math.max(0, pairingTransaction.amount - totalAllocated);
              return (
                <div className="flex flex-wrap items-center gap-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
                  <span className="text-slate-600">Platba: <strong className="text-slate-900">{formatCurrency(pairingTransaction.amount)}</strong></span>
                  <span className="text-slate-300">|</span>
                  <span className="text-slate-600">Použito: <strong className="text-slate-900">{formatCurrency(totalAllocated)}</strong></span>
                  <span className="text-slate-300">|</span>
                  <span className="text-slate-600">Zůstatek do kreditu: <strong className={Z > 0 ? "text-indigo-600" : "text-slate-900"}>{formatCurrency(Z)}</strong></span>
                </div>
              );
            })() : <div />}
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                className="text-slate-600 hover:text-slate-900 text-sm font-medium px-4 py-2 transition-colors"
                onClick={() => setPairingTransaction(null)}
              >
                Zrušit
              </button>
              <button
                type="submit"
                disabled={!selectedCustomerId || isSubmitting || (availableSchedules.length > 0 && totalAllocated === 0)}
                className={`text-white text-sm font-semibold px-4 py-2 rounded-xl shadow-xs transition-colors disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed disabled:pointer-events-none disabled:shadow-none flex items-center gap-2 ${
                  selectedCustomerId && availableSchedules.length === 0 
                  ? 'bg-slate-700 hover:bg-slate-600' 
                  : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {isSubmitting ? 'Párování...' : (() => {
                  if (!selectedCustomerId) return 'Vyberte zákazníka a předpis';
                  if (availableSchedules.length > 0 && totalAllocated === 0) return 'Zaškrtněte předpis k úhradě';
                  if (availableSchedules.length === 0) return `Připsat ${formatCurrency(pairingTransaction.amount)} na kredit zákazníka`;
                  
                  const Z = pairingTransaction.amount - totalAllocated;
                  if (Z === 0) return `Potvrdit a spárovat ${formatCurrency(pairingTransaction.amount)}`;
                  if (Z < 0) return `Spárovat ${formatCurrency(pairingTransaction.amount)} (částečná úhrada)`;
                  return `Spárovat ${formatCurrency(totalAllocated)} (+${formatCurrency(Z)} do kreditu)`;
                })()}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
