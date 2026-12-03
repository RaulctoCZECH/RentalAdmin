import { useCan } from '../../context/AuthContext';
import './modal-workspace.css';
import { canonicalBankAccount } from '../../../server/src/shared/accounts';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Edit,
  UserPlus,
  Save,
  CreditCard,
  Plus,
  Trash2,
  AlertCircle,
  User,
  FileText
} from 'lucide-react';
import { Customer, CustomerStatus, AssociatedBankAccount } from '../../types';
import { useApp } from '../../context/AppContext';
import { getErrorMessage } from '../../utils/errors';
import { Button } from '../ui/Button';
import { CzechDateInput } from '../common/CzechDateInput';
import { useOnClickOutside, useOnEscape, useFocusTrap } from '../../hooks/useDismiss';

interface AccountEntry {
  id: string;
  accountNumber: string;
  payerName: string;
}

function bankAccountDraftError(accountNumber: string, bankCode: string, fields: { number: string; code: string }): { field: string; message: string } | null {
  const rawAccNum = accountNumber.trim();
  const rawBankCode = bankCode.trim();
  if (!rawAccNum) return { field: fields.number, message: 'Zadejte číslo bankovního účtu.' };
  if (!/^(\d{1,6}-)?\d{2,10}$/.test(rawAccNum)) return { field: fields.number, message: 'Číslo účtu má neplatný formát (např. 123456789 nebo 19-123456789).' };
  if (!rawBankCode) return { field: fields.code, message: 'Kód banky je povinný.' };
  if (!/^\d{4}$/.test(rawBankCode)) return { field: fields.code, message: 'Kód banky musí mít 4 číslice.' };
  return null;
}

interface CustomerDraft {
  firstName: string; lastName: string; status: CustomerStatus; phone: string; email: string;
  variableSymbol: string; address: string; relationshipStartDate: string; note: string; accounts: AccountEntry[];
}

function initialDraft(customer?: Customer | null): CustomerDraft {
  const rawName = [customer?.firstName, customer?.lastName].filter(Boolean).join(' ').trim() || customer?.name?.trim() || '';
  const parts = rawName.split(/\s+/);
  const lastName = customer?.firstName || customer?.lastName ? customer.lastName || '' : parts.length > 1 ? parts.pop() || '' : '';
  const firstName = customer?.firstName || customer?.lastName ? customer.firstName || '' : parts.join(' ');
  const accounts: AccountEntry[] = [];
  const add = (accountNumber: string, payerName: string, id: string, primary = false) => {
    if (!accountNumber.trim() || accounts.some(a => a.accountNumber.trim() === accountNumber.trim())) return;
    const entry = { id, accountNumber, payerName };
    if (primary) accounts.unshift(entry); else accounts.push(entry);
  };
  customer?.associatedAccounts?.forEach((a, index) => add(a.accountNumber, a.payerName || rawName, a.id || `acc-${index}`));
  if (customer?.bankAccount) add(customer.bankAccount.trim(), rawName, 'acc-primary', true);
  customer?.bankAccounts?.forEach((a, index) => add(typeof a === 'string' ? a : a.account || '', typeof a === 'string' ? rawName : a.note || rawName, typeof a === 'string' ? `acc-leg-${index}` : a.id || `acc-leg-${index}`));
  return { firstName, lastName, status: customer?.status || 'active', phone: customer?.phone || '', email: customer?.email || '', variableSymbol: customer?.variableSymbol || '',
    address: [customer?.street, customer?.city, customer?.zip].filter(Boolean).join(', ') || customer?.address || '',
    relationshipStartDate: customer?.createdDate || customer?.createdAt?.slice(0, 10) || new Date().toISOString().slice(0, 10), note: customer?.note || '', accounts };
}

function draftSignature(draft: CustomerDraft): string {
  const name = [draft.firstName.trim(), draft.lastName.trim()].filter(Boolean).join(' ');
  return JSON.stringify({ ...draft, firstName: draft.firstName.trim(), lastName: draft.lastName.trim(), phone: draft.phone.trim(), email: draft.email.trim(), variableSymbol: draft.variableSymbol.trim(), address: draft.address.trim(), note: draft.note.trim(),
    accounts: draft.accounts.map(a => ({ account: canonicalBankAccount(a.accountNumber) || a.accountNumber.trim(), payer: a.payerName.trim() || name })) });
}

