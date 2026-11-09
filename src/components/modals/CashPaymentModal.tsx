import { matchesSearch } from '../../utils/search';
import { ApiError } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';
import { todayInPrague } from '../../../server/src/shared/dates';
import { isPayableSchedule, isCurrentDebtSchedule } from '../../utils/financeUtils';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Banknote,
  CheckCircle2,
  AlertCircle,
  User,
  Search
} from 'lucide-react';
import { PaymentSchedule } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { isBeyondBillingHorizon, getScheduleEffectiveStatus } from '../../utils/financeUtils';

interface CashPaymentModalProps {
  initialScheduleId?: string | null;
  initialCustomerId?: string | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const CashPaymentModal: React.FC<CashPaymentModalProps> = ({
  initialScheduleId,
  initialCustomerId,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  const comboboxRef = useRef<HTMLDivElement>(null);
  const comboboxMenuRef = useRef<HTMLDivElement>(null);
  const {
    schedules,
    customers,
    devices,
    currentUser,
    recordBatchCashPayment,
    formatCurrency,
    formatDate,
    formatPeriod,
    refreshFinanceData,
  } = useApp();

  // Globální scope vždy začíná bez klienta; karta klienta jej naopak explicitně uzamkne.
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  useEffect(() => {
    setSelectedCustomerId(isOpen && initialCustomerId ? initialCustomerId : null);
  }, [initialCustomerId, isOpen]);

  const lockedCustomer = useMemo(() => {
    if (!selectedCustomerId) return null;
    return customers.find((customer) => customer.id === selectedCustomerId) || null;
  }, [selectedCustomerId, customers]);

  // FILTER ONLY UNPAID / PARTIALLY PAID SCHEDULES (Remaining amount > 0)
  // Ordered chronologically ASCENDING (Oldest due date / overdue first on top)
  const unpaidSchedules = useMemo(() => {
    return schedules
      .filter((s) => isPayableSchedule(s) && !isBeyondBillingHorizon(s))
      .sort((a, b) => {
        const dueA = a.dueDate || a.period || '';
        const dueB = b.dueDate || b.period || '';
        if (dueA !== dueB) return dueA.localeCompare(dueB);
        return a.period.localeCompare(b.period);
      });
  }, [schedules]);

  // Schedules unpaid for this specific customer
  const customerUnpaidSchedules = useMemo(() => {
    if (!lockedCustomer) return [];
    return unpaidSchedules.filter((s) => s.customerId === lockedCustomer.id);
  }, [lockedCustomer, unpaidSchedules]);

  // Search query for Combobox / Filter (in general mode)
  const [comboboxSearch, setComboboxSearch] = useState<string>('');
  const [isComboboxOpen, setIsComboboxOpen] = useState<boolean>(false);

  // Selected schedule IDs for payment (Multi-select support)
  const [selectedScheduleIds, setSelectedScheduleIds] = useState<string[]>([]);

  // Custom amount per schedule ID (defaults to full remaining amount)
  const [itemAmounts, setItemAmounts] = useState<Record<string, number>>({});

  // Payment form state
  const [paymentDate, setPaymentDate] = useState<string>(todayInPrague());
  const [note, setNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isDirectCredit, setIsDirectCredit] = useState<boolean>(false);
  const [directCreditAmount, setDirectCreditAmount] = useState<string>('');

  useOnClickOutside(comboboxRef, () => setIsComboboxOpen(false), isComboboxOpen, [comboboxMenuRef]);
  useOnClickOutside(modalRef, confirmClose, isOpen, [comboboxMenuRef]);
  useOnEscape(() => setIsComboboxOpen(false), isComboboxOpen);
  useOnEscape(confirmClose, isOpen && !isComboboxOpen);

  // Initialize selection when opened or when initialScheduleId/initialCustomerId changes
  useEffect(() => {
    if (!isOpen) {
      // Reset form states when closing
      setSelectedScheduleIds([]);
      setItemAmounts({});
      setNote('');
      setIsDirectCredit(false);
      setDirectCreditAmount('');
      setComboboxSearch('');
      setPaymentDate(todayInPrague());
      return;
    }

    // Refresh receipt number on open just in case

    if (lockedCustomer) {
      const custUnpaid = unpaidSchedules.filter((s) => s.customerId === lockedCustomer.id);
      if (custUnpaid.length > 0) {
        // If a specific initialScheduleId was requested, select it; otherwise select all unpaid schedules
        if (initialScheduleId && custUnpaid.some((s) => s.id === initialScheduleId)) {
          setSelectedScheduleIds([initialScheduleId]);
        } else {
          setSelectedScheduleIds(custUnpaid.map((s) => s.id));
        }

        const amounts: Record<string, number> = {};
        custUnpaid.forEach((s) => {
          amounts[s.id] = s.remainingAmount;
        });
        setItemAmounts(amounts);
      } else {
        setSelectedScheduleIds([]);
        setItemAmounts({});
      }
    } else if (initialScheduleId) {
      const sch = schedules.find((s) => s.id === initialScheduleId);
      if (sch && isPayableSchedule(sch)) {
        setSelectedScheduleIds([sch.id]);
        setItemAmounts({ [sch.id]: sch.remainingAmount });
      }
    } else {
      // Globální otevření nesmí implicitně zvolit klienta ani jeho první předpis.
      setSelectedScheduleIds([]);
      setItemAmounts({});
    }
  }, [isOpen, lockedCustomer, initialScheduleId, schedules, unpaidSchedules]);

  // Search filter matching customer name, email, device name, device code, or VS (for general mode)
  const filteredSuggestions = useMemo(() => {
    const q = comboboxSearch.trim().toLowerCase();
    if (!q) return unpaidSchedules;

    return unpaidSchedules.filter((s) => {
      const cust = customers.find((c) => c.id === s.customerId);
      const dev = devices.find((d) => d.id === s.deviceId);

      return matchesSearch(q, cust?.name, cust?.phone, cust?.email, cust?.ic, cust?.ico, dev?.name, dev?.code, s.vs, s.invoiceNumber);
    });
  }, [unpaidSchedules, comboboxSearch, customers, devices]);

  // Toggle selection of a schedule
  const handleToggleSchedule = (schId: string) => {
    confirmClose.markDirty();
    const sch = schedules.find((s) => s.id === schId);
    if (!sch) return;
    if (selectedScheduleIds.some(id => schedules.find(schedule=>schedule.id===id)?.customerId !== sch.customerId)) {
      setFormError('Jeden hotovostní doklad patří jednomu zákazníkovi. Nejprve zrušte výběr jiného klienta.');
      return;
    }

    setSelectedScheduleIds((prev) => {
      if (prev.includes(schId)) {
        return prev.filter((id) => id !== schId);
      } else {
        // Add to selection
        setItemAmounts((current) => ({
          ...current,
          [schId]: current[schId] !== undefined ? current[schId] : sch.remainingAmount,
        }));
        return [...prev, schId];
      }
    });
  };

  // Select all items currently available
  const handleSelectAll = (itemsToSelect: PaymentSchedule[]) => {
    const ids = itemsToSelect.map((s) => s.id);
    setSelectedScheduleIds(ids);
    setItemAmounts((prev) => {
      const updated = { ...prev };
      itemsToSelect.forEach((s) => {
        if (updated[s.id] === undefined || updated[s.id] <= 0) {
          updated[s.id] = s.remainingAmount;
        }
      });
      return updated;
    });
  };

  // Deselect all items
  const handleDeselectAll = () => {
    setSelectedScheduleIds([]);
  };

  // Change amount for a specific schedule
  const handleAmountChange = (schId: string, val: number) => {
    setFormError(null);
    setItemAmounts((prev) => ({
      ...prev,
      [schId]: isNaN(val) ? 0 : Math.max(0, val),
    }));
  };

  // Set all selected items to full remaining amounts
  const handleSetAllFullAmounts = () => {
    const updated: Record<string, number> = {};
    selectedScheduleIds.forEach((id) => {
      const sch = schedules.find((s) => s.id === id);
      if (sch) updated[id] = sch.remainingAmount;
    });
    setItemAmounts(updated);
  };

  // Calculate grand total of cash to accept
  const totalAmountToPay = useMemo(() => {
    return selectedScheduleIds.reduce((sum, id) => {
      const amount = itemAmounts[id] !== undefined ? itemAmounts[id] : 0;
      return sum + amount;
    }, 0);
  }, [selectedScheduleIds, itemAmounts]);



  if (!isOpen) return null;

  const isCustomerLocked = !!lockedCustomer;
  const isCustomerFullySettled = isCustomerLocked && customerUnpaidSchedules.length === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const deposit = isDirectCredit || isCustomerFullySettled;
    const received = deposit ? Number(directCreditAmount) : totalAmountToPay;
    if (received <= 0 || !Number.isFinite(received) || (deposit ? !selectedCustomerId : selectedScheduleIds.length === 0)) return;

    setFormError(null);
    setIsSubmitting(true);
    try {
      const itemsToRecord = (deposit ? [] : selectedScheduleIds)
        .map((id) => ({
          scheduleId: id,
          amount: Math.min(itemAmounts[id] || 0,schedules.find(schedule=>schedule.id===id)?.remainingAmount || 0),
        }))
        .filter((item) => item.amount > 0);

      const success = await recordBatchCashPayment({
        items: itemsToRecord,
        customerId: selectedCustomerId || schedules.find(schedule=>schedule.id===selectedScheduleIds[0])?.customerId,
        directAmount: received,
        paymentDate,
        note: note.trim() || undefined,
        cashierName: currentUser?.fullName || 'Neznámý',
      });

      if (success) {
        confirmClose.markClean();
        if (onSuccess) onSuccess();

        onClose();
      } else {
        setFormError('Platbu se nepodařilo zaevidovat. Zkontrolujte zadané údaje a zkuste to znovu.');
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        try { await refreshFinanceData(); } catch { /* The original error remains visible. */ }
        setFormError('Zůstatky se mezitím změnily. Data byla obnovena; zkontrolujte částky nebo použijte Doplatit celé částky.');
      } else {
        setFormError(getErrorMessage(error, 'Platbu se nepodařilo uložit.'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
        <div
          ref={modalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="cash-modal-title"
          className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[calc(100dvh-2rem)] my-auto flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        >
          {/* Header */}
          <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between bg-emerald-50/70 shrink-0">
            <div className="flex items-center gap-2">
              <div className="p-1 rounded bg-emerald-100 text-emerald-700">
                <Banknote className="w-3.5 h-3.5" />
              </div>
              <div>
                <h3 id="cash-modal-title" className="text-sm font-semibold text-slate-900">
                  Příjem hotovostní platby do pokladny
                </h3>
                <p className="text-xs text-slate-500">
                  {lockedCustomer
                    ? `Vystavení příjmového pokladního dokladu pro: ${lockedCustomer.name}`
                    : 'Vystavení příjmového pokladního dokladu (PPD) a okamžité zaúčtování'}
                </p>
              </div>
            </div>
            <button
              onClick={confirmClose}
              aria-label="Zavřít dialog"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Form body */}
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 text-xs min-h-0">
            {/* 1. LOCKED CUSTOMER BANNER OR GENERAL SEARCH */}
            {isCustomerLocked ? (
              <div className="space-y-2">
                {/* Fixed Plátce Banner / Badge */}
                <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-2 rounded bg-blue-100 text-blue-700 shrink-0">
                      <User className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs uppercase font-bold text-blue-700 tracking-wider">
                        Plátce (Karta klienta)
                      </div>
                      <div className="font-bold text-slate-900 text-sm truncate">
                        {lockedCustomer.name}
                      </div>
                      <div className="text-xs text-slate-600 font-mono flex flex-wrap items-center gap-x-2">
                        {lockedCustomer.ic && (
                          <span>
                            E-mail: <strong className="text-slate-800">{lockedCustomer.email || '—'}</strong>
                          </span>
                        )}
                        {lockedCustomer.dic && (
                          <span>
                            • DIČ: <strong className="text-slate-800">{lockedCustomer.dic}</strong>
                          </span>
                        )}
                        {lockedCustomer.city && (
                          <span className="truncate">
                            • {[lockedCustomer.street, lockedCustomer.city].filter(Boolean).join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-left sm:text-right shrink-0 border-t sm:border-t-0 sm:border-l border-blue-200 pt-2 sm:pt-0 sm:pl-3">
                    <div className="text-xs text-slate-500 uppercase font-semibold">Celkový dluh (bez budoucích období)</div>
                    <div
                      className={`font-mono font-bold text-sm ${
                        customerUnpaidSchedules.length > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatCurrency(
                        customerUnpaidSchedules.filter(isCurrentDebtSchedule).reduce((sum, s) => sum + s.remainingAmount, 0)
                      )}
                    </div>
                  </div>
                </div>

                {/* 2. CASE A: ZERO DEBT EMPTY STATE */}
                {isCustomerFullySettled || isDirectCredit ? (
                  <div className="space-y-3">
                    {isCustomerFullySettled && !isDirectCredit && (
                      <div className="px-3 py-1.5 bg-emerald-50/50 border border-emerald-200 rounded-lg flex items-center gap-2">
                        <div className="text-emerald-700 shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold text-slate-900">
                            Zákazník nemá žádný nedoplatek
                          </h4>
                          <p className="text-xs text-emerald-700">
                            Můžete však vložit hotovost jako mimořádnou zálohu na kredit.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                      <div className="flex items-center justify-between mb-3 border-b border-slate-200 pb-2">
                        <h3 className="text-sm font-semibold text-slate-800">
                          Zadat mimořádnou zálohu / vklad na kredit klienta
                        </h3>
                        {!isCustomerFullySettled && (
                          <button
                            type="button"
                            onClick={() => setIsDirectCredit(false)}
                            className="text-xs font-semibold text-primary hover:text-blue-800 bg-blue-50 px-3 py-1.5 rounded-md transition-colors"
                          >
                            Zpět na úhradu předpisů
                          </button>
                        )}
                      </div>

                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                            Částka k vložení (Kč) <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            required
                            value={directCreditAmount}
                            onChange={(e) => setDirectCreditAmount(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors shadow-xs font-mono font-bold text-slate-800"
                            placeholder="Např. 5000"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                              Datum platby
                            </label>
                            <input
                              type="date"
                              required
                              value={paymentDate}
                              onChange={(e) => setPaymentDate(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors shadow-xs"
                            />
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-1.5">
                              <label className="text-xs font-semibold text-slate-600">
                                Číslo dokladu (PPD)
                              </label>

                            </div>
                            <input
                              type="text"
                              required
                              aria-label="Číslo pokladního dokladu (PPD)"
                      value="Přidělí se po uložení" readOnly
                              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors shadow-xs font-mono"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                            Účel platby / Poznámka
                          </label>
                          <input
                            type="text"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Např. Kauce, Předplatné na další období..."
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors shadow-xs"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* 2. CASE B: UNPAID SCHEDULES LIST */
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-slate-800 font-bold flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span>Předpisy k úhradě ({selectedScheduleIds.length} z {customerUnpaidSchedules.length} vybráno)</span>
                        <span className="text-rose-500">*</span>
                      </label>
                      <div className="flex items-center gap-2">
                        {selectedScheduleIds.length < customerUnpaidSchedules.length ? (
                          <button
                            type="button"
                            onClick={() => handleSelectAll(customerUnpaidSchedules)}
                            className="text-xs text-primary hover:text-blue-800 font-semibold cursor-pointer"
                          >
                            Označit vše
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleDeselectAll}
                            className="text-xs text-slate-500 hover:text-slate-700 font-semibold cursor-pointer"
                          >
                            Odznačit vše
                          </button>
                        )}
                        <span className="text-slate-700">•</span>
                        <button
                          type="button"
                          onClick={handleSetAllFullAmounts}
                          className="text-xs text-primary hover:text-blue-800 font-semibold cursor-pointer"
                        >
                          Doplatit celé částky
                        </button>
                      </div>
                    </div>

                    {/* Checkbox selectable list */}
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1 subtle-scrollbar">
                        {customerUnpaidSchedules.map((sch) => {
                          const dev = devices.find((d) => d.id === sch.deviceId);
                          const isSelected = selectedScheduleIds.includes(sch.id);
                          const currentAmount = itemAmounts[sch.id] !== undefined ? itemAmounts[sch.id] : sch.remainingAmount;

                          return (
                            <div
                              key={sch.id}
                              onClick={event=>{if(!(event.target instanceof HTMLInputElement))handleToggleSchedule(sch.id);}}
                              className={`bg-white border rounded p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs cursor-pointer transition-all ${
                                isSelected
                                  ? 'border-emerald-400 bg-emerald-50/40 ring-1 ring-emerald-300'
                                  : 'border-slate-200 hover:border-slate-300 opacity-75'
                              }`}
                            >
                              <div className="flex items-start gap-2 flex-1 min-w-0">
                                <input
                                  id={`chk-${sch.id}`}
                                  name={`chk-${sch.id}`}
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => handleToggleSchedule(sch.id)}
                                  className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-slate-900 text-xs">
                                      {formatPeriod(sch.period)}
                                    </span>
                                    <span className="text-xs bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-mono">
                                      {dev?.name || 'Zařízení'}
                                    </span>
                                    {getScheduleEffectiveStatus(sch) === 'overdue' && (
                                      <span className="text-xs inline-flex items-center gap-1 bg-rose-50 border border-rose-200 text-rose-700 px-1.5 py-0.5 rounded-full font-semibold">
                                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"></span>
                                        Po splatnosti
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-slate-500 font-mono mt-0.5 flex flex-wrap items-center gap-x-2">
                                    <span>VS: <strong className="text-blue-700">{sch.vs}</strong></span>
                                    <span>• Splatnost: {formatDate(sch.dueDate)}</span>
                                    {sch.paidAmount > 0 && (
                                      <span>• Již zaplaceno: {formatCurrency(sch.paidAmount)}</span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div
                                className="flex items-center justify-between sm:justify-end gap-2 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="text-right font-mono">
                                  <span className="text-xs text-slate-600 block font-sans">
                                    K doplacení: <strong className="text-slate-700">{formatCurrency(sch.remainingAmount)}</strong>
                                  </span>
                                  <div className="flex items-center gap-1 justify-end mt-0.5">
                                    <input
                                      type="number"
                                      min="1"
                                      step="1"
                                      disabled={!isSelected}
                                      value={currentAmount === 0 ? '' : currentAmount}
                                      onChange={(e) => handleAmountChange(sch.id, e.target.value === '' ? 0 : Number(e.target.value))}
                                      placeholder="0"
                                      className="w-24 px-2 py-1 bg-white border border-slate-300 rounded text-right font-mono font-bold text-emerald-700 text-xs focus:border-blue-500 focus:outline-hidden disabled:bg-slate-100 disabled:text-slate-600"
                                    />
                                    <span className="text-slate-500 text-xs">Kč</span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* GENERAL MODE (Opened without customer lock) */
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-slate-800 font-bold flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span>1. Výběr předpisů k úhradě</span>
                    <span className="text-rose-500">*</span>
                    <span className="text-xs text-slate-500 font-normal">
                      (Zobrazují se výhradně předpisy s nedoplatkem)
                    </span>
                  </label>
                  {selectedScheduleIds.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSetAllFullAmounts}
                      className="text-xs text-primary hover:text-blue-800 font-semibold cursor-pointer"
                    >
                      Doplatit celé částky
                    </button>
                  )}
                </div>

                {/* Searchable Input with dropdown */}
                <div ref={comboboxRef} className="relative">
                  <div className="relative flex items-center">
                    <Search className="w-4 h-4 text-slate-600 absolute left-3 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Vyhledat předpis dle: Zákazníka, e-mailu, zařízení nebo VS..."
                      onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setIsComboboxOpen(true); requestAnimationFrame(() => comboboxMenuRef.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus()); } }}
                      aria-label="Hledat předpis podle zákazníka, telefonu, VS nebo zařízení"
                      value={comboboxSearch}
                      onChange={(e) => {
                        setComboboxSearch(e.target.value);
                        setIsComboboxOpen(true);
                      }}
                      onFocus={() => setIsComboboxOpen(true)}
                      onClick={() => setIsComboboxOpen(true)}
                      className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 focus:outline-hidden text-xs text-slate-800 font-medium"
                    />
                    {comboboxSearch && (
                      <button
                        type="button"
                        onClick={() => setComboboxSearch('')}
                        className="absolute right-2.5 text-xs text-slate-600 hover:text-slate-600 font-bold px-1 cursor-pointer"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Combobox Dropdown Results */}
                  {isComboboxOpen && (
                    <FloatingDropdown anchorRef={comboboxRef} menuRef={comboboxMenuRef} className="bg-white border border-slate-200 rounded-lg shadow-xl divide-y divide-slate-100">
                      <div className="px-3 py-1.5 bg-slate-50 text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                        <span>Nalezené neuhrazené předpisy ({filteredSuggestions.length})</span>
                        <button
                          type="button"
                          onClick={() => setIsComboboxOpen(false)}
                          className="text-slate-600 hover:text-slate-700 font-sans normal-case text-xs cursor-pointer"
                        >
                          Zavřít našeptávač ✕
                        </button>
                      </div>

                      {filteredSuggestions.length === 0 ? (
                        <div className="p-3 text-center text-slate-500 text-xs">
                          Nenalezen žádný neuhrazený předpis pro hledaný výraz.
                        </div>
                      ) : (
                        filteredSuggestions.map((s) => {
                          const cust = customers.find((c) => c.id === s.customerId);
                          const dev = devices.find((d) => d.id === s.deviceId);
                          const isSelected = selectedScheduleIds.includes(s.id);

                          return (
                            <div
                              key={s.id}
                              onClick={(event) => { if (!(event.target instanceof HTMLInputElement)) handleToggleSchedule(s.id); }}
                              className={`p-2.5 hover:bg-emerald-50/60 cursor-pointer transition-colors flex items-center justify-between gap-2 ${
                                isSelected ? 'bg-emerald-50/90' : ''
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <input
                                  aria-label={`Vybrat předpis ${cust?.name || "Zákazník"} ${dev?.name || ""} ${s.period}`}
                                  id={`chk-${s.id}`}
                                  name={`chk-${s.id}`}
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => handleToggleSchedule(s.id)}
                                  className="rounded text-emerald-600 focus:ring-emerald-500"
                                />
                                <div>
                                  <div className="font-semibold text-slate-900 flex flex-wrap items-center gap-x-1.5 break-words">
                                    <span>{cust?.name || 'Zákazník'}</span>
                                    <span className="text-xs text-slate-600 font-mono">E-mail: {cust?.email}</span>
                                  </div>
                                  <div className="text-xs text-slate-600 font-mono flex flex-wrap items-center gap-x-1.5">
                                    <span>{dev?.name}</span>
                                    <span className="text-slate-600">•</span>
                                    <span className="text-blue-700 font-bold">VS: {s.vs}</span>
                                    <span className="text-slate-600">•</span>
                                    <span className="text-slate-500">Období: {formatPeriod(s.period)}</span>
                                  </div>
                                </div>
                              </div>

                              <div className="text-right font-mono">
                                <span className="text-xs text-slate-600 block font-sans uppercase">Nedoplatek</span>
                                <span className="font-bold text-rose-700 text-xs">
                                  {formatCurrency(s.remainingAmount)}
                                </span>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </FloatingDropdown>
                  )}
                </div>

                {/* Selected Schedules Card List / Breakdown Table */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs font-bold text-slate-700 uppercase tracking-wider">
                    <span>Položky vybrané k úhradě ({selectedScheduleIds.length})</span>
                    <span className="font-mono font-bold text-emerald-700 text-xs">
                      Celkem: {formatCurrency(totalAmountToPay)}
                    </span>
                  </div>

                  {selectedScheduleIds.length === 0 ? (
                    <div className="px-3 py-1.5 border border-amber-200 bg-amber-50/60 rounded flex items-center gap-2 text-amber-900">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      Vyberte alespoň jeden předpis k úhradě pomocí našeptávače výše.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1 subtle-scrollbar">
                      {selectedScheduleIds
                        .map((id) => schedules.find((s) => s.id === id))
                        .filter((s): s is PaymentSchedule => !!s)
                        .sort((a, b) => {
                          const dueA = a.dueDate || a.period || '';
                          const dueB = b.dueDate || b.period || '';
                          if (dueA !== dueB) return dueA.localeCompare(dueB);
                          return a.period.localeCompare(b.period);
                        })
                        .map((sch) => {
                          const cust = customers.find((c) => c.id === sch.customerId);
                          const dev = devices.find((d) => d.id === sch.deviceId);
                          const currentAmount = itemAmounts[sch.id] !== undefined ? itemAmounts[sch.id] : sch.remainingAmount;

                          return (
                            <div
                              key={sch.id}
                              className="bg-white border border-slate-200 rounded p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs"
                            >
                              <div className="flex-1">
                                <div className="flex items-center justify-between sm:justify-start gap-2">
                                  <span className="font-bold text-slate-900">{cust?.name}</span>
                                  <span className="text-xs bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono">
                                    {formatPeriod(sch.period)}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-500 font-mono mt-0.5">
                                  {dev?.name} • VS: <strong className="text-blue-700">{sch.vs}</strong> • Splatnost: {formatDate(sch.dueDate)}
                                </div>
                              </div>

                              <div className="flex items-center gap-2">
                                <div className="text-right font-mono">
                                  <span className="text-xs text-slate-600 block font-sans">Nedoplatek: {formatCurrency(sch.remainingAmount)}</span>
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="number"
                                      min="1"
                                      step="1"
                                      value={currentAmount === 0 ? '' : currentAmount}
                                      onChange={(e) => handleAmountChange(sch.id, e.target.value === '' ? 0 : Number(e.target.value))}
                                      placeholder="0"
                                      className="w-24 px-2 py-1 bg-slate-50 border border-slate-300 rounded text-right font-mono font-bold text-emerald-700 text-xs focus:bg-white focus:border-blue-500 focus:outline-hidden"
                                    />
                                    <span className="text-slate-500 text-xs">Kč</span>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={event=>{if(!(event.target instanceof HTMLInputElement))handleToggleSchedule(sch.id);}}
                                  className="p-1 rounded text-slate-600 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                  title="Odebrat z dokladu"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* FORM FIELDS - ONLY SHOWN IF NOT FULLY SETTLED */}
            {!isCustomerFullySettled && !isDirectCredit && (
              <>
                {/* 2. READ-ONLY CASHIER & DATE */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      Přijal / Pokladník <span className="text-slate-600 font-normal text-xs">(Automaticky dle přihlášení)</span>
                    </label>
                    <div className="relative">
                      <User className="w-3.5 h-3.5 text-slate-600 absolute left-2.5 top-2.5" />
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={currentUser?.fullName || 'Neznámý'}
                        className="w-full pl-8 pr-3 py-2 bg-slate-100 border border-slate-200 rounded text-slate-800 text-xs font-semibold cursor-not-allowed select-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      Datum přijetí hotovosti <span className="text-rose-500">*</span>
                    </label>
                    <CzechDateInput
                      required
                      value={paymentDate}
                      onChange={setPaymentDate}
                    />
                  </div>
                </div>

                {/* 3. RECEIPT NUMBER (PPD) & PURPOSE */}
                <div className="grid grid-cols-1 sm:grid-cols-2 items-end gap-3">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-1">
                      <label className="text-slate-700 font-semibold">
                        Číslo pokladního dokladu (PPD) <span className="text-rose-500">*</span>
                      </label>

                    </div>
                    <input
                      type="text"
                      required
                      aria-label="Číslo pokladního dokladu (PPD)"
                      value="Přidělí se po uložení" readOnly
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 focus:outline-hidden text-slate-800 font-mono text-xs font-bold text-emerald-700"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      Účel platby / Poznámka (nepovinné)
                    </label>
                    <input
                      type="text"
                      placeholder="např. Úhrada nájmu v hotovosti na provozovně"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 focus:outline-hidden text-slate-800 text-xs"
                    />
                  </div>
                </div>

                {/* Financial Grand Total Confirmation Card */}
                <div className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-lg text-slate-900 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div>
                      <div className="font-bold text-xs">
                        K přijetí v hotovosti: {formatCurrency(totalAmountToPay)}
                      </div>
                      <div className="text-xs text-emerald-700">
                        Na předpisy: {formatCurrency(selectedScheduleIds.reduce((sum,id)=>sum+Math.min(itemAmounts[id]||0,schedules.find(schedule=>schedule.id===id)?.remainingAmount||0),0))}. Do kreditu: {formatCurrency(Math.max(0,totalAmountToPay-selectedScheduleIds.reduce((sum,id)=>sum+Math.min(itemAmounts[id]||0,schedules.find(schedule=>schedule.id===id)?.remainingAmount||0),0)))}. Číslo PPD se přidělí při uložení.
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
            </div>

            {formError && (
              <div role="alert" className="px-3 py-2 border-t border-rose-200 bg-rose-50 text-xs font-semibold text-rose-800 shrink-0">
                {formError}
              </div>
            )}

            {/* Pinned Footer */}
            <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={confirmClose}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors cursor-pointer"
              >
                {isCustomerFullySettled && !isDirectCredit ? 'Zavřít' : 'Zrušit'}
              </button>

              {(isDirectCredit || isCustomerFullySettled) ? (
                <button
                  type="submit"
                  disabled={isSubmitting || !directCreditAmount || parseFloat(directCreditAmount) <= 0}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Banknote className="w-4 h-4" />
                  <span>{isSubmitting ? 'Zapisuji...' : 'Zaevidovat vklad a vystavit PPD'}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isSubmitting || selectedScheduleIds.length === 0 || totalAmountToPay <= 0}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Banknote className="w-4 h-4" />
                  <span>{isSubmitting ? 'Zapisuji...' : 'Zaevidovat platbu & vystavit PPD'}</span>
                </button>
              )}
            </div>
          </form>
        </div>
      </div>,
      document.body
  );
};
