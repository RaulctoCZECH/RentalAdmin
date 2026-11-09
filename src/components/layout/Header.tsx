import { formatCurrency } from '../../utils/formatters';
import React, { useState, useRef, useEffect } from 'react';
import { api } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';
import { normalizeSearch } from '../../utils/search';
import { useLocation } from 'react-router-dom';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import {
  Search,
  Calendar,
  ChevronDown,
  CheckCircle2, Lock, LogOut, X,
  ArrowRight,
  HardDrive,
  Users,
  CalendarDays,
  Menu
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
type AddToast = (message: string, type: 'success' | 'error' | 'info') => void;

const ChangePasswordModal: React.FC<{ isOpen: boolean; onClose: () => void; addToast: AddToast }> = ({ isOpen, onClose, addToast }) => {
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError('');
    if (newPwd !== confirmPwd) {
      setError('Nová hesla se neshodují.');
      return;
    }
    if (newPwd.length < 12) {
      setError('Heslo musí mít alespoň 12 znaků.');
      return;
    }
    setIsSaving(true);
    try {
    await api.post('/auth/password', { currentPassword: currentPwd, newPassword: newPwd });
    addToast('Heslo bylo úspěšně změněno.', 'success');
    setCurrentPwd('');
    setNewPwd('');
    setConfirmPwd('');
    confirmClose.markClean();
    onClose();
    } catch (cause) { setError(getErrorMessage(cause)); }
    finally { setIsSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div ref={modalRef} role="dialog" aria-label="Změna hesla" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-4 py-2 border-b border-rule flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">Změna hesla</h3>
          <button onClick={confirmClose} aria-label="Zavřít dialog" className="text-ink-secondary hover:text-ink-secondary"><X className="w-3.5 h-3.5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-3 space-y-2 text-sm">
          {error && <p role="alert" className="text-danger bg-danger-soft p-2 rounded">{error}</p>}
          <div>
            <label htmlFor="profile-password-0" className="block text-ink-secondary mb-1 font-medium text-xs">Současné heslo</label>
            <input id="profile-password-0" type="password" required value={currentPwd} onChange={e => setCurrentPwd(e.target.value)} className="w-full px-3 py-1.5 border border-rule-strong rounded focus:border-primary focus:outline-none" />
          </div>
          <div>
            <label htmlFor="profile-password-1" className="block text-ink-secondary mb-1 font-medium text-xs">Nové heslo</label>
            <input id="profile-password-1" type="password" required value={newPwd} onChange={e => setNewPwd(e.target.value)} className="w-full px-3 py-1.5 border border-rule-strong rounded focus:border-primary focus:outline-none" />
          </div>
          <div>
            <label htmlFor="profile-password-2" className="block text-ink-secondary mb-1 font-medium text-xs">Potvrzení nového hesla</label>
            <input id="profile-password-2" type="password" required value={confirmPwd} onChange={e => setConfirmPwd(e.target.value)} className="w-full px-3 py-1.5 border border-rule-strong rounded focus:border-primary focus:outline-none" />
          </div>
          <div className="pt-2 flex justify-end">
            <button type="button" onClick={confirmClose} className="px-3 py-1.5 text-ink-secondary hover:bg-surface-subtle border border-rule rounded mr-2">Zrušit</button>
            <button type="submit" disabled={isSaving} className="px-3 py-1.5 bg-primary text-on-solid rounded hover:bg-primary-hover font-medium disabled:opacity-50">{isSaving ? 'Ukládám…' : 'Uložit nové heslo'}</button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const Header: React.FC<{ onMenuClick?: () => void; menuOpen?: boolean }> = ({ onMenuClick, menuOpen }) => {
  const { pathname } = useLocation();
  const { user, logout } = useAuth();
  const {
    currentView,
    selectedPeriod,
    setSelectedPeriod,
    availablePeriods,
    formatPeriod,
    globalSearchQuery,
    setGlobalSearchQuery,
    customers,
    devices,
    schedules,
    navigateToDevice,
    navigateToCustomer,
    navigateToSchedule,

  } = useApp();

  const [isPeriodMenuOpen, setIsPeriodMenuOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const { addToast } = useApp();

  const profileMenuRef = useRef<HTMLDivElement>(null);
  const periodMenuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  useOnClickOutside(profileMenuRef, () => setIsProfileMenuOpen(false), isProfileMenuOpen);
  useOnClickOutside(periodMenuRef, () => setIsPeriodMenuOpen(false), isPeriodMenuOpen);

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  useOnClickOutside(searchRef, () => setIsSearchOpen(false), isSearchOpen);
  useOnEscape(() => {
    setIsProfileMenuOpen(false);
    setIsPeriodMenuOpen(false);
    setIsSearchOpen(false);
  }, isProfileMenuOpen || isPeriodMenuOpen || isSearchOpen);

  const getSectionTitle = () => {
    if (!/^\/(?:(?:devices|customers)(?:\/[^/]+)?|dashboard|payments|import|settings)?\/?$/.test(pathname)) {
      return { title: 'Stránka nenalezena', subtitle: 'Zvolte sekci v navigaci nebo se vraťte na přehled' };
    }
    switch (currentView) {
      case 'dashboard':
        return { title: 'Přehled a párování', subtitle: 'Správa úhrad za vybrané zúčtovací období' };
      case 'devices':
        return { title: 'Evidence zařízení', subtitle: 'Přehled hardwaru, nájemních smluv a plateb' };
      case 'customers':
        return { title: 'Zákazníci & Účty', subtitle: 'Přehled odběratelů a přidružených bankovních účtů' };
      case 'payments':
        return { title: 'Transakce & Pokladna', subtitle: 'Bankovní výpisy a hotovostní doklady' };
      case 'bank_import':
        return { title: 'Import banky', subtitle: 'Nahrání a párování výpisů z banky' };
      case 'settings':
        return { title: 'Nastavení systému', subtitle: 'Společnost, doklady a zabezpečení účtu' };
      default:
        return { title: 'Evidence pronájmů', subtitle: '' };
    }
  };

  const { title, subtitle } = getSectionTitle();

  // Search filtered results
  const query = normalizeSearch(globalSearchQuery);
  const searchResults = React.useMemo(() => {
    if (!query || query.length < 2) return null;

    const matchedCustomers = customers
      .filter((c) => normalizeSearch([c.name, c.ic, c.contactPerson, c.email].filter(Boolean).join(' ')).includes(query) || (query.replace(/\D/g, '').length >= 3 && c.phone?.replace(/\D/g, '').includes(query.replace(/\D/g, ''))))
      .slice(0, 4);

    const matchedDevices = devices
      .filter(
        (d) =>
          normalizeSearch(d.name).includes(query) ||
          (d.code && d.code.toLowerCase().includes(query)) ||
          (d.serialNumber && d.serialNumber.toLowerCase().includes(query)) ||
          (d.vs && d.vs.includes(query))
      )
      .slice(0, 5);

    const matchedSchedules = schedules
      .filter((s) => s.vs.includes(query) || (s.invoiceNumber && s.invoiceNumber.toLowerCase().includes(query)))
      .slice(0, 4);

    return {
      customers: matchedCustomers,
      devices: matchedDevices,
      schedules: matchedSchedules,
      total: matchedCustomers.length + matchedDevices.length + matchedSchedules.length
    };
  }, [query, customers, devices, schedules]);
  useEffect(() => { document.title = `${title} | Správa pronájmů`; }, [title]);



  return (
    <>
    <header className="app-header border-b border-rule flex flex-wrap lg:flex-nowrap gap-2 items-center justify-between sticky top-0 z-30 select-none">
      {/* Title & Subtitle */}
      <div className="flex items-center gap-3 min-w-0">
        <button type="button" onClick={onMenuClick} aria-label="Otevřít hlavní navigaci" aria-controls="app-sidebar" aria-expanded={menuOpen} className="lg:hidden p-2 rounded border border-rule-strong"><Menu className="w-4 h-4" /></button>
        <h1 className="text-base font-semibold text-ink tracking-tight leading-tight truncate">
          {title}
        </h1>

        <span className="text-xs text-muted hidden 2xl:inline truncate">{subtitle}</span>
      </div>

      {/* Center / Right controls */}
      <div className="flex items-center gap-2 sm:gap-3 w-full lg:w-auto min-w-0">
        {/* Global Search with Live Dropdown */}
        <div ref={searchRef} className="relative flex-1 lg:flex-none min-w-0">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-ink-secondary absolute left-2.5 pointer-events-none" />
            <input
              id="global-search-input"
              aria-label="Hledat zařízení, zákazníka, telefon nebo variabilní symbol"
              type="text"
              placeholder="Hledat zařízení, telefon, VS, zákazníka..."
              value={globalSearchQuery}
              onChange={(e) => {
                setGlobalSearchQuery(e.target.value);
                setIsSearchOpen(true);
              }}
              onFocus={() => setIsSearchOpen(true)}
              className="w-full lg:w-48 xl:w-64 pl-9 pr-8 py-2 text-sm bg-surface-subtle border border-rule rounded-lg focus:bg-surface focus:border-rule-strong focus:outline-hidden transition-colors placeholder:text-ink-secondary"
            />
            {globalSearchQuery && (
              <button
                onClick={() => {
                  setGlobalSearchQuery('');
                  setIsSearchOpen(false);
                }}
                aria-label="Vymazat hledání"
                className="absolute right-2 text-xs text-ink-secondary hover:text-ink-secondary font-bold px-1"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Search Dropdown Overlay */}
          {isSearchOpen && searchResults && (
            <div className="absolute left-0 sm:left-auto sm:right-0 mt-1 w-[min(24rem,calc(100%_-_2rem))] max-h-[420px] overflow-y-auto bg-surface border border-rule rounded-sm shadow-lg py-1 z-50">
              <div className="px-3 py-1 text-xs font-semibold text-ink-secondary border-b border-rule flex items-center justify-between">
                <span>Nalezeno pro "{globalSearchQuery}"</span>
                <span className="tabular-nums text-ink-secondary">{searchResults.total} výsledků</span>
              </div>

              {searchResults.total === 0 ? (
                <div className="px-4 py-4 text-center text-xs text-muted">
                  Nebyly nalezeny žádné odpovídající položky.
                </div>
              ) : (
                <div className="divide-y divide-rule">
                  {/* Customers */}
                  {searchResults.customers.length > 0 && (
                    <div className="p-1.5">
                      <div className="px-2 py-0.5 text-xs font-bold text-ink-secondary flex items-center gap-1.5">
                        <Users className="w-3 h-3" /> Zákazníci
                      </div>
                      {searchResults.customers.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => {
                            navigateToCustomer(c.id);
                            setIsSearchOpen(false);
                            setGlobalSearchQuery('');
                          }}
                          className="w-full text-left px-2 py-1 rounded-sm hover:bg-surface-subtle flex items-center justify-between group"
                        >
                          <div>
                            <div className="text-xs font-semibold text-ink group-hover:text-primary-ink">
                              {c.name}
                            </div>
                            <div className="text-xs text-muted tabular-nums">
                              {c.email}; {c.city}
                            </div>
                          </div>
                          <ArrowRight className="w-3 h-3 text-ink-secondary group-hover:text-primary-ink" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Devices */}
                  {searchResults.devices.length > 0 && (
                    <div className="p-1.5">
                      <div className="px-2 py-0.5 text-xs font-bold text-ink-secondary flex items-center gap-1.5">
                        <HardDrive className="w-3 h-3" /> Zařízení
                      </div>
                      {searchResults.devices.map((d) => (
                        <button
                          key={d.id}
                          onClick={() => {
                            navigateToDevice(d.id);
                            setIsSearchOpen(false);
                            setGlobalSearchQuery('');
                          }}
                          className="w-full text-left px-2 py-1 rounded-sm hover:bg-surface-subtle flex items-center justify-between group"
                        >
                          <div>
                            <div className="text-xs font-semibold text-ink group-hover:text-primary-ink">
                              {d.name}
                            </div>
                            <div className="text-xs text-muted tabular-nums">
                              {d.vs ? `VS: ${d.vs}` : 'Skladem'}
                            </div>
                          </div>
                          <ArrowRight className="w-3 h-3 text-ink-secondary group-hover:text-primary-ink" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Schedules / Invoices */}
                  {searchResults.schedules.length > 0 && (
                    <div className="p-1.5">
                      <div className="px-2 py-0.5 text-xs font-bold text-ink-secondary flex items-center gap-1.5">
                        <CalendarDays className="w-3 h-3" /> Předpisy & Faktury
                      </div>
                      {searchResults.schedules.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => {
                            navigateToSchedule(s.id);
                            setIsSearchOpen(false);
                            setGlobalSearchQuery('');
                          }}
                          className="w-full text-left px-2 py-1 rounded-sm hover:bg-surface-subtle flex items-center justify-between group"
                        >
                          <div>
                            <div className="text-xs font-semibold text-ink group-hover:text-primary-ink">
                              {s.invoiceNumber || s.id} ({formatPeriod(s.period)})
                            </div>
                            <div className="text-xs text-muted tabular-nums">
                              VS: {s.vs}; Částka: {formatCurrency(s.scheduledAmount)}
                            </div>
                          </div>
                          <ArrowRight className="w-3 h-3 text-ink-secondary group-hover:text-primary-ink" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Global Period Selector */}
        <div ref={periodMenuRef} className="relative">
          <button
            id="period-selector-btn"
            type="button"
            aria-expanded={isPeriodMenuOpen}
            aria-label={`Zúčtovací období: ${formatPeriod(selectedPeriod)}`}
            onClick={() => setIsPeriodMenuOpen(!isPeriodMenuOpen)}
            className="flex items-center gap-2 px-2.5 py-1 bg-surface hover:bg-surface-subtle border border-rule rounded-sm text-xs font-medium text-ink-secondary transition-colors shadow-2xs"
          >
            <Calendar className="w-3.5 h-3.5 text-muted" />
            <span className="font-semibold text-ink">{formatPeriod(selectedPeriod)}</span>
            <ChevronDown className="w-3 h-3 text-muted" />
          </button>

          {isPeriodMenuOpen && (
            <div className="absolute right-0 mt-1 w-44 bg-surface border border-rule rounded-sm shadow-lg py-1 z-40">
              <div className="px-3 py-1 text-xs font-semibold text-muted ">
                Zúčtovací období
              </div>
              {availablePeriods.map((period) => (
                <button
                  key={period}
                  onClick={async () => {
                    setIsPeriodMenuOpen(false);
                    if (selectedPeriod !== period) {
                      await setSelectedPeriod(period).catch(() => undefined);
                    }
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs font-medium flex items-center justify-between transition-colors ${
                    selectedPeriod === period
                      ? 'bg-surface-subtle text-ink font-semibold'
                      : 'text-ink-secondary hover:bg-surface-subtle'
                  }`}
                >
                  <span>{formatPeriod(period)}</span>
                  {selectedPeriod === period && <CheckCircle2 className="w-3.5 h-3.5 text-primary-ink" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* User Badge */}
        <div className="relative pl-2.5 border-l border-rule" ref={profileMenuRef}>
          <button
            type="button"
            aria-label="Uživatelský účet"
            aria-expanded={isProfileMenuOpen}
            onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
            className="flex items-center gap-2 px-1.5 py-1 rounded-full hover:bg-surface-raised transition-colors"
          >
            <div className="w-7 h-7 rounded-full bg-primary-soft border border-primary flex items-center justify-center text-primary-ink font-bold text-xs ">
              {user ? user.email.substring(0, 2) : 'U'}
            </div>
            <div className="hidden 2xl:flex items-center gap-1">
              <span className="text-xs font-semibold text-ink">{user?.fullName || user?.email || 'Uživatel'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
            </div>
          </button>

          {isProfileMenuOpen && (
            <div className="absolute right-0 mt-2 w-56 bg-surface border border-rule rounded-md shadow-popover py-1 z-50 animate-in fade-in zoom-in-95 duration-100">
              <div className="px-4 py-3 border-b border-rule">
                <div className="text-sm font-bold text-ink truncate">{user?.email}</div>
                <div className="text-xs text-muted mt-0.5">{user?.role === 'admin' ? 'Správce systému' : 'Uživatel'}</div>
              </div>
              <div className="py-1">
                <button
                  onClick={() => { setIsPasswordModalOpen(true); setIsProfileMenuOpen(false); }}
                  className="w-full text-left px-4 py-2 text-sm text-ink-secondary hover:bg-surface-subtle flex items-center gap-2"
                >
                  <Lock className="w-4 h-4 text-ink-secondary" />
                  Můj účet (změna hesla)
                </button>
              </div>
              <div className="border-t border-rule py-1">
                <button
                  onClick={async () => {
                    setIsProfileMenuOpen(false);
                    await logout();
                  }}
                  className="w-full text-left px-4 py-2 text-sm text-danger hover:bg-danger-soft flex items-center gap-2 font-medium"
                >
                  <LogOut className="w-4 h-4 text-danger" />
                  Odhlásit se
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
      <ChangePasswordModal isOpen={isPasswordModalOpen} onClose={() => setIsPasswordModalOpen(false)} addToast={addToast} />
    </>
  );
};
