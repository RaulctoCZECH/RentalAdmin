import { SecurityTab } from "./SecurityTab";
import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { 
  Building, 
  Database,
  CheckCircle2,
  AlertTriangle,
  Info
} from 'lucide-react';
import { Shield } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getErrorMessage } from '../../utils/errors';
import { Button } from '../ui/Button';
import { useSettingsDraftGuard } from './useSettingsDraftGuard';

type SettingsTab = 'general' | 'security';

export const SettingsView: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: SettingsTab = searchParams.get('tab') === 'security' ? 'security' : 'general';
  const selectTab = (tab: SettingsTab) => {
    if (tab === activeTab) return;
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      if (tab === 'security') next.set('tab', tab);
      else next.delete('tab');
      return next;
    });
  };
  return (
    <div className="workspace-page">
      {/* Header & Tabs */}
      <div className="page-heading items-start">
        <div>
          <h2 className="page-title">Nastavení systému</h2>
          <p className="page-description">Údaje společnosti, doklady a zabezpečení účtu.</p>
        </div>
      </div>

      <div
        className="settings-tabs"
        role="tablist"
        aria-label="Sekce nastavení"
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const tab = event.key === 'Home' ? 'general' : event.key === 'End' ? 'security' : activeTab === 'general' ? 'security' : 'general';
          event.currentTarget.querySelector<HTMLButtonElement>(`#settings-tab-${tab}`)?.focus();
          selectTab(tab);
        }}
      >
        <button
          type="button"
          id="settings-tab-general"
          role="tab"
          aria-controls="settings-panel-general"
          aria-selected={activeTab === 'general'}
          tabIndex={activeTab === 'general' ? 0 : -1}
          onClick={() => selectTab('general')}
          className={`pb-2.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${activeTab === 'general' ? 'border-primary text-primary-ink' : 'border-transparent text-muted hover:text-ink'}`}
        >
          Obecné nastavení
        </button>
        <button
          type="button"
          id="settings-tab-security"
          role="tab"
          aria-controls="settings-panel-security"
          aria-selected={activeTab === 'security'}
          tabIndex={activeTab === 'security' ? 0 : -1}
          onClick={() => selectTab('security')}
          className={`pb-2.5 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${activeTab === 'security' ? 'border-primary text-primary-ink' : 'border-transparent text-muted hover:text-ink'}`}
        >
          <Shield className="w-4 h-4" aria-hidden="true" /> Zabezpečení
        </button>
      </div>

      <div id="settings-panel-security" role="tabpanel" aria-labelledby="settings-tab-security" hidden={activeTab !== 'security'}>
        {activeTab === 'security' && <SecurityTab />}
      </div>
      <div id="settings-panel-general" role="tabpanel" aria-labelledby="settings-tab-general" hidden={activeTab !== 'general'}>
        {activeTab === 'general' && <GeneralSettings />}
      </div>
    </div>
  );
};

