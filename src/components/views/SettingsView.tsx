import { BackupSettings } from './BackupSettings';
import { SecurityTab } from "./SecurityTab";
import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { 
  Building, 
  CheckCircle2,
  Landmark,
} from 'lucide-react';
import { useAuth, useCan } from '../../context/AuthContext';
import { AccessSettings, AccessAudit } from './AccessSettings';
import { useApp } from '../../context/AppContext';
import { getErrorMessage } from '../../utils/errors';
import { Button } from '../ui/Button';
import { useSettingsDraftGuard } from './useSettingsDraftGuard';

const settingsSections = [
  {id:'security', label:'Můj účet', View:SecurityTab},
  {id:'general', label:'Organizace a doklady', View:GeneralSettings, permission:'organization.manage'},
  {id:'access', label:'Účty a role', View:AccessSettings, permission:'accounts.manage'},
  {id:'audit', label:'Důležité změny', View:AccessAudit, permission:'audit.read'},
  {id:'backup', label:'Zálohy', View:BackupSettings, permission:'backup.read'},
] as const;

export const SettingsView: React.FC = () => {
  const can = useCan();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const sections = settingsSections.filter(section => !('permission' in section) || can(section.permission));
  const selected = params.get('tab') ?? 'security';
  const active = sections.find(section => section.id === selected);
  return <div className="workspace-page">
    <div className="page-heading"><h2 className="page-title">Nastavení systému</h2></div>
    <div className="settings-tabs flex-wrap" role="tablist" aria-label="Sekce nastavení" onKeyDown={event => {
      const key = event.key;
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(key)) return;
      event.preventDefault();
      const index = Math.max(0, sections.findIndex(section => section.id === selected));
      const next = key === 'Home' ? 0 : key === 'End' ? sections.length-1 : (index + (key === 'ArrowRight' ? 1 : sections.length-1)) % sections.length;
      const id = sections[next].id;
      setParams({tab:id});
      event.currentTarget.querySelector<HTMLElement>('#settings-tab-'+id)?.focus();
    }}>
      {sections.map(section => <button key={section.id} type="button" role="tab" id={'settings-tab-'+section.id}
        aria-controls={'settings-panel-'+section.id} aria-selected={section.id===selected}
        tabIndex={section.id===(active?.id ?? sections[0].id) ? 0 : -1} onClick={() => setParams({tab:section.id})}
        className={'pb-2.5 text-sm font-semibold border-b-2 '+(section.id===selected?'border-primary text-primary-ink':'border-transparent text-muted')}>
        {section.label}
      </button>)}
    </div>
    {active ? <div role="tabpanel" id={'settings-panel-'+active.id} aria-labelledby={'settings-tab-'+active.id}>
      {active.id==='security' && <p className="text-sm text-muted mb-3">{user?.email} · {user?.roleName || (user?.role==='admin' ? 'Správce' : 'Uživatel')}</p>}
      <active.View/>
    </div> : <div className="panel p-4" role="alert">K této části nemáte oprávnění. <button className="record-action" onClick={() => setParams({tab:'security'})}>Přejít do Mého účtu</button></div>}
  </div>;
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

  const inputClass =
    'w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm';

  return (
    <div>
      <p className="text-sm text-muted mb-3">Výchozí údaje pro nově vystavené doklady.</p>
      <form noValidate onSubmit={handleSave} className="panel overflow-hidden">
        <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-rule">
          {/* SEKCE 1: ÚDAJE SPOLEČNOSTI */}
          <section className="p-4 space-y-4 min-w-0" aria-labelledby="org-company-heading">
            <h3 id="org-company-heading" className="text-sm font-bold text-ink flex items-center gap-2 border-b border-rule pb-3">
              <Building className="w-4 h-4 text-primary-ink" aria-hidden="true" />
              <span>Údaje společnosti</span>
            </h3>

            <div className="space-y-3">
              <div>
                <label htmlFor="settings-company-name" className="block text-sm font-medium text-ink-secondary mb-1.5">Název společnosti</label>
                <input id="settings-company-name" aria-label="Název společnosti" type="text" value={companyName} onChange={e => setCompanyName(e.target.value)} className={inputClass} placeholder="Např. TECH-RENT Pro s.r.o." />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="settings-company-ico" className="block text-sm font-medium text-ink-secondary mb-1.5">IČO</label>
                  <input id="settings-company-ico" aria-label="IČO" type="text" value={ico} onChange={e => setIco(e.target.value)} className={`${inputClass} tabular-nums`} />
                </div>
                <div>
                  <label htmlFor="settings-company-dic" className="block text-sm font-medium text-ink-secondary mb-1.5">DIČ</label>
                  <input id="settings-company-dic" aria-label="DIČ" type="text" value={dic} onChange={e => setDic(e.target.value)} className={`${inputClass} tabular-nums`} />
                </div>
              </div>

              <div>
                <label htmlFor="settings-company-address" className="block text-sm font-medium text-ink-secondary mb-1.5">Sídlo / fakturační adresa</label>
                <input id="settings-company-address" type="text" value={address} onChange={e => setAddress(e.target.value)} className={inputClass} />
              </div>
            </div>
          </section>

          {/* SEKCE 2: KONTAKTY A BANKOVNÍ ÚČET */}
          <section className="p-4 space-y-4 min-w-0" aria-labelledby="org-contact-heading">
            <h3 id="org-contact-heading" className="text-sm font-bold text-ink flex items-center gap-2 border-b border-rule pb-3">
              <Landmark className="w-4 h-4 text-primary-ink" aria-hidden="true" />
              <span>Kontakty a bankovní účet</span>
            </h3>

            <div className="space-y-3">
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
                  className={inputClass}
                />
                {emailError && <p id="settings-company-email-error" role="alert" className="mt-1 text-sm text-danger">Zadejte platnou e-mailovou adresu.</p>}
              </div>

              <div>
                <label htmlFor="settings-company-phone" className="block text-sm font-medium text-ink-secondary mb-1.5">Kontaktní telefon</label>
                <input id="settings-company-phone" aria-label="Kontaktní telefon" type="tel" value={contactPhone} onChange={e => setContactPhone(e.target.value)} className={`${inputClass} tabular-nums`} />
              </div>

              <div className="settings-org-bank-row">
                <div>
                  <label htmlFor="settings-company-bank-account" className="block text-sm font-medium text-ink-secondary mb-1.5">Číslo účtu</label>
                  <input id="settings-company-bank-account" aria-label="Číslo účtu" type="text" value={bankAccount} onChange={e => setBankAccount(e.target.value)} className={`${inputClass} tabular-nums`} />
                </div>
                <div>
                  <label htmlFor="settings-company-bank-code" className="block text-sm font-medium text-ink-secondary mb-1.5">Kód banky</label>
                  <input id="settings-company-bank-code" aria-label="Kód banky" type="text" value={bankCode} onChange={e => setBankCode(e.target.value)} className={`${inputClass} tabular-nums`} />
                </div>
              </div>
            </div>
          </section>
        </div>

        {saveError && (
          <div className="px-4 pt-3">
            <p role="alert" className="p-3 rounded border border-danger-border bg-danger-soft text-sm text-danger">{saveError}</p>
          </div>
        )}

        <div className="px-4 py-3 border-t border-rule flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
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
      </form>
    </div>
  );
}
