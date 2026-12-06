import { SecurityTab } from "./SecurityTab";
import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { 
  Building, 
  CheckCircle2,
  Landmark,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth, useCan } from '../../context/AuthContext';
import { LoadingState } from '../ui/AsyncState';
import { useApp } from '../../context/AppContext';
import { getErrorMessage } from '../../utils/errors';
import { Button } from '../ui/Button';
import { useSettingsDraftGuard } from './useSettingsDraftGuard';

const AccessSettings = lazy(() => import('./AccessSettings').then(module => ({ default: module.AccessSettings })));
const AccessAudit = lazy(() => import('./AccessSettings').then(module => ({ default: module.AccessAudit })));
const BackupSettings = lazy(() => import('./BackupSettings').then(module => ({ default: module.BackupSettings })));

const settingsSections = [
  { id: 'security', label: 'Můj účet', View: SecurityTab },
  { id: 'general', label: 'Organizace a doklady', View: GeneralSettings, permission: 'organization.manage' },
  { id: 'access', label: 'Účty a role', View: AccessSettings, permission: 'accounts.manage' },
  { id: 'audit', label: 'Důležité změny', View: AccessAudit, permission: 'audit.read' },
  { id: 'backup', label: 'Zálohy', View: BackupSettings, permission: 'backup.read' },
] as const;

export const SettingsView: React.FC = () => {
  const can = useCan();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const { isLoading, loadErrors } = useApp();
  const tabListRef = useRef<HTMLDivElement>(null);
  const previousTab = useRef<string | null>(null);
  const sections = settingsSections.filter(section => !('permission' in section) || can(section.permission));
  const selected = params.get('tab') ?? 'security';
  const knownSection = settingsSections.find(section => section.id === selected);
  const active = sections.find(section => section.id === selected);
  useEffect(() => {
    if (previousTab.current !== null && previousTab.current !== selected) {
      tabListRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    }
    previousTab.current = selected;
  }, [selected]);
  const selectTab = (id: string) => {
    if (id !== selected) setParams({ tab: id }, { replace: true });
  };
  return (
    <div className="workspace-page">
      <div className="page-heading"><h2 className="page-title workspace-heading-mirror">Nastavení systému</h2></div>
      <div ref={tabListRef} className="settings-tabs flex-wrap" role="tablist" aria-label="Sekce nastavení" onKeyDown={event => {
        const key = event.key;
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
        event.preventDefault();
        const index = Math.max(0, sections.findIndex(section => section.id === selected));
        const next = key === 'Home' ? 0 : key === 'End' ? sections.length - 1 : (index + (key === 'ArrowRight' ? 1 : sections.length - 1)) % sections.length;
        const id = sections[next].id;
        selectTab(id);
      }}>
        {sections.map(section => (
          <button
            key={section.id}
            type="button"
            role="tab"
            id={'settings-tab-' + section.id}
            aria-controls={'settings-panel-' + section.id}
            aria-selected={section.id === selected}
            tabIndex={section.id === (active?.id ?? sections[0].id) ? 0 : -1}
            onClick={() => selectTab(section.id)}
            className={section.id === selected ? 'text-primary-ink' : 'text-muted hover:text-ink'}
          >
            {section.label}
          </button>
        ))}
      </div>
      {active ? (
        <div key={active.id} role="tabpanel" id={'settings-panel-' + active.id} aria-labelledby={'settings-tab-' + active.id}>
          {active.id === 'security' && (
            <p className="text-sm text-muted mb-3">
              {user?.email}, {user?.roleName || (user?.role === 'admin' ? 'Správce' : 'Uživatel')}
            </p>
          )}
          <Suspense fallback={<LoadingState compact />}>
            {active.id === 'general' && isLoading ? <LoadingState compact />
              : (active.id !== 'general' || !loadErrors.some(source => source === 'settings' || source === 'application')) && <active.View />}
          </Suspense>
        </div>
      ) : (
        <div className="panel p-5 space-y-3" role="alert">
          <p className="text-sm font-medium text-ink">
            {knownSection ? 'K této části nastavení nemáte oprávnění.' : `Neznámá sekce nastavení („${selected}“).`}
          </p>
          <button type="button" className="record-action" onClick={() => setParams({ tab: sections[0]?.id ?? 'security' })}>
            Přejít do Mého účtu
          </button>
        </div>
      )}
    </div>
  );
};

