import './modal-workspace.css';
import { matchesSearch } from '../../utils/search';
import { ApiError } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';
import { wholeCrownsError } from '../../utils/formatters';
import { todayInPrague } from '../../../server/src/shared/dates';
import { isPayableSchedule, isCurrentDebtSchedule } from '../../utils/financeUtils';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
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
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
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
      setFormError(null);
      setFieldErrors({});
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
      setFormError('Jeden hotovostní doklad patří jednomu zákazníkovi. Nejprve zrušte výběr jiného zákazníka.');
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



  const rejectAmount = (fieldId: string, raw: string) => {
    const rejected = wholeCrownsError(raw);
    const next = { ...fieldErrors };
    if (rejected) next[fieldId] = rejected;
    else delete next[fieldId];
    setFieldErrors(next);
    setFormError(Object.values(next)[0] ?? null);
    if (rejected) requestAnimationFrame(() => document.getElementById(fieldId)?.focus());
    return rejected;
  };

  if (!isOpen) return null;

  const isCustomerLocked = !!lockedCustomer;
  const isCustomerFullySettled = isCustomerLocked && customerUnpaidSchedules.length === 0;

  const cashReceived = isDirectCredit || isCustomerFullySettled ? Number(directCreditAmount) || 0 : totalAmountToPay;
  const cashAllocated = isDirectCredit || isCustomerFullySettled ? 0 : selectedScheduleIds.reduce((sum, id) =>
    sum + Math.min(itemAmounts[id] || 0, schedules.find(schedule => schedule.id === id)?.remainingAmount || 0), 0);
  const cashCredit = Math.max(0, cashReceived - cashAllocated);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const deposit = isDirectCredit || isCustomerFullySettled;
    const received = deposit ? Number(directCreditAmount) : totalAmountToPay;
    const firstErrorId = Object.keys(fieldErrors)[0];
    if (firstErrorId) {
      setFormError(fieldErrors[firstErrorId]);
      document.getElementById(firstErrorId)?.focus();
      return;
    }
    if (!paymentDate) { setFormError('Zadejte datum přijetí hotovosti.'); document.getElementById(deposit ? 'cash-direct-credit-date' : 'cash-payment-date')?.focus(); return; }
    if (deposit && wholeCrownsError(directCreditAmount)) {
      const message = 'Zadejte částku v celých korunách.';
      setFieldErrors((prev) => ({ ...prev, 'cash-direct-credit-amount': message }));
      setFormError(message);
      document.getElementById('cash-direct-credit-amount')?.focus();
      return;
    }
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
    <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs workspace-drawer-overlay">
        <div
          ref={modalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="cash-modal-title"
          className="workspace-drawer bg-surface shadow-popover border-l border-rule flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="dialog-heading   border-b border-rule flex items-center justify-between bg-surface-subtle shrink-0">
            <div className="flex items-center gap-2.5">

              <div>
                <h3 id="cash-modal-title" className="text-base font-semibold text-ink">
                  Příjem hotovostní platby do pokladny
                </h3>
                <p className="text-xs text-muted">
                  {lockedCustomer
                    ? `Vystavení příjmového pokladního dokladu pro: ${lockedCustomer.name}`
                    : 'Vystavení příjmového pokladního dokladu (PPD) a okamžité zaúčtování'}
                </p>
              </div>
            </div>
            <button
              onClick={confirmClose}
              aria-label="Zavřít dialog"
              className="p-2 rounded-lg text-muted hover:text-ink hover:bg-surface-hover/70 transition-colors cursor-pointer min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Form body */}
          <form noValidate onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="dialog-body flex-1 overflow-y-auto  space-y-4 text-xs min-h-0">
            {/* 1. LOCKED CUSTOMER BANNER OR GENERAL SEARCH */}
            {isCustomerLocked ? (
              <div className="space-y-4">
                {/* Compact Payer Bar */}
                <div className="pb-3 border-b border-rule flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-ink text-xs truncate">
                          {lockedCustomer.name}
                        </span>
                        <span className="text-xs text-muted">Plátce</span>
                      </div>
                      <div className="text-xs text-muted tabular-nums flex flex-wrap items-center gap-x-2">
                        {lockedCustomer.ic && (
                          <span>
                            E-mail: <strong className="text-ink-secondary font-medium">{lockedCustomer.email || '—'}</strong>
                          </span>
                        )}
                        {lockedCustomer.dic && (
                          <span>
                           ; DIČ: <strong className="text-ink-secondary font-medium">{lockedCustomer.dic}</strong>
                          </span>
                        )}
                        {lockedCustomer.city && (
                          <span className="truncate">
                           ; {[lockedCustomer.street, lockedCustomer.city].filter(Boolean).join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-left sm:text-right shrink-0 border-t sm:border-t-0 sm:border-l border-rule pt-2 sm:pt-0 sm:pl-3">
                    <div className="text-xs text-muted">Celkový dluh (bez budoucích období)</div>
                    <div
                      className={`tabular-nums font-semibold text-sm ${
                        customerUnpaidSchedules.length > 0 ? 'text-danger' : 'text-success'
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
                      <div className="px-3.5 py-2.5 bg-surface-subtle border border-rule rounded-lg flex items-center gap-2.5">
                        <div className="text-success shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold text-ink">
                            Zákazník nemá žádný nedoplatek
                          </h4>
                          <p className="text-xs text-muted">
                            Můžete však vložit hotovost jako mimořádnou zálohu na kredit.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="border-t border-rule pt-3">
                      <div className="flex items-center justify-between mb-3 border-b border-rule pb-2.5">
                        <h3 className="text-xs font-semibold text-ink">
                          Zadat mimořádnou zálohu / vklad na kredit zákazníka
                        </h3>
                        {!isCustomerFullySettled && (
                          <button
                            type="button"
                            onClick={() => setIsDirectCredit(false)}
                            className="text-xs font-semibold text-primary-ink hover:underline px-2 py-1 rounded transition-colors"
                          >
                            Zpět na úhradu předpisů
                          </button>
                        )}
                      </div>

                      <div className="space-y-3">
                        <div>
                          <label htmlFor="cash-direct-credit-amount" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                            Částka k vložení (Kč) <span className="text-danger">*</span>
                          </label>
                          <input
                            id="cash-direct-credit-amount"
                            type="number"
                            min="1"
                            step="1"
                            required
                            value={directCreditAmount}
                            aria-invalid={fieldErrors['cash-direct-credit-amount'] ? true : undefined}
                            aria-describedby={fieldErrors['cash-direct-credit-amount'] ? 'cash-direct-credit-amount-error' : undefined}
                            onChange={(e) => {
                              if (rejectAmount('cash-direct-credit-amount', e.target.value)) return;
                              setDirectCreditAmount(e.target.value);
                            }}
                            className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors tabular-nums font-semibold text-ink"
                            placeholder="Např. 5000"
                          />
                          {fieldErrors['cash-direct-credit-amount'] && <p id="cash-direct-credit-amount-error" className="mt-1 text-xs font-medium text-danger">{fieldErrors['cash-direct-credit-amount']}</p>}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="cash-direct-credit-date" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                              Datum platby
                            </label>
                            <CzechDateInput
                              id="cash-direct-credit-date"
                              required
                              value={paymentDate}
                              onChange={setPaymentDate}
                            />
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-1.5">
                              <label htmlFor="cash-direct-credit-ppd" className="text-xs font-semibold text-ink-secondary">
                                Číslo dokladu (PPD)
                              </label>

                            </div>
                            <input
                              id="cash-direct-credit-ppd"
                              type="text"
                              required
                              aria-label="Číslo pokladního dokladu (PPD)"
                              value="Přidělí se po uložení" readOnly
                              className="w-full px-3 py-2 bg-surface-subtle border border-rule rounded-md text-sm text-muted tabular-nums"
                            />
                          </div>
                        </div>

                        <div>
                          <label htmlFor="cash-direct-credit-note" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                            Účel platby / Poznámka
                          </label>
                          <input
                            id="cash-direct-credit-note"
                            type="text"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Např. Kauce, Předplatné na další období..."
                            className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* 2. CASE B: UNPAID SCHEDULES LIST (Primary Content) */
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-ink font-semibold flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span>Předpisy k úhradě ({selectedScheduleIds.length} z {customerUnpaidSchedules.length} vybráno)</span>
                        <span className="text-danger">*</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {selectedScheduleIds.length < customerUnpaidSchedules.length ? (
                          <button
                            type="button"
                            onClick={() => handleSelectAll(customerUnpaidSchedules)}
                            className="text-xs text-primary-ink hover:underline font-semibold cursor-pointer"
                          >
                            Označit vše
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleDeselectAll}
                            className="text-xs text-muted hover:text-ink-secondary font-semibold cursor-pointer"
                          >
                            Odznačit vše
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={handleSetAllFullAmounts}
                          className="text-xs text-primary-ink hover:underline font-semibold cursor-pointer"
                        >
                          Doplatit celé částky
                        </button>
                      </div>
                    </div>

                    {/* Checkbox selectable list */}
                    <div className="border border-rule rounded-lg divide-y divide-rule bg-surface overflow-hidden ">
                        {customerUnpaidSchedules.map((sch) => {
                          const dev = devices.find((d) => d.id === sch.deviceId);
                          const isSelected = selectedScheduleIds.includes(sch.id);
                          const currentAmount = itemAmounts[sch.id] !== undefined ? itemAmounts[sch.id] : sch.remainingAmount;

                          return (
                            <div
                              key={sch.id}
                              onClick={event=>{if(!(event.target instanceof HTMLInputElement))handleToggleSchedule(sch.id);}}
                              className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-primary-soft/35'
                                  : 'bg-surface hover:bg-surface-subtle opacity-80'
                              }`}
                            >
                              <div className="flex items-start gap-2.5 flex-1 min-w-0">
                                <input
                                  id={`chk-${sch.id}`}
                                  name={`chk-${sch.id}`}
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => handleToggleSchedule(sch.id)}
                                  className="mt-0.5 rounded text-primary focus:ring-primary cursor-pointer"
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-ink text-xs">
                                      {formatPeriod(sch.period)}
                                    </span>
                                    <span className="text-xs text-ink-secondary tabular-nums">
                                      {dev?.name || 'Zařízení'}
                                    </span>
                                    {getScheduleEffectiveStatus(sch) === 'overdue' && (
                                      <span className="text-xs text-danger font-medium">

                                        Po splatnosti
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-muted tabular-nums mt-1 flex flex-wrap items-center gap-x-3">
                                    <span>VS: <strong className="text-ink-secondary">{sch.vs}</strong></span>
                                    <span>Splatnost: {formatDate(sch.dueDate)}</span>
                                    {sch.paidAmount > 0 && (
                                      <span>Již zaplaceno: {formatCurrency(sch.paidAmount)}</span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div
                                className="flex items-center justify-between sm:justify-end gap-2 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="text-right tabular-nums">
                                  <span className="text-xs text-muted block font-sans">
                                    K doplacení: <strong className="text-ink-secondary">{formatCurrency(sch.remainingAmount)}</strong>
                                  </span>
                                  <div className="flex items-center gap-1.5 justify-end mt-1">
                                    <input
                                      id={`cash-amount-${sch.id}`}
                                      type="number"
                                      min="1"
                                      step="1"
                                      disabled={!isSelected}
                                      value={currentAmount === 0 ? '' : currentAmount}
                                      onChange={(e) => {
                                        if (rejectAmount(`cash-amount-${sch.id}`, e.target.value)) return;
                                        handleAmountChange(sch.id, e.target.value === '' ? 0 : Number(e.target.value));
                                      }}
                                      placeholder="0"
                                      aria-invalid={fieldErrors[`cash-amount-${sch.id}`] ? true : undefined}
                                      aria-describedby={fieldErrors[`cash-amount-${sch.id}`] ? `cash-amount-error-${sch.id}` : undefined}
                                      aria-label={`Částka na předpis ${dev?.name || 'zařízení'}, ${formatPeriod(sch.period)}, Kč`}
                                      className="w-28 px-2.5 py-1 bg-surface border border-rule-strong rounded-md text-right tabular-nums font-semibold text-ink text-xs focus:border-primary focus:outline-hidden disabled:bg-surface-raised disabled:text-muted"
                                    />
                                    {fieldErrors[`cash-amount-${sch.id}`] && <span id={`cash-amount-error-${sch.id}`} className="block text-left text-xs font-medium text-danger">{fieldErrors[`cash-amount-${sch.id}`]}</span>}
                                    <span className="text-muted text-xs">Kč</span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* GENERAL MODE (Opened without customer lock) */
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="cash-schedule-search" className="text-ink font-semibold flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span>1. Výběr předpisů k úhradě</span>
                    <span className="text-danger">*</span>
                    <span className="text-xs text-muted font-normal">
                      (Zobrazují se výhradně předpisy s nedoplatkem)
                    </span>
                  </label>
                  {selectedScheduleIds.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSetAllFullAmounts}
                      className="text-xs text-primary-ink hover:underline font-semibold cursor-pointer"
                    >
                      Doplatit celé částky
                    </button>
                  )}
                </div>

                {/* Searchable Input with dropdown */}
                <div ref={comboboxRef} className="relative">
                  <div className="relative flex items-center">
                    <Search className="w-4 h-4 text-muted absolute left-3 pointer-events-none" />
                    <input
                      id="cash-schedule-search"
                      type="text"
                      placeholder="Vyhledat předpis dle: Zákazníka, e-mailu, zařízení nebo VS..."
                      onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setIsComboboxOpen(true); requestAnimationFrame(() => comboboxMenuRef.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus()); } }}
                      aria-label="Hledat předpis podle zákazníka, telefonu, VS nebo zařízení"
                      aria-expanded={isComboboxOpen}
                      aria-controls="cash-schedule-suggestions"
                      value={comboboxSearch}
                      onChange={(e) => {
                        setComboboxSearch(e.target.value);
                        setIsComboboxOpen(true);
                      }}
                      onFocus={() => setIsComboboxOpen(true)}
                      onClick={() => setIsComboboxOpen(true)}
                      className="w-full pl-9 pr-16 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:outline-hidden text-xs text-ink font-medium"
                    />
                    {comboboxSearch && (
                      <button
                        type="button"
                        onClick={() => setComboboxSearch('')}
                        aria-label="Vymazat hledání předpisů"
                        className="absolute right-2.5 text-xs text-muted hover:text-ink font-semibold px-1 cursor-pointer"
                      >
                        Vymazat
                      </button>
                    )}
                  </div>

                  {/* Combobox Dropdown Results */}
                  {isComboboxOpen && (
                    <FloatingDropdown anchorRef={comboboxRef} menuRef={comboboxMenuRef} className="bg-surface border border-rule rounded-lg shadow-popover divide-y divide-rule">
                      <div id="cash-schedule-suggestions" role="group" aria-label="Nalezené předpisy k úhradě">
                      <div className="px-3 py-1.5 bg-surface-subtle text-xs font-semibold text-muted flex items-center justify-between">
                        <span>Nalezené neuhrazené předpisy ({filteredSuggestions.length})</span>
                        <button
                          type="button"
                          onClick={() => setIsComboboxOpen(false)}
                          className="text-ink-secondary hover:text-ink font-sans normal-case text-xs cursor-pointer"
                        >
                          Zavřít našeptávač ✕
                        </button>
                      </div>

                      {filteredSuggestions.length === 0 ? (
                        <div className="p-3 text-center text-muted text-xs">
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
                              className={`p-2.5 hover:bg-surface-subtle cursor-pointer transition-colors flex items-center justify-between gap-2 ${
                                isSelected ? 'bg-primary-soft/40' : ''
                              }`}
                            >
                              <div className="flex items-center gap-2.5">
                                <input
                                  aria-label={`Vybrat předpis ${cust?.name || "Zákazník"} ${dev?.name || ""} ${s.period}`}
                                  id={`chk-${s.id}`}
                                  name={`chk-${s.id}`}
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => handleToggleSchedule(s.id)}
                                  className="rounded text-primary focus:ring-primary"
                                />
                                <div>
                                  <div className="font-semibold text-ink flex flex-wrap items-center gap-x-1.5 break-words">
                                    <span>{cust?.name || 'Zákazník'}</span>
                                    <span className="text-xs text-muted tabular-nums">E-mail: {cust?.email}</span>
                                  </div>
                                  <div className="text-xs text-ink-secondary tabular-nums flex flex-wrap items-center gap-x-1.5">
                                    <span>{dev?.name}</span>

                                    <span className="text-primary-ink font-semibold">VS: {s.vs}</span>

                                    <span className="text-muted">Období: {formatPeriod(s.period)}</span>
                                  </div>
                                </div>
                              </div>

                              <div className="text-right tabular-nums">
                                <span className="text-xs text-muted block font-sans">Nedoplatek</span>
                                <span className="font-semibold text-danger text-xs">
                                  {formatCurrency(s.remainingAmount)}
                                </span>
                              </div>
                            </div>
                          );
                        })
                      )}
                      </div>
                    </FloatingDropdown>
                  )}
                </div>

                {/* Selected Schedules Card List / Breakdown Table */}
                <div className="border-t border-rule pt-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs font-semibold text-ink-secondary">
                    <span>Položky vybrané k úhradě ({selectedScheduleIds.length})</span>
                    <span className="tabular-nums font-semibold text-ink text-xs">
                      Celkem: {formatCurrency(totalAmountToPay)}
                    </span>
                  </div>

                  {selectedScheduleIds.length === 0 ? (
                    <div className="px-3 py-2 border border-rule bg-surface rounded-md flex items-center gap-2 text-muted">
                      <AlertCircle className="w-3.5 h-3.5 text-muted shrink-0" />
                      Vyberte alespoň jeden předpis k úhradě pomocí našeptávače výše.
                    </div>
                  ) : (
                    <div className="divide-y divide-rule border border-rule rounded-lg bg-surface overflow-hidden ">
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
                              className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <div className="flex-1">
                                <div className="flex items-center justify-between sm:justify-start gap-2">
                                  <span className="font-semibold text-ink">{cust?.name}</span>
                                  <span className="text-xs text-ink-secondary tabular-nums">
                                    {formatPeriod(sch.period)}
                                  </span>
                                </div>
                                <div className="text-xs text-muted tabular-nums mt-0.5">
                                  {dev?.name}; VS: <strong className="text-ink-secondary">{sch.vs}</strong>; Splatnost: {formatDate(sch.dueDate)}
                                </div>
                              </div>

                              <div className="flex items-center gap-2">
                                <div className="text-right tabular-nums">
                                  <span className="text-xs text-muted block font-sans">Nedoplatek: {formatCurrency(sch.remainingAmount)}</span>
                                  <div className="flex items-center gap-1.5 mt-0.5">
                                    <input
                                      id={`cash-amount-${sch.id}`}
                                      type="number"
                                      min="1"
                                      step="1"
                                      value={currentAmount === 0 ? '' : currentAmount}
                                      onChange={(e) => {
                                        if (rejectAmount(`cash-amount-${sch.id}`, e.target.value)) return;
                                        handleAmountChange(sch.id, e.target.value === '' ? 0 : Number(e.target.value));
                                      }}
                                      placeholder="0"
                                      aria-invalid={fieldErrors[`cash-amount-${sch.id}`] ? true : undefined}
                                      aria-describedby={fieldErrors[`cash-amount-${sch.id}`] ? `cash-amount-error-${sch.id}` : undefined}
                                      aria-label={`Částka na předpis ${dev?.name || 'zařízení'}, ${formatPeriod(sch.period)}, Kč`}
                                      className="w-28 px-2.5 py-1 bg-surface border border-rule-strong rounded-md text-right tabular-nums font-semibold text-ink text-xs focus:border-primary focus:outline-hidden"
                                    />
                                    {fieldErrors[`cash-amount-${sch.id}`] && <span id={`cash-amount-error-${sch.id}`} className="block text-left text-xs font-medium text-danger">{fieldErrors[`cash-amount-${sch.id}`]}</span>}
                                    <span className="text-muted text-xs">Kč</span>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={event=>{if(!(event.target instanceof HTMLInputElement))handleToggleSchedule(sch.id);}}
                                  className="p-1.5 rounded-md text-muted hover:text-danger hover:bg-danger-soft transition-colors cursor-pointer"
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
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label htmlFor="cash-cashier-name" className="block text-ink-secondary font-semibold mb-1">
                      Přijal / Pokladník <span className="text-muted font-normal text-xs">(přihlášený uživatel)</span>
                    </label>
                    <div className="relative">
                      <User className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2.5" />
                      <input
                        id="cash-cashier-name"
                        type="text"
                        readOnly
                        disabled
                        value={currentUser?.fullName || 'Neznámý'}
                        className="w-full pl-8 pr-3 py-2 bg-surface-subtle border border-rule rounded-md text-ink-secondary text-xs font-medium cursor-not-allowed select-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="cash-payment-date" className="block text-ink-secondary font-semibold mb-1">
                      Datum přijetí hotovosti <span className="text-danger">*</span>
                    </label>
                    <CzechDateInput
                      id="cash-payment-date"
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
                      <label htmlFor="cash-ppd-number" className="text-ink-secondary font-semibold">
                        Číslo pokladního dokladu (PPD) <span className="text-danger">*</span>
                      </label>

                    </div>
                    <input
                      id="cash-ppd-number"
                      type="text"
                      required
                      aria-label="Číslo pokladního dokladu (PPD)"
                      value="Přidělí se po uložení" readOnly
                      className="w-full px-3 py-2 bg-surface-subtle border border-rule rounded-md text-muted tabular-nums text-xs font-medium"
                    />
                  </div>

                  <div>
                    <label htmlFor="cash-payment-note" className="block text-ink-secondary font-semibold mb-1">
                      Účel platby / Poznámka (nepovinné)
                    </label>
                    <input
                      id="cash-payment-note"
                      type="text"
                      placeholder="např. Úhrada nájmu v hotovosti na provozovně"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:outline-hidden text-ink text-xs"
                    />
                  </div>
                </div>

              </>
            )}
            </div>

            {formError && (
              <div role="alert" className="dialog-actions  py-2.5 border-t border-danger-border bg-danger-soft text-xs font-semibold text-danger shrink-0">
                {formError}
              </div>
            )}

            <div className="payment-balance-strip tabular-nums" aria-live="polite" aria-atomic="true">
              <div><span>Částka platby</span><strong>{formatCurrency(cashReceived)}</strong></div>
              <div><span>Na předpisy</span><strong>{formatCurrency(cashAllocated)}</strong></div>
              <div className={cashCredit > 0 ? 'text-primary-ink' : 'text-success'}><span>{cashCredit > 0 ? 'Přeplatek do kreditu' : 'Zbývá rozdělit'}</span><strong>{formatCurrency(cashCredit)}</strong></div>
            </div>

            {/* Pinned Footer */}
            <div className="dialog-actions   border-t border-rule bg-surface-subtle flex flex-wrap items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={confirmClose}
                className="px-4 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-subtle transition-colors cursor-pointer"
              >
                {isCustomerFullySettled && !isDirectCredit ? 'Zavřít' : 'Zrušit'}
              </button>

              {(isDirectCredit || isCustomerFullySettled) ? (
                <button
                  type="submit"
                  disabled={isSubmitting || !directCreditAmount || parseFloat(directCreditAmount) <= 0}
                  className="px-4 py-1.5 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover active:bg-primary-hover disabled:opacity-50 rounded-md transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                >

                  <span>{isSubmitting ? 'Zapisuji...' : 'Přijmout vklad a vystavit PPD'}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isSubmitting || selectedScheduleIds.length === 0 || totalAmountToPay <= 0}
                  className="px-4 py-1.5 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover active:bg-primary-hover disabled:opacity-50 rounded-md transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                >

                  <span>{isSubmitting ? 'Zapisuji...' : 'Přijmout platbu a vystavit PPD'}</span>
                </button>
              )}
            </div>
          </form>
        </div>
      </div>,
      document.body
  );
};
