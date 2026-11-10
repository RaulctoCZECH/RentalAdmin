import { ThemeSwitcher } from '../ui/ThemeSwitcher';
import { SecurityTab } from "./SecurityTab";
import React, { useState } from 'react';
import { 
  Building, 
  Database,
  CheckCircle2,
  AlertTriangle,
  Info
} from 'lucide-react';
import { Users, Shield } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getErrorMessage } from '../../utils/errors';


const UserManagementTab: React.FC = () => (
  <div className="panel form-panel space-y-3">
    <div className="flex items-center gap-2">
      <Users className="w-5 h-5 text-primary-ink" />
      <h2 className="text-lg font-bold text-ink">Organizace a uživatelé</h2>
    </div>
    <div className="flex items-start gap-2.5 p-3 bg-surface-subtle rounded-lg border border-rule text-ink-secondary text-sm">
      <Info className="w-5 h-5 shrink-0 text-muted mt-0.5" />
      <p>
        Správa dalších uživatelů a rolí zatím není k dispozici. Tato verze podporuje účty správce;
        přístup k systému se spravuje mimo aplikaci.
      </p>
    </div>
  </div>
);

export const SettingsView: React.FC = () => {
  const { settings, updateSettings, currentUser } = useApp();

  // Form states
  const [activeTab, setActiveTab] = useState<'general' | 'users' | 'security'>('general');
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setSavedSuccess(false);
    setSaveError(null);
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
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (error) {
      setSaveError(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="workspace-page">
      {/* Header & Tabs */}
      <div className="page-heading items-start">
        <div>
          <h2 className="page-title">Nastavení systému</h2>
          <p className="page-description">Údaje společnosti, doklady a zabezpečení účtu.</p>
          <div className="settings-tabs mt-3">
            <button 
              onClick={() => setActiveTab('general')}
              className={`pb-2 text-sm font-semibold border-b-2 transition-colors ${activeTab === 'general' ? 'border-primary text-primary-ink' : 'border-transparent text-muted hover:text-ink'}`}
            >
              Obecné nastavení
            </button>
            {currentUser?.role === 'admin' && (
              <button 
                onClick={() => setActiveTab('users')}
                className={`pb-2 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${activeTab === 'users' ? 'border-primary text-primary-ink' : 'border-transparent text-muted hover:text-ink'}`}
              >
                <Users className="w-4 h-4" /> Organizace a uživatelé
              </button>
            )}
            <button 
              onClick={() => setActiveTab('security')}
              className={`pb-2 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${activeTab === 'security' ? 'border-primary text-primary-ink' : 'border-transparent text-muted hover:text-ink'}`}
            >
              <Shield className="w-4 h-4" /> Zabezpečení
            </button>
          </div>
        </div>
        
        <div className="flex items-center gap-3 flex-wrap">
          <ThemeSwitcher />
          {savedSuccess && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-success-soft text-success border border-success-border rounded-md text-sm font-semibold shadow-sm animate-in fade-in slide-in-from-top-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>Nastavení uloženo</span>
            </div>
          )}
        </div>
      </div>

      {activeTab === 'users' ? (
        <UserManagementTab />
      ) : activeTab === 'security' ? (
        <SecurityTab />
      ) : (
      <div className="space-y-4">
      <form onSubmit={handleSave} className="space-y-4">
        {saveError && <p role="alert" className="p-3 rounded border border-danger-border bg-danger-soft text-sm text-danger">{saveError}</p>}
        
        {/* KARTA 1: ÚDAJE SPOLEČNOSTI & DOKLADY O PLATBÁCH */}
        <div className="panel form-panel space-y-4">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2 border-b border-rule pb-3">
            <Building className="w-4 h-4 text-primary-ink" />
            <span>Údaje společnosti & Doklady o platbách</span>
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
              <label htmlFor="settings-company-address" className="block text-sm font-medium text-ink-secondary mb-1.5">Sídlo / Fakturační adresa</label>
              <input id="settings-company-address" aria-label="Sídlo / Fakturační adresa" type="text" value={address} onChange={e => setAddress(e.target.value)} className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm" />
            </div>

            <div>
              <label htmlFor="settings-company-email" className="block text-sm font-medium text-ink-secondary mb-1.5">Kontaktní e-mail</label>
              <input id="settings-company-email" aria-label="Kontaktní e-mail" type="email" value={contactEmail} onChange={e => setContactEmail(e.target.value)} className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm" />
            </div>
            <div>
              <label htmlFor="settings-company-phone" className="block text-sm font-medium text-ink-secondary mb-1.5">Kontaktní telefon</label>
              <input id="settings-company-phone" aria-label="Kontaktní telefon" type="text" value={contactPhone} onChange={e => setContactPhone(e.target.value)} className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm tabular-nums" />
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
          <div className="pt-4 border-t border-rule flex justify-end">
            <button type="submit" disabled={isSaving} className="disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 bg-primary hover:bg-primary-hover text-on-solid rounded-lg text-sm font-medium transition-colors shadow-card">
              Uložit údaje společnosti
            </button>
          </div>
        </div>

      </form>

      {/* KARTA 3: SPRÁVA DAT & ZÁLOHOVÁNÍ */}
      <div className="panel form-panel space-y-3">
        <h3 className="text-sm font-bold text-ink flex items-center gap-2 border-b border-rule pb-3">
          <Database className="w-4 h-4 text-primary-ink" />
          <span>Správa dat & Zálohování</span>
        </h3>
        <div className="flex items-start gap-2.5 p-3 bg-warning-soft rounded-lg border border-warning-border text-warning">
          <AlertTriangle className="w-5 h-5 shrink-0 text-warning mt-0.5" />
          <p className="text-sm leading-relaxed">
            Export a obnova dat přímo z aplikace zatím nejsou k dispozici.
            Zálohování a ověřenou obnovu databáze je potřeba zajistit se správcem serveru.
          </p>
        </div>
      </div>
      </div>
      )}
    </div>
  );
};
