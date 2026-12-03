import './device-workspace.css';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { normalizeSearch } from '../../utils/search';
import { wholeCrownsError } from '../../utils/formatters';
import { todayInPrague } from '../../../server/src/shared/dates';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, ShoppingBag, CheckCircle2, Search, User, MapPin, Phone, Mail } from 'lucide-react';
import { Device, Customer, DocumentType } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';
import { FileDropzone, AttachedDocument } from '../common/FileDropzone';
import { useOnClickOutside, useOnEscape, useFocusTrap } from '../../hooks/useDismiss';
import { apiClient } from '../../api/client';

interface PurchaseDeviceModalProps {
  device: Device;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const PurchaseDeviceModal: React.FC<PurchaseDeviceModalProps> = ({
  device,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { customers, sellDevice, addCustomer, addToast, refreshFinanceData, refreshDevices } = useApp();

  const modalRef = useRef<HTMLDivElement>(null);
  const submitLock = useRef(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const customerMenuRef = useRef<HTMLDivElement>(null);

  const [customerId, setCustomerId] = useState('');
  const [customerSearchInput, setCustomerSearchInput] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);

  // New Customer State
  const [isCreatingNewCustomer, setIsCreatingNewCustomer] = useState(false);
  const [newCustomer, setNewCustomer] = useState({
    name: '',
    email: '',
    phone: '',
    ic: '',
    dic: '',
    address: ''
  });

  const [buyoutPrice, setBuyoutPrice] = useState<string>('');
  const [buyoutPaymentMethod, setBuyoutPaymentMethod] = useState<'cash' | 'bank'>('cash');
  const [soldAt, setSoldAt] = useState(todayInPrague);

  // Attached documents state (multi-upload)
  const [docCategory, setDocCategory] = useState<DocumentType>('purchase_agreement');
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState('');
  const alertFor = (field: string) => Boolean(submitError && errorField === field);
  const initialSaleDate = useRef(soldAt);
  const confirmClose = useDirtyForm(modalRef, () => { if (!submitLock.current) onClose(); }, isOpen, () =>
    Boolean(customerId || buyoutPrice || attachedDocs.length || isCreatingNewCustomer
      || Object.values(newCustomer).some(value => value.trim())
      || buyoutPaymentMethod !== 'cash' || soldAt !== initialSaleDate.current));

  useOnClickOutside(customerDropdownRef, () => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen, [customerMenuRef]);
  useOnClickOutside(modalRef, () => { if (!submitLock.current) void confirmClose(); }, isOpen, [customerMenuRef]);
  useOnEscape(() => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen);
  useOnEscape(() => { if (!submitLock.current) void confirmClose(); }, isOpen && !isCustomerDropdownOpen);
  useFocusTrap(modalRef, isOpen);

  // Filtered customers based on search input
  const filteredCustomers = useMemo(() => {
    const eligible = customers.filter(customer => !customer.isArchived);
    if (!customerSearchInput.trim()) return eligible;
    const q = normalizeSearch(customerSearchInput);
    const cleanQ = q.replace(/\s+/g, '');

    const currentCust = customers.find((c) => c.id === customerId);
    if (currentCust && normalizeSearch(currentCust.name) === q) {
      return eligible;
    }

    return eligible.filter((c) => {
      const matchName = normalizeSearch(c.name || '').includes(q);
      const phone = c.phone || '';
      const matchPhone = phone.toLowerCase().includes(q) || phone.replace(/\s+/g, '').includes(cleanQ);
      return matchName || matchPhone;
    });
  }, [customers, customerSearchInput, customerId]);

  const handleSelectCustomer = (cust: Customer) => {
    confirmClose.markDirty();
    setCustomerId(cust.id);
    setCustomerSearchInput(cust.name);
    setIsCustomerDropdownOpen(false);
  };

  const handleClearCustomer = () => {
    confirmClose.markDirty();
    setCustomerId('');
    setCustomerSearchInput('');
    setIsCustomerDropdownOpen(false);
  };

  const handleCustomerInputChange = (val: string) => {
    setCustomerSearchInput(val);
    setIsCustomerDropdownOpen(true);
    if (!val.trim() || normalizeSearch(val) !== normalizeSearch(customers.find(customer => customer.id === customerId)?.name || '')) {
      setCustomerId('');
    }
  };

  const handleCustomerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setIsCustomerDropdownOpen(true);
      requestAnimationFrame(() => {
        const options = customerMenuRef.current?.querySelectorAll<HTMLButtonElement>('button');
        (e.key === 'ArrowUp' ? options?.[options.length - 1] : options?.[0])?.focus();
      });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isCustomerDropdownOpen && filteredCustomers.length > 0) {
        handleSelectCustomer(filteredCustomers[0]);
      }
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      setIsCustomerDropdownOpen(false);
    }
  };

  const handleAddFile = async (file: File, category: DocumentType) => {
    // If creating a new customer, we don't have their ID yet. 
    // We'll upload it as part of the transaction later or attach it to the device if possible.
    // For now, just keep it in state.
    const reader = new FileReader();
    reader.onload = async (e) => {
      const base64 = e.target?.result as string;
      setAttachedDocs((prev) => [
        ...prev,
        {
          id: `DOC-TEMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          size: `${(file.size / 1024).toFixed(1)} kB`,
          category,
          file,
          fileDataUrl: base64,
        },
      ]);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveDoc = (index: number) => {
    setAttachedDocs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateDocCategory = (index: number, category: DocumentType) => {
    setAttachedDocs((prev) =>
      prev.map((doc, idx) => (idx === index ? { ...doc, category } : doc))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLock.current) return;
    setSubmitError(null);
    setErrorField('');

    if (!isCreatingNewCustomer && !customerId) {
      setErrorField('customer');
      setSubmitError('Vyberte zákazníka nebo vytvořte nového.');
      return;
    }

    const priceError = wholeCrownsError(buyoutPrice);
    if (priceError || Number(buyoutPrice) <= 0) {
      setErrorField('price');
      setSubmitError(priceError || 'Kupní cena musí být větší než nula.');
      return;
    }
    if (!soldAt) { setErrorField('date'); setSubmitError('Vyplňte datum prodeje.'); return; }
    if (isCreatingNewCustomer && !newCustomer.name.trim()) { setErrorField('name'); setSubmitError('Vyplňte jméno kupujícího.'); return; }

    if (isCreatingNewCustomer && newCustomer.email.trim() && !/^[^\s@]+@[^\s@]+$/.test(newCustomer.email.trim())) {
      setErrorField('email');
      setSubmitError('Zadejte platnou e-mailovou adresu kupujícího.');
      return;
    }

    submitLock.current = true;
    setIsSubmitting(true);
    try {
      let finalCustomerId = customerId;

      if (isCreatingNewCustomer) {
        if (!newCustomer.name.trim()) throw new Error('Zadejte jméno zákazníka.');
        const createdCust = await addCustomer({
          name: newCustomer.name.trim(),
          email: newCustomer.email,
          phone: newCustomer.phone,
          ic: newCustomer.ic,
          ico: newCustomer.ic,
          dic: newCustomer.dic,
          address: newCustomer.address,
          status: 'active',
          createdDate: new Date().toISOString().slice(0, 10),
          note: '',
          variableSymbol: '',
          bankAccounts: [],
          documents: [],
        });
        finalCustomerId = createdCust.id;
        // Keep the created customer on a failed sale so retry cannot create a duplicate.
        setCustomerId(createdCust.id);
        setCustomerSearchInput(createdCust.name);
        setIsCreatingNewCustomer(false);
      }

      // Prodej
      await sellDevice(device.id, {
        salePrice: Number(buyoutPrice),
        soldToCustomerId: finalCustomerId,
        soldAt,
        paymentMethod: buyoutPaymentMethod,
      });

      // Upload documents to the customer
      let failedUploads = 0;
      for (const doc of attachedDocs) {
        try {
          await apiClient.documents.create({
            customerId: finalCustomerId,
            fileName: doc.name,
            mimeType: doc.file?.type || 'application/pdf',
            fileSizeBytes: doc.file?.size || 0,
            fileUrl: doc.fileDataUrl || '',
            documentType: doc.category,
          });
        } catch {
          failedUploads += 1;
        }
      }

      await Promise.allSettled([refreshDevices(), refreshFinanceData()]);
      if (failedUploads) addToast(`Prodej je uložený, ale ${failedUploads} dokumentů se nepodařilo přiložit. Nahrajte je ve správě dokumentů zákazníka.`, 'info');
      if (onSuccess) onSuccess();
      confirmClose.markClean();
      onClose();
    } catch (error: unknown) {
      setSubmitError(error instanceof Error ? error.message : 'Prodej se nepodařilo uložit. Zkontrolujte údaje a zkuste to znovu.');
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div ref={modalRef} role="dialog" aria-label="Prodej a odkup zařízení" aria-modal="true" className="workspace-drawer device-workspace">
        {/* Header */}
        <div className="dialog-heading   border-b border-rule flex items-center justify-between shrink-0 bg-surface">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-md bg-primary-soft text-primary-ink border border-primary/20">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-ink tracking-tight">
                Přímý prodej / Odkup zařízení
              </h3>
              <p className="text-xs text-muted tabular-nums">
                {device.name} · {device.type}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer min-w-[2rem] min-h-[2rem] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form body */}
        <form noValidate onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="dialog-body flex-1 overflow-y-auto  space-y-5 text-xs min-h-0">
            {submitError && <p id="purchase-error" role="alert" className="device-feedback">{submitError}</p>}

            {/* Zákazník Toggle */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
                <h4 className="font-semibold text-xs text-ink">Údaje kupujícího</h4>
                <div className="flex items-center bg-surface-subtle border border-rule p-0.5 rounded-md">
                  <button
                    type="button"
                    aria-pressed={!isCreatingNewCustomer}
                    onClick={() => setIsCreatingNewCustomer(false)}
                    className={`px-3 py-1 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${!isCreatingNewCustomer ? 'bg-surface shadow-2xs text-ink' : 'text-muted hover:text-ink-secondary'}`}
                  >
                    Existující zákazník
                  </button>
                  <button
                    type="button"
                    aria-pressed={isCreatingNewCustomer}
                    onClick={() => setIsCreatingNewCustomer(true)}
                    className={`px-3 py-1 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${isCreatingNewCustomer ? 'bg-surface shadow-2xs text-ink' : 'text-muted hover:text-ink-secondary'}`}
                  >
                    + Vytvořit nového
                  </button>
                </div>
              </div>

              {!isCreatingNewCustomer ? (
                <div>
                  <label htmlFor="purchase-device-customer" className="block font-semibold text-ink-secondary mb-1">
                    Vyhledat zákazníka <span className="text-danger">*</span>
                  </label>
                  <div className="relative" ref={customerDropdownRef} data-no-dirty>
                    <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="purchase-device-customer"
                    aria-invalid={alertFor('customer')} aria-describedby={alertFor('customer') ? 'purchase-error' : undefined}
                      data-initial-focus
                      type="text"
                      value={customerSearchInput ?? ''}
                      onChange={(e) => handleCustomerInputChange(e.target.value)}
                      onClick={() => setIsCustomerDropdownOpen(true)}
                      role="combobox"
                      aria-expanded={isCustomerDropdownOpen}
                      aria-controls="purchase-customer-options"
                      aria-autocomplete="list"
                      onKeyDown={handleCustomerKeyDown}
                      placeholder="Začněte psát jméno nebo telefon zákazníka..."
                      className={`w-full py-2 pl-9 pr-9 bg-surface border rounded-md focus:ring-1 focus:ring-primary font-medium text-xs transition-colors ${
                        customerId
                          ? 'border-primary bg-primary-soft/20 text-ink font-semibold'
                          : 'border-rule-strong text-ink'
                      }`}
                    />
                    {(customerSearchInput || customerId) && (
                      <button
                        type="button"
                        onClick={handleClearCustomer}
                        title="Vymazat výběr"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-ink hover:bg-surface-raised rounded-full transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* Našeptávač */}
                    {isCustomerDropdownOpen && (
                      <FloatingDropdown anchorRef={customerDropdownRef} menuRef={customerMenuRef} className="bg-surface border border-rule rounded-control shadow-popover">
                        {filteredCustomers.length === 0 ? (
                          <div className="p-3 text-xs text-muted text-center">
                            Žádný zákazník nebyl nalezen.
                          </div>
                        ) : (
                          <ul id="purchase-customer-options" role="listbox" aria-label="Zákazníci pro odkup" className="py-1 divide-y divide-rule">
                            {filteredCustomers.map((cust) => (
                              <li key={cust.id}>
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={customerId === cust.id}
                                  className="w-full text-left px-3.5 py-2 hover:bg-surface-subtle flex flex-col transition-colors"
                                  onClick={() => handleSelectCustomer(cust)}
                                >
                                  <div className="font-semibold text-ink flex items-center justify-between">
                                    <span>{cust.name}</span>
                                    {customerId === cust.id && <CheckCircle2 className="w-4 h-4 text-primary-ink" />}
                                  </div>
                                  <div className="text-xs text-muted mt-0.5 space-x-2 tabular-nums">
                                    {cust.phone && <span>Tel: {cust.phone}</span>}
                                  </div>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </FloatingDropdown>
                    )}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 animate-in fade-in zoom-in-95 duration-200">
                  <div>
                    <label htmlFor="purchase-new-name" className="block text-ink-secondary font-semibold mb-1">
                      Název / Jméno <span className="text-danger">*</span>
                    </label>
                    <div className="relative">
                      <User className="absolute left-3 top-2.5 h-4 w-4 text-muted" />
                      <input
                        required={isCreatingNewCustomer}
                        id="purchase-new-name"
                    aria-invalid={alertFor('name')} aria-describedby={alertFor('name') ? 'purchase-error' : undefined}
                        name="buyerName"
                        value={newCustomer.name}
                        onChange={e => setNewCustomer({...newCustomer, name: e.target.value})}
                        className="w-full pl-9 pr-3 py-2 border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary bg-surface text-ink"
                        placeholder="Jan Novák"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="purchase-new-email" className="block text-ink-secondary font-semibold mb-1">E-mail</label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted" />
                      <input
                        type="email"
                        id="purchase-new-email"
                    aria-invalid={alertFor('email')} aria-describedby={alertFor('email') ? 'purchase-error' : undefined}
                        name="buyerEmail"
                        value={newCustomer.email}
                        onChange={e => setNewCustomer({...newCustomer, email: e.target.value})}
                        className="w-full pl-9 pr-3 py-2 border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary bg-surface text-ink"
                        placeholder="email@domena.cz"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="purchase-new-phone" className="block text-ink-secondary font-semibold mb-1">Telefon</label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-2.5 h-4 w-4 text-muted" />
                      <input
                        id="purchase-new-phone"
                        name="buyerPhone"
                        value={newCustomer.phone}
                        onChange={e => setNewCustomer({...newCustomer, phone: e.target.value})}
                        className="w-full pl-9 pr-3 py-2 border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary bg-surface text-ink tabular-nums"
                        placeholder="+420 123 456 789"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="purchase-new-address" className="block text-ink-secondary font-semibold mb-1">Adresa</label>
                    <div className="relative">
                      <MapPin className="absolute left-3 top-2.5 h-4 w-4 text-muted" />
                      <input
                        id="purchase-new-address"
                        name="buyerAddress"
                        value={newCustomer.address}
                        onChange={e => setNewCustomer({...newCustomer, address: e.target.value})}
                        className="w-full pl-9 pr-3 py-2 border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary bg-surface text-ink"
                        placeholder="Ulice, Město, PSČ"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Sale details */}
            <div className="space-y-3.5">
              <div className="flex items-center justify-between border-b border-rule pb-2">
                <h4 className="font-semibold text-xs text-ink">Parametry prodeje</h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                    <label htmlFor="purchase-price" className="block text-ink-secondary font-semibold mb-1">Kupní cena (Kč) <span className="text-danger">*</span></label>
                  <input
                    id="purchase-price"
                    aria-invalid={alertFor('price')} aria-describedby={alertFor('price') ? 'purchase-error' : undefined}
                    name="salePrice"
                    type="number"
                    required
                    min="1"
                    step="1"
                    value={buyoutPrice}
                    onChange={(e) => setBuyoutPrice(e.target.value)}
                    placeholder="např. 15000"
                    className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden tabular-nums font-semibold text-ink text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="purchase-sale-date" className="block text-ink-secondary font-semibold mb-1">
                    Datum prodeje <span className="text-danger">*</span>
                  </label>
                  <CzechDateInput
                    id="purchase-sale-date"
                    aria-invalid={alertFor('date')} aria-describedby={alertFor('date') ? 'purchase-error' : undefined}
                    required
                    value={soldAt}
                    onChange={setSoldAt}
                  />
                </div>
              </div>

              <div>
                <label className="block text-ink-secondary font-semibold mb-1.5">Způsob úhrady</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className={`device-choice p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between ${
                    buyoutPaymentMethod === 'cash'
                      ? 'border-primary bg-primary-soft/50 shadow-2xs'
                      : 'border-rule bg-surface hover:border-rule-strong'
                  }`}>
                    <div>
                      <input
                        type="radio"
                        name="buyoutPaymentMethod"
                        className="sr-only"
                        checked={buyoutPaymentMethod === 'cash'}
                        onChange={() => setBuyoutPaymentMethod('cash')}
                      />
                      <span className="block font-semibold text-ink leading-tight text-xs">Hotovost (PPD)</span>
                      <span className="block text-xs text-ink-secondary mt-1">Vystavit příjmový pokladní doklad</span>
                    </div>
                  </label>
                  <label className={`device-choice p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between ${
                    buyoutPaymentMethod === 'bank'
                      ? 'border-primary bg-primary-soft/50 shadow-2xs'
                      : 'border-rule bg-surface hover:border-rule-strong'
                  }`}>
                    <div>
                      <input
                        type="radio"
                        name="buyoutPaymentMethod"
                        className="sr-only"
                        checked={buyoutPaymentMethod === 'bank'}
                        onChange={() => setBuyoutPaymentMethod('bank')}
                      />
                      <span className="block font-semibold text-ink leading-tight text-xs">Bankovní převod</span>
                      <span className="block text-xs text-ink-secondary mt-1">Vystavit předpis a spárovat z banky</span>
                    </div>
                  </label>
                </div>
              </div>
            </div>

            {/* Připojení dokladu / protokolu k ukončení */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-ink-secondary">
                Připojit doklady
              </span>

              <FileDropzone
                variant="compact"
                files={attachedDocs}
                onAddFile={handleAddFile}
                onRemoveFile={handleRemoveDoc}
                onUpdateCategory={handleUpdateDocCategory}
                category={docCategory}
                onCategoryChange={setDocCategory}
                label="Nahrát dokument (PDF, obrázky)"
                formatHint="PDF, obrázky (max. 10 MB)"
              />
            </div>
          </div>

          {/* Footer */}
          <div className="dialog-actions   border-t border-rule bg-surface flex items-center justify-between shrink-0">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={confirmClose}
              className="px-3.5 py-2 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-hover transition-colors cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              aria-busy={isSubmitting}
              disabled={isSubmitting || (!buyoutPrice || !Number.isFinite(Number(buyoutPrice)) || Number(buyoutPrice) <= 0)}
              className="px-4 py-2 text-xs font-semibold text-on-solid rounded-md transition-colors shadow-xs flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer bg-primary hover:bg-primary-hover"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>
                {isSubmitting ? 'Zpracovávám...' : 'Potvrdit prodej'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