interface EditCustomerModalProps {
  customer?: Customer | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (savedCustomer: Customer) => void;
}

export const EditCustomerModal: React.FC<EditCustomerModalProps> = ({
  customer,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { addCustomer, updateCustomer } = useApp();
  const isNew = !customer;

  // Sekce 1: Základní & kontaktní údaje
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [status, setStatus] = useState<CustomerStatus>('active');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const mayEditMatching = useCan()('customers.matching') || isNew;
  const [variableSymbol, setVariableSymbol] = useState('');
  const [address, setAddress] = useState('');
  const [relationshipStartDate, setRelationshipStartDate] = useState('');

  // Sekce 2: Bankovní účty
  const [accounts, setAccounts] = useState<AccountEntry[]>([]);
  const [newAccNumber, setNewAccNumber] = useState('');
  const [newBankCode, setNewBankCode] = useState('');
  const [newPayerName, setNewPayerName] = useState('');
  const [isPayerNameManuallyEdited, setIsPayerNameManuallyEdited] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editAccNumber, setEditAccNumber] = useState('');
  const [editBankCode, setEditBankCode] = useState('');
  const [editPayerName, setEditPayerName] = useState('');

  // Sekce 3: Interní poznámka
  const [note, setNote] = useState('');

  const [errorField, setErrorField] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const baselineSignature = useRef('');
  useLayoutEffect(() => {
    if (!isOpen) return;
    const draft = initialDraft(customer);
    setFirstName(draft.firstName); setLastName(draft.lastName); setStatus(draft.status);
    setPhone(draft.phone); setEmail(draft.email); setVariableSymbol(draft.variableSymbol);
    setAddress(draft.address); setRelationshipStartDate(draft.relationshipStartDate); setNote(draft.note);
    setAccounts(draft.accounts); setNewPayerName([draft.firstName, draft.lastName].filter(Boolean).join(' '));
    setNewAccNumber(''); setNewBankCode(''); setIsPayerNameManuallyEdited(false);
    setEditingAccountId(null); setEditAccNumber(''); setEditBankCode(''); setEditPayerName('');
    setErrorMsg(null); setErrorField('');
    baselineSignature.current = draftSignature(draft);
  }, [customer, isOpen]);

  const currentSignature = draftSignature({ firstName, lastName, status, phone, email, variableSymbol, address, relationshipStartDate, note, accounts });
  const hasUnsavedChanges = () => currentSignature !== baselineSignature.current || Boolean(newAccNumber.trim() || newBankCode.trim()) || editingAccountId !== null ||
    (isPayerNameManuallyEdited && newPayerName.trim() !== [firstName.trim(), lastName.trim()].filter(Boolean).join(' '));

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen, hasUnsavedChanges);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);
  useFocusTrap(modalRef, isOpen);

  if (!isOpen) return null;

  // Handle synchronization of first & last name to payerName
  const updatePayerNameFromNames = (fName: string, lName: string) => {
    if (!isPayerNameManuallyEdited) {
      const combined = [fName.trim(), lName.trim()].filter(Boolean).join(' ');
      setNewPayerName(combined);
    }
  };

  const handleFirstNameChange = (val: string) => {
    setFirstName(val);
    updatePayerNameFromNames(val, lastName);
  };

  const handleLastNameChange = (val: string) => {
    setLastName(val);
    updatePayerNameFromNames(firstName, val);
  };

  const handlePayerNameChange = (val: string) => {
    setNewPayerName(val);
    setIsPayerNameManuallyEdited(true);
  };

  const handleAccNumberChange = (val: string) => {
    // If user pasted something like "123456789/0100" into account number
    if (val.includes('/')) {
      const parts = val.split('/');
      setNewAccNumber(parts[0].trim());
      if (parts[1] && !newBankCode) {
        setNewBankCode(parts[1].trim().slice(0, 4));
      }
    } else {
      setNewAccNumber(val);
    }
  };

  const handleAddAccount = () => {
    const rawAccNum = newAccNumber.trim();
    const rawBankCode = newBankCode.trim();
    const draftError = bankAccountDraftError(rawAccNum, rawBankCode, { number: 'customerAccountNumber', code: 'customerBankCode' });
    if (draftError) {
      setErrorField(draftError.field);
      setErrorMsg(draftError.message);
      return;
    }

    const fullAccountNumber = `${rawAccNum}/${rawBankCode}`;

    if (accounts.some((a) => a.accountNumber.trim().toLowerCase() === fullAccountNumber.toLowerCase())) {
      setErrorField('customerAccountNumber');
      setErrorMsg('Tento bankovní účet již v seznamu existuje.');
      return;
    }

    const combinedName = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');
    const finalPayerName = newPayerName.trim() || combinedName || 'Klient';

    const newEntry: AccountEntry = {
      id: `acc-${Date.now()}`,
      accountNumber: fullAccountNumber,
      payerName: finalPayerName,
    };

    confirmClose.markDirty();
    setAccounts([...accounts, newEntry]);
    setNewAccNumber('');
    setNewBankCode('');
    // Reset payer name back to sync with current combined name
    setNewPayerName(combinedName);
    setIsPayerNameManuallyEdited(false);
    setErrorMsg(null);
  };

  const handleRemoveAccount = (id: string) => {
    confirmClose.markDirty();
    if (editingAccountId === id) setEditingAccountId(null);
    setAccounts(accounts.filter((a) => a.id !== id));
  };

  const startAccountEdit = (account: AccountEntry) => {
    const [number, code = ''] = account.accountNumber.split('/');
    setEditingAccountId(account.id);
    setEditAccNumber(number);
    setEditBankCode(code);
    setEditPayerName(account.payerName);
    setErrorMsg(null);
    setErrorField('');
  };

  const handleConfirmAccountEdit = () => {
    if (!editingAccountId) return;
    const draftError = bankAccountDraftError(editAccNumber, editBankCode, { number: 'editAccountNumber', code: 'editBankCode' });
    if (draftError) {
      setErrorField(draftError.field);
      setErrorMsg(draftError.message);
      return;
    }
    const fullAccountNumber = `${editAccNumber.trim()}/${editBankCode.trim()}`;
    if (accounts.some((account) => account.id !== editingAccountId && account.accountNumber.trim().toLowerCase() === fullAccountNumber.toLowerCase())) {
      setErrorField('editAccountNumber');
      setErrorMsg('Tento bankovní účet již v seznamu existuje.');
      return;
    }
    const combinedName = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');
    confirmClose.markDirty();
    setAccounts(accounts.map((account) => account.id === editingAccountId
      ? { ...account, accountNumber: fullAccountNumber, payerName: editPayerName.trim() || combinedName || 'Klient' }
      : account));
    setEditingAccountId(null);
    setErrorMsg(null);
    setErrorField('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isSubmitting) return;
    if (editingAccountId) { setErrorMsg('Rozepsanou úpravu účtu nejprve potvrďte, nebo ji zrušte.'); return; }
    if (newAccNumber.trim() || newBankCode.trim()) { setErrorMsg('Rozepsaný bankovní účet nejprve potvrďte tlačítkem Přidat účet, nebo jeho pole vyprázdněte.'); return; }
    if (!isNew && currentSignature === baselineSignature.current) {
      confirmClose.markClean();
      onClose();
      return;
    }
    if (variableSymbol && (!/^\d{1,10}$/.test(variableSymbol) || /^0+$/.test(variableSymbol))) { setErrorField('customerVs');setErrorMsg('VS musí obsahovat 1 až 10 číslic a nesmí být nulový.');return; }
    const trimmedFirstName = firstName.trim();
    const trimmedLastName = lastName.trim();
    const fullName = [trimmedFirstName, trimmedLastName].filter(Boolean).join(' ');
    const trimmedPhone = phone.trim();

    if (!trimmedFirstName) {
      setErrorField('customerFirstName');
      setErrorMsg('Vyplňte jméno zákazníka.');
      return;
    }

    if (!trimmedLastName) {
      setErrorField('customerLastName');
      setErrorMsg('Vyplňte příjmení zákazníka.');
      return;
    }

    if (!trimmedPhone) {
      setErrorField('customerPhone');
      setErrorMsg('Vyplňte kontaktní telefon zákazníka.');
      return;
    }
    const phoneDigits = trimmedPhone.replace(/\D/g, '');
    if (phoneDigits.length < 9) {
      setErrorField('customerPhone');
      setErrorMsg('Telefon musí obsahovat alespoň 9 číslic.');
      return;
    }

    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorField('customerEmail');
      setErrorMsg('Zadejte platnou e-mailovou adresu.');
      return;
    }

    // Build bank accounts for persistence
    const primaryAccountStr = accounts.length > 0 ? accounts[0].accountNumber.trim() : null;
    const allAccountNumbers = accounts.map((a) => a.accountNumber.trim());
    const bankAccountObjects = accounts.map((a, index) => ({
      id: a.id || `acc-${Date.now()}-${index}`,
      account: a.accountNumber.trim(),
      note: a.payerName.trim() || fullName,
    }));

    const associatedAccountsList: AssociatedBankAccount[] = accounts.map((a, idx) => ({
      id: a.id || `acc-${Date.now()}-${idx}`,
      accountNumber: a.accountNumber.trim(),
      payerName: a.payerName.trim() || fullName,
      addedAt: new Date().toISOString().slice(0, 10),
    }));

    const now = new Date().toISOString().slice(0, 10);
    const generatedVs = variableSymbol.trim() || customer?.variableSymbol || String(Math.floor(1000000000 + Math.random() * 9000000000));

    setIsSubmitting(true);
    try {
      if (isNew) {
        const newCustData: Omit<Customer, 'id' | 'createdAt'> = {
          firstName: trimmedFirstName,
          lastName: trimmedLastName,
          name: fullName,
          status,
          phone: trimmedPhone,
          email: email.trim() || '',
          street: address.trim() || '',
          address: address.trim() || '',
          ico: '',
          dic: '',
          note: note.trim() || '',
          createdDate: relationshipStartDate || now,
          variableSymbol: generatedVs,
          bankAccount: primaryAccountStr || '',
          bankAccounts: bankAccountObjects.length > 0 ? bankAccountObjects : allAccountNumbers,
          documents: [],
          associatedAccounts: associatedAccountsList.length > 0 ? associatedAccountsList : undefined,
        };

        const savedCustomer = await addCustomer(newCustData);
        confirmClose.markClean();
        if (onSuccess) onSuccess(savedCustomer);
        onClose();
      } else {
        const updatedCust: Customer = {
          ...customer,
          firstName: trimmedFirstName,
          lastName: trimmedLastName,
          name: fullName,
          status,
          phone: trimmedPhone,
          email: email.trim() || '',
          street: address.trim() || '',
          address: address.trim() || customer.address || '',
          ico: customer.ico || customer.ic || '',
          dic: customer.dic || '',
          note: note.trim() || '',
          createdDate: relationshipStartDate || customer.createdDate || customer.createdAt || now,
          importedAt: customer.importedAt,
          variableSymbol: generatedVs,
          bankAccount: primaryAccountStr || '',
          bankAccounts: bankAccountObjects.length > 0 ? bankAccountObjects : allAccountNumbers,
          documents: customer.documents || [],
          associatedAccounts: associatedAccountsList,
        };

        await updateCustomer(updatedCust);
        confirmClose.markClean();
        if (onSuccess) onSuccess(updatedCust);
        onClose();
      }
    } catch (error: unknown) {
      setErrorField('');
      setErrorMsg(getErrorMessage(error, 'Nepodařilo se uložit zákazníka.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className="workspace-drawer"
      >
        {/* Header */}
        <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              {isNew ? <UserPlus className="w-4 h-4" aria-hidden="true" /> : <Edit className="w-4 h-4" aria-hidden="true" />}
            </div>
            <div className="min-w-0">
              <h3 id="modal-title" className="text-base font-semibold text-ink tracking-tight">
                {isNew ? 'Přidat nového zákazníka' : 'Úprava údajů zákazníka'}
              </h3>
              {!isNew && customer && (
                <p className="text-xs text-muted mt-0.5 truncate">
                  {customer.name}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <form noValidate onChangeCapture={() => setErrorMsg(null)} onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="dialog-body flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-surface text-xs min-h-0">
          {errorMsg && (
            <div className="p-2.5 bg-danger-soft border border-danger-border rounded-md flex items-center gap-2 text-danger text-xs">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span id="customer-form-error" role="alert">{errorMsg}</span>
            </div>
          )}

          <input type="hidden" name="saved-bank-accounts" value={JSON.stringify(accounts.map(({ accountNumber, payerName }) => ({ accountNumber, payerName })))} />
          {/* 1. ZÁKLADNÍ & KONTAKTNÍ ÚDAJE */}
          <div className="space-y-3.5">
            <div className="flex items-center gap-1.5 text-ink font-semibold text-xs border-b border-rule pb-1.5">
              <User className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Základní a kontaktní údaje</span>
            </div>

            {/* Řádek 1: Jméno * | Příjmení * */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="customerFirstName" className="block text-ink-secondary font-semibold mb-1">
                  Jméno <span className="text-danger font-bold">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="např. Adam"
                  id="customerFirstName"
                  aria-invalid={!!errorMsg && errorField === "customerFirstName"}
                  aria-describedby={errorMsg && errorField === "customerFirstName" ? "customer-form-error" : undefined}
                  value={firstName}
                  onChange={(e) => handleFirstNameChange(e.target.value)}
                  className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden text-ink font-semibold text-xs"
                />
              </div>

              <div>
                <label htmlFor="customerLastName" className="block text-ink-secondary font-semibold mb-1">
                  Příjmení <span className="text-danger font-bold">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="např. Novák"
                  id="customerLastName"
                  aria-invalid={!!errorMsg && errorField === "customerLastName"}
                  aria-describedby={errorMsg && errorField === "customerLastName" ? "customer-form-error" : undefined}
                  value={lastName}
                  onChange={(e) => handleLastNameChange(e.target.value)}
                  className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden text-ink font-semibold text-xs"
                />
              </div>
            </div>

            {/* Řádek 2: Telefon * | E-mail */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="customerPhone" className="block text-ink-secondary font-semibold mb-1">
                  Telefon <span className="text-danger font-bold">*</span>
                </label>
                <input
                  type="tel"
                  required
                  placeholder="např. +420 777 123 456"
                  id="customerPhone"
                  aria-invalid={!!errorMsg && errorField === "customerPhone"}
                  aria-describedby={errorMsg && errorField === "customerPhone" ? "customer-form-error" : undefined}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden text-ink tabular-nums text-xs font-semibold"
                />
              </div>

              <div>
                <label htmlFor="customerEmail" className="block text-ink-secondary font-semibold mb-1">
                  E-mail
                </label>
                <input
                  type="email"
                  placeholder="klient@email.cz"
                  id="customerEmail"
                  aria-invalid={!!errorMsg && errorField === "customerEmail"}
                  aria-describedby={errorMsg && errorField === "customerEmail" ? "customer-form-error" : undefined}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden text-ink tabular-nums text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="customerStatus" className="block text-ink-secondary font-semibold mb-1">
                  Stav klienta
                </label>
                <select
                  id="customerStatus"
                  aria-invalid={!!errorMsg && errorField === "customerStatus"}
                  aria-describedby={errorMsg && errorField === "customerStatus" ? "customer-form-error" : undefined}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as CustomerStatus)}
                  className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden text-ink text-xs font-semibold"
                >
                  <option value="active">Aktivní</option>
                  <option value="paused">Pozastaveno</option>
                  <option value="inactive">Neaktivní</option>
                </select>
              </div>

              <div className="sm:col-span-2 sm:row-start-2">
                <label htmlFor="customerVs" className="block text-ink-secondary font-semibold mb-1">
                  Variabilní symbol zákazníka
                </label>
                <input
                  id="customerVs" disabled={!mayEditMatching}
                  inputMode="numeric"
                  maxLength={10}
                  value={variableSymbol}
                  onChange={event=>setVariableSymbol(event.target.value)}
                  aria-invalid={Boolean(errorMsg && errorField === 'customerVs')}
                  aria-describedby={errorMsg && errorField === 'customerVs' ? 'customerVs-hint customer-form-error' : 'customerVs-hint'}
                  className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden text-ink tabular-nums font-semibold text-xs"
                  placeholder={customer ? 'Zadejte variabilní symbol' : 'Nechte prázdné pro automatické přidělení'}
                />
                <p id="customerVs-hint" className="mt-1 text-xs text-muted">
                  {customer ? 'Změna se projeví v nových předpisech a dokladech.'
                    : 'Společný pro předpisy a doklady zákazníka. Pokud pole necháte prázdné, symbol přidělí systém.'}
                </p>
              </div>

              <div>
                <label htmlFor="customerSince" className="block text-ink-secondary font-semibold mb-1">
                  Zákazníkem od <span className="text-muted font-normal text-xs">(spolupráce)</span>
                </label>
                <CzechDateInput
                  id="customerSince"
                  value={relationshipStartDate}
                  onChange={setRelationshipStartDate}
                  placeholder="DD. MM. YYYY"
                />
              </div>
            </div>

            {/* Řádek 4: Adresa */}
            <div>
              <label htmlFor="customerAddress" className="block text-ink-secondary font-semibold mb-1">
                Adresa (bydliště / instalace)
              </label>
              <input
                type="text"
                placeholder="např. Jankovcova 1522/53, Praha 7, 170 00"
                id="customerAddress"
                aria-invalid={!!errorMsg && errorField === "customerAddress"}
                aria-describedby={errorMsg && errorField === "customerAddress" ? "customer-form-error" : undefined}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden text-ink text-xs"
              />
            </div>
          </div>

          {/* 2. BANKOVNÍ ÚČTY PRO AUTOMATICKÉ PÁROVÁNÍ */}
          <fieldset className="space-y-2.5 min-w-0" disabled={!mayEditMatching}>
            <div className="flex items-center gap-1.5 text-ink font-semibold text-xs border-b border-rule pb-1.5">
              <CreditCard className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Bankovní účty pro automatické párování</span>
            </div>

            {/* Zadávací řádek pro přidání účtu */}
            <div className="w-full p-2.5 bg-surface-subtle border border-rule rounded-lg">
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                {/* 1. Číslo účtu */}
                <div className="flex-[4] min-w-[8.75rem]">
                  <label className="sr-only" htmlFor="customerAccountNumber">Číslo účtu</label>
                  <input
                    type="text"
                    placeholder="Číslo účtu (např. 19-2000145399)"
                    id="customerAccountNumber"
                    aria-invalid={!!errorMsg && errorField === "customerAccountNumber"}
                    aria-describedby={errorMsg && errorField === "customerAccountNumber" ? "customer-form-error" : undefined}
                    value={newAccNumber}
                    onChange={(e) => handleAccNumberChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddAccount();
                      }
                    }}
                    className="w-full px-2.5 py-1.5 bg-surface border border-rule-strong rounded-md tabular-nums text-xs focus:border-primary focus:outline-hidden"
                  />
                </div>

                {/* 2. Oddělovač */}
                <span className="text-muted font-semibold text-sm select-none">/</span>

                {/* 3. Kód banky */}
                <div className="w-16 sm:w-20 shrink-0">
                  <label className="sr-only" htmlFor="customerBankCode">Kód banky</label>
                  <input
                    type="text"
                    maxLength={4}
                    placeholder="0800"
                    id="customerBankCode"
                    aria-invalid={!!errorMsg && errorField === "customerBankCode"}
                    aria-describedby={errorMsg && errorField === "customerBankCode" ? "customer-form-error" : undefined}
                    value={newBankCode}
                    onChange={(e) => setNewBankCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddAccount();
                      }
                    }}
                    className="w-full px-2 py-1.5 bg-surface border border-rule-strong rounded-md tabular-nums text-xs text-center focus:border-primary focus:outline-hidden"
                  />
                </div>

                {/* 4. Majitel účtu */}
                <div className="flex-[5] min-w-[8.75rem]">
                  <label className="sr-only" htmlFor="customerAccountOwner">Majitel účtu</label>
                  <input
                    type="text"
                    placeholder="Majitel účtu / Název plátce"
                    id="customerAccountOwner"
                    aria-invalid={!!errorMsg && errorField === "customerAccountOwner"}
                    aria-describedby={errorMsg && errorField === "customerAccountOwner" ? "customer-form-error" : undefined}
                    value={newPayerName}
                    onChange={(e) => handlePayerNameChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddAccount();
                      }
                    }}
                    className="w-full px-2.5 py-1.5 bg-surface border border-rule-strong rounded-md text-xs focus:border-primary focus:outline-hidden"
                    title="Jméno majitele účtu z bankovního výpisu (automaticky předvyplněno ze jména a příjmení)"
                  />
                </div>

                {/* 5. Tlačítko Přidat účet */}
                <button
                  id="btn-modal-add-account"
                  type="button"
                  onClick={handleAddAccount}
                  className="px-3 py-1.5 bg-surface hover:bg-surface-hover text-ink border border-rule-strong rounded-md font-semibold text-xs transition-colors flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                  title="Přidat účet do seznamu"
                >
                  <Plus className="w-3.5 h-3.5 text-primary-ink" />
                  <span>Přidat účet</span>
                </button>
              </div>
            </div>

            {/* Seznam přidaných účtů */}
            {accounts.length === 0 ? (
              <div className="w-full py-2.5 px-3 bg-surface-subtle/50 border border-dashed border-rule rounded-md text-center text-muted text-xs">
                Zatím nejsou přidány žádné bankovní účty.
              </div>
            ) : (
              <div className="divide-y divide-rule border border-rule rounded-md bg-surface overflow-hidden">
                {accounts.map((acc) => (
                  editingAccountId === acc.id ? (
                    <div key={acc.id} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 px-2.5 py-2">
                      <div className="flex-[4] min-w-[8.75rem]">
                        <label className="sr-only" htmlFor={`edit-account-${acc.id}`}>Číslo účtu</label>
                        <input
                          id={`edit-account-${acc.id}`}
                          type="text"
                          value={editAccNumber}
                          onChange={(event) => {
                            const value = event.target.value;
                            if (!value.includes('/')) { setEditAccNumber(value); return; }
                            const [number, code = ''] = value.split('/');
                            setEditAccNumber(number.trim());
                            if (code.trim()) setEditBankCode(code.replace(/\D/g, '').slice(0, 4));
                          }}
                          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); handleConfirmAccountEdit(); } }}
                          aria-invalid={!!errorMsg && errorField === 'editAccountNumber'}
                          aria-describedby={errorMsg && errorField === 'editAccountNumber' ? 'customer-form-error' : undefined}
                          className="w-full px-2.5 py-1.5 bg-surface border border-rule-strong rounded-md tabular-nums text-xs focus:border-primary focus:outline-hidden"
                        />
                      </div>
                      <span className="text-muted font-semibold text-sm select-none">/</span>
                      <div className="w-16 sm:w-20 shrink-0">
                        <label className="sr-only" htmlFor={`edit-bank-${acc.id}`}>Kód banky</label>
                        <input
                          id={`edit-bank-${acc.id}`}
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={editBankCode}
                          onChange={(event) => setEditBankCode(event.target.value.replace(/\D/g, '').slice(0, 4))}
                          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); handleConfirmAccountEdit(); } }}
                          aria-invalid={!!errorMsg && errorField === 'editBankCode'}
                          aria-describedby={errorMsg && errorField === 'editBankCode' ? 'customer-form-error' : undefined}
                          className="w-full px-2 py-1.5 bg-surface border border-rule-strong rounded-md tabular-nums text-xs text-center focus:border-primary focus:outline-hidden"
                        />
                      </div>
                      <div className="flex-[5] min-w-[8.75rem]">
                        <label className="sr-only" htmlFor={`edit-owner-${acc.id}`}>Majitel účtu</label>
                        <input
                          id={`edit-owner-${acc.id}`}
                          aria-invalid={Boolean(errorMsg && errorField === 'editPayerName')}
                          aria-describedby={errorMsg && errorField === 'editPayerName' ? 'customer-form-error' : undefined}
                          type="text"
                          value={editPayerName}
                          onChange={(event) => setEditPayerName(event.target.value)}
                          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); handleConfirmAccountEdit(); } }}
                          className="w-full px-2.5 py-1.5 bg-surface border border-rule-strong rounded-md text-xs focus:border-primary focus:outline-hidden"
                        />
                      </div>
                      <button type="button" onClick={() => { setEditingAccountId(null); setErrorMsg(null); setErrorField(''); }} className="p-1.5 text-muted hover:text-ink hover:bg-surface-subtle rounded-md shrink-0 cursor-pointer" title="Zrušit úpravu">
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={handleConfirmAccountEdit} className="px-3 py-1.5 bg-surface hover:bg-surface-hover text-ink border border-rule-strong rounded-md font-semibold text-xs shrink-0 cursor-pointer">Potvrdit</button>
                    </div>
                  ) : (
                  <div
                    key={acc.id}
                    className="w-full grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-3 py-2 text-xs hover:bg-surface-subtle transition-colors"
                  >
                    <div className="flex min-w-0 items-center gap-2 tabular-nums font-semibold text-ink">
                      <CreditCard className="w-3.5 h-3.5 text-muted shrink-0" />
                      <span className="break-all">{acc.accountNumber}</span>
                    </div>

                    <div className="col-start-1 row-start-2 min-w-0 break-words text-ink-secondary font-medium text-xs text-left sm:col-start-2 sm:row-start-1">
                      {acc.payerName}
                    </div>

                    <div className="col-start-2 row-start-1 row-span-2 flex items-center justify-self-end sm:col-start-3 sm:row-span-1">
                      <button
                        type="button"
                        onClick={() => startAccountEdit(acc)}
                        className="p-1 text-muted hover:text-ink hover:bg-surface-subtle rounded transition-colors cursor-pointer"
                        title="Upravit účet"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveAccount(acc.id)}
                        className="p-1 text-muted hover:text-danger hover:bg-danger-soft/40 rounded transition-colors cursor-pointer"
                        title="Odebrat účet"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  )
                ))}
              </div>
            )}
          </fieldset>

          {/* Interní poznámka */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-ink font-semibold text-xs border-b border-rule pb-1.5">
              <FileText className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Interní poznámka</span>
            </div>
            <label className="sr-only" htmlFor="customerNote">Interní poznámka</label>
            <textarea
              rows={2}
              placeholder="Volitelná interní poznámka k zákazníkovi nebo zvláštní ujednání..."
              id="customerNote"
              aria-invalid={!!errorMsg && errorField === "customerNote"}
              aria-describedby={errorMsg && errorField === "customerNote" ? "customer-form-error" : undefined}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden text-ink text-xs resize-none"
            />
          </div>

          </div>

          {/* Pinned Footer */}
          <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex items-center justify-between shrink-0">
            <Button size="sm"
              type="button"
              variant="secondary"
              onClick={confirmClose}
              className="text-xs cursor-pointer"
            >
              Zrušit
            </Button>
            <Button size="sm"
              type="submit"
              className="text-xs flex items-center gap-1.5 cursor-pointer"
              isLoading={isSubmitting}
              loadingText="Ukládání..."
            >
              {isNew ? <UserPlus className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              <span>{isNew ? 'Vytvořit zákazníka' : 'Uložit změny'}</span>
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