function GeneralSettings() {
  const { settings, updateSettings } = useApp();
  const { user } = useAuth();
  const can = useCan();
  const isAdmin = user?.role === 'admin' && can('organization.manage');

  const [companyName, setCompanyName] = useState(settings.companyName || '');
  const [ico, setIco] = useState(settings.ico || '');
  const [dic, setDic] = useState(settings.dic || '');
  const [address, setAddress] = useState(settings.address || '');
  const [contactEmail, setContactEmail] = useState(settings.contactEmail || '');
  const [contactPhone, setContactPhone] = useState(settings.contactPhone || '');
  const [bankAccount, setBankAccount] = useState(settings.bankAccount || '');
  const [bankCode, setBankCode] = useState(settings.bankCode || '');
  const [defaultDueDaysInput, setDefaultDueDaysInput] = useState(String(settings.defaultDueDays ?? 15));
  const [autoPairByName, setAutoPairByName] = useState(settings.autoPairByName ?? true);

  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState(false);
  const [dueDaysError, setDueDaysError] = useState<string | null>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const dueDaysField = useRef<HTMLInputElement>(null);
  const prevSettingsRef = useRef(settings);

  useEffect(() => {
    const prev = prevSettingsRef.current;
    const wasPristine =
      companyName === (prev.companyName || '') &&
      ico === (prev.ico || '') &&
      dic === (prev.dic || '') &&
      address === (prev.address || '') &&
      contactEmail === (prev.contactEmail || '') &&
      contactPhone === (prev.contactPhone || '') &&
      bankAccount === (prev.bankAccount || '') &&
      bankCode === (prev.bankCode || '') &&
      defaultDueDaysInput === String(prev.defaultDueDays ?? 15) &&
      autoPairByName === (prev.autoPairByName ?? true);
    prevSettingsRef.current = settings;
    if (wasPristine) {
      setCompanyName(settings.companyName || '');
      setIco(settings.ico || '');
      setDic(settings.dic || '');
      setAddress(settings.address || '');
      setContactEmail(settings.contactEmail || '');
      setContactPhone(settings.contactPhone || '');
      setBankAccount(settings.bankAccount || '');
      setBankCode(settings.bankCode || '');
      setDefaultDueDaysInput(String(settings.defaultDueDays ?? 15));
      setAutoPairByName(settings.autoPairByName ?? true);
    }
  }, [settings]);

  useEffect(() => {
    if (!savedSuccess) return;
    const timeout = window.setTimeout(() => setSavedSuccess(false), 3000);
    return () => window.clearTimeout(timeout);
  }, [savedSuccess]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || isSaving) return;
    setSavedSuccess(false);
    setSaveError(null);
    if (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      setEmailError(true);
      emailField.current?.focus();
      return;
    }
    setEmailError(false);

    const trimmedDueDays = defaultDueDaysInput.trim();
    const parsedDueDays = Number(trimmedDueDays);
    if (!/^\d+$/.test(trimmedDueDays) || !Number.isInteger(parsedDueDays) || parsedDueDays < 1 || parsedDueDays > 28) {
      setDueDaysError('Zadejte celé číslo od 1 do 28.');
      dueDaysField.current?.focus();
      return;
    }
    setDueDaysError(null);

    setIsSaving(true);
    try {
      const saved = await updateSettings({
        companyName,
        ico,
        dic,
        address,
        contactEmail,
        contactPhone,
        bankAccount,
        bankCode,
        defaultDueDays: parsedDueDays,
        autoPairByName,
      });
      prevSettingsRef.current = saved;
      setCompanyName(saved.companyName || '');
      setIco(saved.ico || '');
      setDic(saved.dic || '');
      setAddress(saved.address || '');
      setContactEmail(saved.contactEmail || '');
      setContactPhone(saved.contactPhone || '');
      setBankAccount(saved.bankAccount || '');
      setBankCode(saved.bankCode || '');
      setDefaultDueDaysInput(String(saved.defaultDueDays ?? 15));
      setAutoPairByName(saved.autoPairByName ?? true);
      setSavedSuccess(true);
    } catch (error) {
      setSaveError(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  useSettingsDraftGuard(
    isAdmin && (
      companyName !== (settings.companyName || '') ||
      ico !== (settings.ico || '') ||
      dic !== (settings.dic || '') ||
      address !== (settings.address || '') ||
      contactEmail !== (settings.contactEmail || '') ||
      contactPhone !== (settings.contactPhone || '') ||
      bankAccount !== (settings.bankAccount || '') ||
      bankCode !== (settings.bankCode || '') ||
      defaultDueDaysInput !== String(settings.defaultDueDays ?? 15) ||
      autoPairByName !== (settings.autoPairByName ?? true)
    ),
  );

  const inputClass =
    'w-full px-3 py-1.5 bg-surface border border-field-border form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm disabled:opacity-70 disabled:bg-surface-subtle';

  return (
    <div>
      <p className="text-sm text-muted mb-3">Výchozí údaje pro nově vystavené doklady a provozní pravidla pronájmů i párování plateb.</p>
      {!isAdmin && (
        <div role="status" className="panel p-3 mb-3 text-sm text-ink-secondary bg-surface-subtle">
          Nastavení organizace a provozních pravidel může upravovat pouze správce.
        </div>
      )}
      <form noValidate onSubmit={handleSave} className="panel overflow-hidden">
        <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-rule">
          {/* SEKCE 1: ÚDAJE SPOLEČNOSTI */}
          <section className="p-4 space-y-4 min-w-0" aria-labelledby="org-company-heading">
            <h3 id="org-company-heading" className="text-sm font-semibold text-ink flex items-center gap-2 border-b border-rule pb-3">
              <Building className="w-4 h-4 text-primary-ink" aria-hidden="true" />
              <span>Údaje společnosti</span>
            </h3>

            <div className="space-y-3">
              <div>
                <label htmlFor="settings-company-name" className="block text-sm font-medium text-ink-secondary mb-1.5">Název společnosti</label>
                <input id="settings-company-name" aria-label="Název společnosti" type="text" disabled={!isAdmin} value={companyName} onChange={e => setCompanyName(e.target.value)} className={inputClass} placeholder="Např. TECH-RENT Pro s.r.o." />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="settings-company-ico" className="block text-sm font-medium text-ink-secondary mb-1.5">IČO</label>
                  <input id="settings-company-ico" aria-label="IČO" type="text" disabled={!isAdmin} value={ico} onChange={e => setIco(e.target.value)} className={`${inputClass} tabular-nums`} />
                </div>
                <div>
                  <label htmlFor="settings-company-dic" className="block text-sm font-medium text-ink-secondary mb-1.5">DIČ</label>
                  <input id="settings-company-dic" aria-label="DIČ" type="text" disabled={!isAdmin} value={dic} onChange={e => setDic(e.target.value)} className={`${inputClass} tabular-nums`} />
                </div>
              </div>

              <div>
                <label htmlFor="settings-company-address" className="block text-sm font-medium text-ink-secondary mb-1.5">Sídlo / fakturační adresa</label>
                <input id="settings-company-address" type="text" disabled={!isAdmin} value={address} onChange={e => setAddress(e.target.value)} className={inputClass} />
              </div>
            </div>
          </section>

          {/* SEKCE 2: KONTAKTY A BANKOVNÍ ÚČET */}
          <section className="p-4 space-y-4 min-w-0" aria-labelledby="org-contact-heading">
            <h3 id="org-contact-heading" className="text-sm font-semibold text-ink flex items-center gap-2 border-b border-rule pb-3">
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
                  disabled={!isAdmin}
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
                <input id="settings-company-phone" aria-label="Kontaktní telefon" type="tel" disabled={!isAdmin} value={contactPhone} onChange={e => setContactPhone(e.target.value)} className={`${inputClass} tabular-nums`} />
              </div>

              <div className="settings-org-bank-row">
                <div>
                  <label htmlFor="settings-company-bank-account" className="block text-sm font-medium text-ink-secondary mb-1.5">Číslo účtu</label>
                  <input id="settings-company-bank-account" aria-label="Číslo účtu" type="text" disabled={!isAdmin} value={bankAccount} onChange={e => setBankAccount(e.target.value)} className={`${inputClass} tabular-nums`} />
                </div>
                <div>
                  <label htmlFor="settings-company-bank-code" className="block text-sm font-medium text-ink-secondary mb-1.5">Kód banky</label>
                  <input id="settings-company-bank-code" aria-label="Kód banky" type="text" disabled={!isAdmin} value={bankCode} onChange={e => setBankCode(e.target.value)} className={`${inputClass} tabular-nums`} />
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* SEKCE 3: PROVOZNÍ PRAVIDLA */}
        <section className="p-4 border-t border-rule space-y-4 min-w-0" aria-labelledby="org-rules-heading">
          <h3 id="org-rules-heading" className="text-sm font-semibold text-ink flex items-center gap-2 border-b border-rule pb-3">
            <SlidersHorizontal className="w-4 h-4 text-primary-ink" aria-hidden="true" />
            <span>Provozní pravidla</span>
          </h3>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
            <div>
              <label htmlFor="settings-default-due-days" className="block text-sm font-medium text-ink-secondary mb-1.5">
                Výchozí den splatnosti v měsíci
              </label>
              <input
                ref={dueDaysField}
                id="settings-default-due-days"
                type="text"
                inputMode="numeric"
                disabled={!isAdmin}
                value={defaultDueDaysInput}
                aria-invalid={Boolean(dueDaysError) || undefined}
                aria-describedby={['settings-default-due-days-hint', dueDaysError ? 'settings-default-due-days-error' : ''].filter(Boolean).join(' ')}
                onChange={e => { setDefaultDueDaysInput(e.target.value); setDueDaysError(null); }}
                className={`${inputClass} tabular-nums sm:max-w-[12rem]`}
              />
              <p id="settings-default-due-days-hint" className="mt-1.5 text-xs text-muted leading-relaxed">
                Předvyplní den splatnosti (od 1 do 28) u nově zakládaných pronájmů. Stávající pronájmy a již vystavené předpisy nemění.
              </p>
              {dueDaysError && (
                <p id="settings-default-due-days-error" role="alert" className="mt-1 text-sm text-danger">
                  {dueDaysError}
                </p>
              )}
            </div>

            <div className="pt-1">
              <div className="flex items-start gap-2.5">
                <input
                  id="settings-auto-pair-by-name"
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={autoPairByName}
                  aria-describedby="settings-auto-pair-by-name-hint"
                  onChange={e => setAutoPairByName(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-field-border text-primary focus:ring-primary/20 cursor-pointer disabled:cursor-not-allowed"
                />
                <div className="min-w-0">
                  <label htmlFor="settings-auto-pair-by-name" className="block text-sm font-medium text-ink-secondary cursor-pointer">
                    Navrhovat párování podle jména zákazníka
                  </label>
                  <p id="settings-auto-pair-by-name-hint" className="mt-1 text-xs text-muted leading-relaxed">
                    U nespárovaných bankovních plateb bez shody variabilního symbolu a uloženého účtu vyhledá shodu jména zákazníka ve zprávě nebo názvu protiúčtu jako návrh k ručnímu potvrzení.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {saveError && (
          <div className="px-4 pt-3">
            <p role="alert" className="p-3 rounded border border-danger-border bg-danger-soft text-sm text-danger">{saveError}</p>
          </div>
        )}

        {isAdmin && (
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
              Uložit nastavení
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
