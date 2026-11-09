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
  <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
    <div className="flex items-center gap-2">
      <Users className="w-5 h-5 text-primary" />
      <h2 className="text-lg font-bold text-slate-800">Organizace a uživatelé</h2>
    </div>
    <div className="flex items-start gap-2.5 p-3 bg-slate-50 rounded-lg border border-slate-200 text-slate-700 text-sm">
      <Info className="w-5 h-5 shrink-0 text-slate-500 mt-0.5" />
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
    <div className="space-y-4 max-w-5xl mx-auto pb-12">
      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Nastavení systému</h2>
          <div className="flex gap-4 mt-2 border-b border-slate-200">
            <button 
              onClick={() => setActiveTab('general')}
              className={`pb-2 text-sm font-semibold border-b-2 transition-colors ${activeTab === 'general' ? 'border-blue-600 text-primary' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              Obecné nastavení
            </button>
            {currentUser?.role === 'admin' && (
              <button 
                onClick={() => setActiveTab('users')}
                className={`pb-2 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${activeTab === 'users' ? 'border-blue-600 text-primary' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
              >
                <Users className="w-4 h-4" /> Organizace a uživatelé
              </button>
            )}
            <button 
              onClick={() => setActiveTab('security')}
              className={`pb-2 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${activeTab === 'security' ? 'border-blue-600 text-primary' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              <Shield className="w-4 h-4" /> Zabezpečení
            </button>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          {savedSuccess && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md text-sm font-semibold shadow-sm animate-in fade-in slide-in-from-top-2">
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
        {saveError && <p role="alert" className="p-3 rounded border border-rose-200 bg-rose-50 text-sm text-rose-800">{saveError}</p>}
        
        {/* KARTA 1: ÚDAJE SPOLEČNOSTI & DOKLADY O PLATBÁCH */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-3">
            <Building className="w-4 h-4 text-primary" />
            <span>Údaje společnosti & Doklady o platbách</span>
          </h3>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Název společnosti</label>
              <input aria-label="Název společnosti" type="text" value={companyName} onChange={e => setCompanyName(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" placeholder="Např. TECH-RENT Pro s.r.o." />
            </div>
            
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">IČO</label>
              <input aria-label="IČO" type="text" value={ico} onChange={e => setIco(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">DIČ</label>
              <input aria-label="DIČ" type="text" value={dic} onChange={e => setDic(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" />
            </div>
            
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Sídlo / Fakturační adresa</label>
              <input aria-label="Sídlo / Fakturační adresa" type="text" value={address} onChange={e => setAddress(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Kontaktní e-mail</label>
              <input aria-label="Kontaktní e-mail" type="email" value={contactEmail} onChange={e => setContactEmail(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Kontaktní telefon</label>
              <input aria-label="Kontaktní telefon" type="text" value={contactPhone} onChange={e => setContactPhone(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm" />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Číslo účtu</label>
              <input aria-label="Číslo účtu" type="text" value={bankAccount} onChange={e => setBankAccount(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Kód banky</label>
              <input aria-label="Kód banky" type="text" value={bankCode} onChange={e => setBankCode(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-sm font-mono" />
            </div>

            <div className="md:col-span-2 pt-2">
              <div className="flex items-start gap-2 text-sm text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-100">
                <Info className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
                <p>Tyto údaje (včetně telefonu a e-mailu) slouží jako výchozí vzor pro nově vystavené doklady o platbě hotově i převodem.</p>
              </div>
            </div>
          </div>
          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <button type="submit" disabled={isSaving} className="disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 bg-primary hover:bg-primary-hover text-white rounded-lg text-sm font-medium transition-colors shadow-sm shadow-blue-600/20">
              Uložit údaje společnosti
            </button>
          </div>
        </div>

      </form>

      {/* KARTA 3: SPRÁVA DAT & ZÁLOHOVÁNÍ */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
        <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-3">
          <Database className="w-4 h-4 text-primary" />
          <span>Správa dat & Zálohování</span>
        </h3>
        <div className="flex items-start gap-2.5 p-3 bg-amber-50 rounded-lg border border-amber-200 text-amber-900">
          <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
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