function GeneralSettings() {
  const { settings, updateSettings } = useApp();
  const [companyName, setCompanyName] = useState(settings.companyName || '');
  const [ico, setIco] = useState(settings.ico || '');
  const [dic, setDic] = useState(settings.dic || '');
  const [address, setAddress] = useState(settings.address || '');
  const [contactEmail, setContactEmail] = useState(settings.contactEmail || '');
  const [contactPhone, setContactPhone] = useState(settings.contactPhone || '');
  const [bankAccount, setBankAccount] = useState(settings.bankAccount || '');
  const [bankCode, setBankCode] = useState(settings.bankCode || '');
  
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState(false);
  const emailField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!savedSuccess) return;
    const timeout = window.setTimeout(() => setSavedSuccess(false), 3000);
    return () => window.clearTimeout(timeout);
  }, [savedSuccess]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setSavedSuccess(false);
    setSaveError(null);
    if (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      setEmailError(true);
      emailField.current?.focus();
      return;
    }
    setEmailError(false);
    setIsSaving(true);
    try {
      await updateSettings({
        companyName,
        ico,
        dic,
        address,
        contactEmail,
        contactPhone,
        bankAccount,
        bankCode,
      });
      setSavedSuccess(true);
    } catch (error) {
      setSaveError(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  useSettingsDraftGuard(
    companyName !== (settings.companyName || '') ||
    ico !== (settings.ico || '') ||
    dic !== (settings.dic || '') ||
    address !== (settings.address || '') ||
    contactEmail !== (settings.contactEmail || '') ||
    contactPhone !== (settings.contactPhone || '') ||
    bankAccount !== (settings.bankAccount || '') ||
    bankCode !== (settings.bankCode || ''),
  );

  return (
    <div className="space-y-4">
      <form noValidate onSubmit={handleSave} className="space-y-4">
        
        {/* KARTA 1: ÚDAJE SPOLEČNOSTI & DOKLADY O PLATBÁCH */}
        <div className="panel form-panel space-y-4">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2 border-b border-rule pb-3">
            <Building className="w-4 h-4 text-primary-ink" />
            <span>Údaje společnosti a doklady o platbách</span>
          </h3>
          
          <div className="form-grid">
            <div className="md:col-span-2">
              <label htmlFor="settings-company-name" className="block text-sm font-medium text-ink-secondary mb-1.5">Název společnosti</label>
              <input id="settings-company-name" aria-label="Název společnosti" type="text" value={companyName} onChange={e => setCompanyName(e.target.value)} className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm" placeholder="Např. TECH-RENT Pro s.r.o." />
            </div>
            
            <div>
              <label htmlFor="settings-company-ico" className="block text-sm font-medium text-ink-secondary mb-1.5">IČO</label>
              <input id="settings-company-ico" aria-label="IČO" type="text" value={ico} onChange={e => setIco(e.target.value)} className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm tabular-nums" />
            </div>
            <div>
              <label htmlFor="settings-company-dic" className="block text-sm font-medium text-ink-secondary mb-1.5">DIČ</label>
              <input id="settings-company-dic" aria-label="DIČ" type="text" value={dic} onChange={e => setDic(e.target.value)} className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm tabular-nums" />
            </div>
            
            <div className="md:col-span-2">
              <label htmlFor="settings-company-address" className="block text-sm font-medium text-ink-secondary mb-1.5">Sídlo / fakturační adresa</label>
              <input id="settings-company-address" type="text" value={address} onChange={e => setAddress(e.target.value)} className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm" />
            </div>

            <div>
              <label htmlFor="settings-company-email" className="block text-sm font-medium text-ink-secondary mb-1.5">Kontaktní e-mail</label>
              <input
                ref={emailField}
                id="settings-company-email"
                type="email"
                value={contactEmail}
                aria-invalid={emailError || undefined}
                aria-describedby={emailError ? 'settings-company-email-error' : undefined}
                onChange={e => { setContactEmail(e.target.value); setEmailError(false); }}
                className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm"
              />
              {emailError && <p id="settings-company-email-error" role="alert" className="mt-1 text-sm text-danger">Zadejte platnou e-mailovou adresu.</p>}
            </div>
            <div>
              <label htmlFor="settings-company-phone" className="block text-sm font-medium text-ink-secondary mb-1.5">Kontaktní telefon</label>
              <input id="settings-company-phone" aria-label="Kontaktní telefon" type="tel" value={contactPhone} onChange={e => setContactPhone(e.target.value)} className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm tabular-nums" />
            </div>

            <div>
              <label htmlFor="settings-company-bank-account" className="block text-sm font-medium text-ink-secondary mb-1.5">Číslo účtu</label>
              <input id="settings-company-bank-account" aria-label="Číslo účtu" type="text" value={bankAccount} onChange={e => setBankAccount(e.target.value)} className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm tabular-nums" />
            </div>
            <div>
              <label htmlFor="settings-company-bank-code" className="block text-sm font-medium text-ink-secondary mb-1.5">Kód banky</label>
              <input id="settings-company-bank-code" aria-label="Kód banky" type="text" value={bankCode} onChange={e => setBankCode(e.target.value)} className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm tabular-nums" />
            </div>

            <div className="md:col-span-2 pt-2">
              <div className="flex items-start gap-2 text-sm text-muted bg-surface-subtle p-3 rounded-lg border border-rule">
                <Info className="w-5 h-5 text-primary-ink shrink-0 mt-0.5" />
                <p>Tyto údaje (včetně telefonu a e-mailu) slouží jako výchozí vzor pro nově vystavené doklady o platbě hotově i převodem.</p>
              </div>
            </div>
          </div>
          {saveError && <p role="alert" className="p-3 rounded border border-danger-border bg-danger-soft text-sm text-danger">{saveError}</p>}
          <div className="pt-4 border-t border-rule flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            <div role="status">
              {savedSuccess && (
                <p className="flex items-center gap-1.5 text-sm font-medium text-success">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  Nastavení uloženo
                </p>
              )}
            </div>
            <Button type="submit" isLoading={isSaving}>
              Uložit údaje společnosti
            </Button>
          </div>
        </div>

      </form>

      {/* KARTA 3: SPRÁVA DAT & ZÁLOHOVÁNÍ */}
      <div className="panel form-panel space-y-3">
        <h3 className="text-sm font-bold text-ink flex items-center gap-2 border-b border-rule pb-3">
          <Database className="w-4 h-4 text-primary-ink" />
          <span>Správa dat a zálohování</span>
        </h3>
        <div className="flex items-start gap-2.5 p-3 bg-warning-soft rounded-lg border border-warning-border text-warning">
          <AlertTriangle className="w-5 h-5 shrink-0 text-warning mt-0.5" />
          <p className="text-sm leading-relaxed">
            Další uživatelské účty, export a obnova dat se spravují mimo aplikaci.
            Zálohování a ověřenou obnovu databáze je potřeba zajistit se správcem serveru.
          </p>
        </div>
      </div>
    </div>
  );
}
