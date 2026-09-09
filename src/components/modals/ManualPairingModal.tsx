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
  UserCheck,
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
import { evaluateTransactionPairing } from '../../utils/pairingEngine';
import { MatchCandidate, PaymentSchedule, Device } from '../../types';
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

  // Evaluate intelligent candidate recommendations
  const evaluationResult = useMemo(() => {
    if (!pairingTransaction) return null;
    return evaluateTransactionPairing(pairingTransaction, customers, devices, schedules);
  }, [pairingTransaction, customers, devices, schedules]);

  const topCandidate = evaluationResult?.topCandidate;

  // Initialize form when pairingTransaction opens or candidate is computed
  useEffect(() => {
    if (pairingTransaction) {
      setSuccessMessage(null);
      setRememberPayerName(pairingTransaction.counterAccountName || '');
      setRememberRelationship('Přidružený plátce');
      setCustomFutureSchedules([]);

      if (topCandidate && pairingTransaction.status === 'requires_confirmation') {
        setSelectedCustomerId(topCandidate.customerId);
        setCustomerSearchQuery(topCandidate.customerName);
        setRememberAccount(true);

        // Pre-fill allocations from topCandidate
        const initialMap: { [scheduleId: string]: number } = {};
        topCandidate.matchedSchedules.forEach((ms) => {
          initialMap[ms.scheduleId] = ms.allocatedAmount;
        });
        setAllocationsMap(initialMap);

        if (topCandidate.matchedAccount) {
          setRememberRelationship(topCandidate.matchedAccount.relationship || 'Přidružený plátce');
        }
        setAllocationNote('');
      } else {
        setSelectedCustomerId('');
        setCustomerSearchQuery('');
        setAllocationsMap({});
        setAllocationNote('');
        setRememberAccount(false);
      }
    }
  }, [pairingTransaction, topCandidate]);

  const handleApplySuggestion = () => {
    if (topCandidate) {
      setSelectedCustomerId(topCandidate.customerId);
      setCustomerSearchQuery(topCandidate.customerName);
      setRememberAccount(true);
      const initialMap: { [scheduleId: string]: number } = {};
      topCandidate.matchedSchedules.forEach((ms) => {
        initialMap[ms.scheduleId] = ms.allocatedAmount;
      });
      setAllocationsMap(initialMap);
      if (topCandidate.matchedAccount) {
        setRememberRelationship(topCandidate.matchedAccount.relationship || 'Přidružený plátce');
      }
    }
  };

  // Active devices of currently selected customer
  const customerActiveDevices = useMemo(() => {
    if (!selectedCustomerId) return [];
    return devices.filter((d) => d.customerId === selectedCustomerId && d.status === 'Aktivní');
  }, [selectedCustomerId, devices]);

  // All unpaid/partially paid schedules matching customer / search filter
  const availableSchedules = useMemo(() => {
    let list = schedules.filter((s) => s.status !== 'paid' && s.remainingAmount > 0);
    if (selectedCustomerId) {
      list = list.filter((s) => s.customerId === selectedCustomerId);
    }
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      list = list.filter((s) => {
        const cust = customers.find((c) => c.id === s.customerId);
        const dev = devices.find((d) => d.id === s.deviceId);
        return (
          s.vs.includes(q) ||
          s.period.includes(q) ||
          (cust && cust.name.toLowerCase().includes(q)) ||
          (dev && dev.name.toLowerCase().includes(q))
        );
      });
    }
    return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [schedules, selectedCustomerId, searchTerm, customers, devices]);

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
    if (!topCandidate) return '';
    if (topCandidate.priority === 1 || topCandidate.reasons.some(r => r.includes('Variabilní symbol'))) {
      return 'Shoda variabilního symbolu.';
    }
    if (topCandidate.priority === 2 || topCandidate.reasons.some(r => r.includes('Bankovní účet'))) {
      return 'Účet je přiřazen k tomuto zákazníkovi.';
    }
    if (topCandidate.reasons.some(r => r.includes('zprávě pro příjemce'))) {
      return `Systém navrhuje zákazníka na základě shody '${topCandidate.customerName}' nalezené ve zprávě pro příjemce.`;
    }
    if (topCandidate.reasons.some(r => r.includes('Jméno odesílatele'))) {
      return `Systém navrhuje zákazníka na základě shody '${topCandidate.customerName}' nalezené ve jménu odesílatele.`;
    }
    return 'Systém navrhuje zákazníka na základě odpovídající částky a otevřených předpisů.';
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
  const handleApplyCandidate = (cand: MatchCandidate) => {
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
                <div className="font-bold text-slate-900 text-lg tabular-nums">{formatCurrency(pairingTransaction.amount)}</div>
              </div>
              <div className="w-px h-8 bg-slate-200"></div>
              <div>
                <div className="text-slate-500 text-[10px] uppercase tracking-wider font-bold mb-0.5">Protiúčet</div>
                <div className="text-slate-900 font-medium text-sm">
                  {pairingTransaction.counterAccountName || 'Neznámý'} <span className="text-slate-500 text-xs font-mono ml-1">({pairingTransaction.counterAccount || 'Bez čísla'})</span>
                </div>
              </div>
            </div>
            
            {pairingTransaction.message && (
              <div className="flex-1 max-w-sm text-right">
                <div className="text-slate-500 text-[10px] uppercase tracking-wider font-bold mb-0.5">Zpráva pro příjemce</div>
                <div className="text-slate-700 italic text-sm truncate bg-white px-2 py-1 rounded border border-slate-200 inline-block max-w-full">
                  "{pairingTransaction.message}"
                </div>
              </div>
            )}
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
              {topCandidate && pairingTransaction.status === 'requires_confirmation' && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 mt-2 mb-1 flex items-center gap-3">
                  <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-emerald-900">
                      Doporučená shoda: Rozpoznáno dle VS a částky k zákazníkovi{' '}
                      <span className="font-bold">{topCandidate.customerName}</span>
                    </p>
                  </div>
                </div>
              )}

              {topCandidate && pairingTransaction.status === 'unassigned' && !selectedCustomerId && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 mt-2 mb-1 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-blue-900">
                      Systém navrhuje zákazníka <span className="font-bold">{topCandidate.customerName}</span> na základě shody v transakci.
                    </p>
                    <p className="text-[11px] text-blue-700 mt-0.5">{getBannerReasonText()}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleApplySuggestion}
                    className="shrink-0 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded transition-colors flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Aplikovat návrh
                  </button>
                </div>
              )}

              {/* Step 1: Select Customer */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  1. Výběr zákazníka
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="relative">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-600 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        placeholder="Hledat zákazníka..."
                        value={customerSearchQuery}
                        onChange={(e) => {
                          setCustomerSearchQuery(e.target.value);
                          setIsCustomerDropdownOpen(true);
                          if (e.target.value === '') {
                            setSelectedCustomerId('');
                            setAllocationsMap({});
                            setCustomFutureSchedules([]);
                          }
                        }}
                        onFocus={() => setIsCustomerDropdownOpen(true)}
                        onBlur={() => setTimeout(() => setIsCustomerDropdownOpen(false), 200)}
                        className="w-full text-xs py-2 pl-8 pr-3 bg-white border border-slate-300 rounded focus:ring-1 focus:ring-blue-500 focus:border-blue-500 font-medium"
                      />
                    </div>
                    {isCustomerDropdownOpen && (
                      <div className="absolute z-10 w-full mt-1 bg-white border border-slate-200 rounded-md shadow-lg max-h-48 overflow-auto">
                        <div
                          className="px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer text-slate-500"
                          onClick={() => {
                            setSelectedCustomerId('');
                            setCustomerSearchQuery('');
                            setAllocationsMap({});
                            setCustomFutureSchedules([]);
                            setIsCustomerDropdownOpen(false);
                          }}
                        >
                          — Všichni zákazníci —
                        </div>
                        {customers
                          .filter(c => c.name.toLowerCase().includes(customerSearchQuery.toLowerCase()))
                          .map((c) => {
                            const unpaidSchedules = schedules.filter((s) => s.customerId === c.id && s.status !== 'paid' && s.remainingAmount > 0);
                            return (
                              <div
                                key={c.id}
                                className="px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer flex justify-between items-center"
                                onClick={() => {
                                  setSelectedCustomerId(c.id);
                                  setCustomerSearchQuery(c.name);
                                  setAllocationsMap({});
                                  setCustomFutureSchedules([]);
                                  setIsCustomerDropdownOpen(false);
                                }}
                              >
                                <span className="font-medium text-slate-900">{c.name}</span>
                                <span className="text-slate-500">{unpaidSchedules.length} neuhrazených</span>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-600 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        placeholder="Filtr předpisů dle VS, kódu zařízení..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full text-xs py-2 pl-8 pr-3 bg-white border border-slate-300 rounded focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Step 2: Pick Standard Open Schedules */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    2. Neuhrazené předpisy ({availableSchedules.length} otevřených)
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Zaškrtněte předpisy k úhradě
                  </span>
                </div>

                <div className="border border-slate-200 rounded max-h-48 overflow-y-auto divide-y divide-slate-100 bg-white">
                  {availableSchedules.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">
                      Nebyly nalezeny žádné otevřené neuhrazené předpisy pro vybraného zákazníka.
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
                            <div className="flex-1 grid grid-cols-4 gap-4 items-center">
                              <div>
                                <div className="text-[10px] uppercase font-bold text-slate-400">Období</div>
                                <div className="font-medium text-slate-900">{formatPeriod(sch.period)}</div>
                              </div>
                              <div>
                                <div className="text-[10px] uppercase font-bold text-slate-400">Zařízení</div>
                                <div className="text-slate-800 font-medium truncate" title={dev?.name}>{dev?.name || dev?.code || 'Neznámé'}</div>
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
                                <div className="text-slate-500 text-[10px] italic">
                                  Částečná úhrada. Zbývající nedoplatek: {formatCurrency(sch.remainingAmount - allocatedAmt)} (stav bude Částečně uhrazeno).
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

              {/* Step 3: Rozpad úhrady a přeplatku */}
              {remainingTxAmount > 0 && (
                <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-lg space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-emerald-950 text-xs uppercase tracking-wider mb-1.5">
                        Rozpad úhrady a přeplatku
                      </h4>
                      <ul className="space-y-1">
                        {/* Bullet: co jde na zaškrtnuté předpisy */}
                        {(Object.entries(allocationsMap) as [string, number][]).filter(([, amt]) => amt > 0).map(([schId, amt]) => {
                          const sch = allKnownSchedules.find(s => s.id === schId);
                          return sch ? (
                            <li key={schId} className="text-[11px] text-emerald-900">
                              <span className="mr-1 text-emerald-600">•</span>
                              <span className="font-semibold">{formatCurrency(amt)}</span> bude použito na doplacení předpisu{' '}
                              <span className="font-semibold">{formatPeriod(sch.period)}</span>
                            </li>
                          ) : null;
                        })}
                        {/* Bullet: zbývající přeplatek */}
                        <li className="text-[11px] text-emerald-900">
                          <span className="mr-1 text-emerald-600">•</span>
                          Zbývajících <span className="font-semibold">{formatCurrency(remainingTxAmount)}</span> bude alokováno jako předplatba na budoucí období
                          {customerActiveDevices.length > 0 && (
                            <span className="text-emerald-700"> ({formatPeriod(nextSuggestedPeriod)})</span>
                          )}
                        </li>
                      </ul>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {remainingTxAmount > 0 && customerActiveDevices.length > 0 && (
                        <button
                          type="button"
                          onClick={handleAutoBreakdownOverpayment}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-semibold text-xs transition-colors"
                        >
                          Rozpadnout přeplatek ({formatCurrency(remainingTxAmount)})
                        </button>
                      )}

                      {customerActiveDevices.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleAddFuturePeriod()}
                          className="px-2.5 py-1.5 bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-800 rounded font-semibold text-xs transition-colors flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5 text-emerald-600" />
                          <span>+ Přidat měsíc ({formatPeriod(nextSuggestedPeriod)})</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Future Prepayment Breakdown Table */}
                  {futureAllocatedSchedules.length > 0 ? (
                    <div className="border border-emerald-200 rounded-md overflow-hidden bg-white">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-emerald-100/60 border-b border-emerald-200 text-emerald-950 font-semibold">
                          <tr>
                            <th className="py-2 px-3">Budoucí období</th>
                            <th className="py-2 px-3">Zařízení</th>
                            <th className="py-2 px-3">Splatnost</th>
                            <th className="py-2 px-3 text-right">Předepsáno</th>
                            <th className="py-2 px-3 text-right">Alokovaná částka (Kč)</th>
                            <th className="py-2 px-3 text-center">Stav po zaúčtování</th>
                            <th className="py-2 px-2 text-center w-8"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-emerald-50 text-slate-800">
                          {futureAllocatedSchedules.map((fSch) => {
                            const dev = devices.find((d) => d.id === fSch.deviceId);
                            const allocatedAmt = allocationsMap[fSch.id] || 0;

                            return (
                              <tr key={fSch.id} className="hover:bg-emerald-50/40 font-mono">
                                <td className="py-2 px-3 font-semibold font-sans text-slate-900">
                                  {formatPeriod(fSch.period)}
                                </td>
                                <td className="py-2 px-3 font-sans text-slate-700">
                                  <span className="font-mono font-semibold text-slate-900">{dev?.code || fSch.deviceId}</span>{' '}
                                  <span className="text-slate-500 text-[11px]">({dev?.name})</span>
                                </td>
                                <td className="py-2 px-3 text-slate-600">
                                  {formatCzechDate(fSch.dueDate)}
                                </td>
                                <td className="py-2 px-3 text-right text-slate-600">
                                  {formatCurrency(fSch.scheduledAmount)}
                                </td>
                                <td className="py-2 px-3 text-right">
                                  <input
                                    type="number"
                                    min="1"
                                    value={allocatedAmt}
                                    onChange={(e) => handleAmountChange(fSch.id, Number(e.target.value))}
                                    className="w-28 text-right py-1 px-2 bg-emerald-50/50 border border-emerald-300 rounded font-mono font-bold text-emerald-900 text-xs focus:ring-1 focus:ring-emerald-500 focus:bg-white"
                                  />
                                </td>
                                <td className="py-2 px-3 text-center font-sans">
                                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-sm bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold text-[11px]">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                                    <span>Předplaceno</span>
                                  </span>
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveFutureSchedule(fSch.id)}
                                    className="p-1 text-slate-600 hover:text-rose-600 rounded transition-colors"
                                    title="Odebrat toto budoucí období"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              )}

              {/* Step 4: Remember Associated Bank Account Checkbox */}
              {selectedCustomerObj && pairingTransaction.counterAccount && pairingTransaction.counterAccount !== 'POKLADNA' && (
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberAccount}
                    onChange={(e) => setRememberAccount(e.target.checked)}
                    className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                  />
                  <span className="text-slate-700 text-[13px]">
                    Přiřadit účet <strong className="font-mono">{pairingTransaction.counterAccount}</strong> k zákazníkovi <strong>{selectedCustomerObj.name}</strong> pro budoucí automatické párování
                  </span>
                </label>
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
          <div className="pt-5 border-t border-slate-200 mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              className="text-slate-600 hover:text-slate-900 text-sm font-medium px-4 py-2 transition-colors"
              onClick={() => setPairingTransaction(null)}
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={totalAllocated <= 0 || isSubmitting}
              className="bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold px-4 py-2 rounded-xl shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {isSubmitting ? 'Párování...' : `Potvrdit a spárovat ${formatCurrency(pairingTransaction.amount)}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
