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
    <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div ref={modalRef} role="dialog" aria-label="Změna hesla" aria-modal="true" className="bg-white rounded-lg shadow-xl border border-slate-200 w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-800">Změna hesla</h3>
          <button onClick={confirmClose} aria-label="Zavřít dialog" className="text-slate-600 hover:text-slate-600"><X className="w-3.5 h-3.5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-3 space-y-2 text-sm">
          {error && <p role="alert" className="text-rose-800 bg-rose-50 p-2 rounded">{error}</p>}
          <div>
            <label className="block text-slate-700 mb-1 font-medium text-xs">Současné heslo</label>
            <input type="password" required value={currentPwd} onChange={e => setCurrentPwd(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded focus:border-blue-500 focus:outline-none" />
          </div>
          <div>
            <label className="block text-slate-700 mb-1 font-medium text-xs">Nové heslo</label>
            <input type="password" required value={newPwd} onChange={e => setNewPwd(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded focus:border-blue-500 focus:outline-none" />
          </div>
          <div>
            <label className="block text-slate-700 mb-1 font-medium text-xs">Potvrzení nového hesla</label>
            <input type="password" required value={confirmPwd} onChange={e => setConfirmPwd(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded focus:border-blue-500 focus:outline-none" />
          </div>
          <div className="pt-2 flex justify-end">
            <button type="button" onClick={confirmClose} className="px-3 py-1.5 text-slate-600 hover:bg-slate-50 border border-slate-200 rounded mr-2">Zrušit</button>
            <button type="submit" disabled={isSaving} className="px-3 py-1.5 bg-primary text-white rounded hover:bg-primary-hover font-medium disabled:opacity-50">{isSaving ? 'Ukládám…' : 'Uložit nové heslo'}</button>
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
    <header className="min-h-13 bg-white/80 backdrop-blur-md border-b border-slate-200 px-3 sm:px-5 py-2 sm:py-0 flex flex-wrap lg:flex-nowrap gap-2 items-center justify-between sticky top-0 z-30 select-none">
      {/* Title & Subtitle */}
      <div className="flex items-baseline gap-2.5 min-w-0">
        <button type="button" onClick={onMenuClick} aria-label="Otevřít hlavní navigaci" aria-controls="app-sidebar" aria-expanded={menuOpen} className="lg:hidden p-2 rounded border border-slate-300"><Menu className="w-4 h-4" /></button>
        <h1 className="text-sm font-bold text-slate-900 tracking-tight leading-none truncate">
          {title}
        </h1>
        <span className="text-slate-300 hidden xl:inline">/</span>
        <span className="text-xs text-slate-500 hidden xl:inline truncate">{subtitle}</span>
      </div>

      {/* Center / Right controls */}
      <div className="flex items-center gap-2 sm:gap-3 w-full lg:w-auto min-w-0">
        {/* Global Search with Live Dropdown */}
        <div ref={searchRef} className="relative flex-1 lg:flex-none min-w-0">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-600 absolute left-2.5 pointer-events-none" />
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
              className="w-full lg:w-56 xl:w-72 pl-8 pr-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-sm focus:bg-white focus:border-slate-400 focus:outline-hidden transition-all placeholder:text-slate-600"
            />
            {globalSearchQuery && (
              <button
                onClick={() => {
                  setGlobalSearchQuery('');
                  setIsSearchOpen(false);
                }}
                className="absolute right-2 text-xs text-slate-600 hover:text-slate-600 font-bold px-1"
              >
                ✕
              </button>
            )}
          </div>

          {/* Search Dropdown Overlay */}
          {isSearchOpen && searchResults && (
            <div className="absolute left-0 sm:left-auto sm:right-0 mt-1 w-[min(24rem,calc(100vw-2rem))] max-h-[420px] overflow-y-auto bg-white border border-slate-200 rounded-sm shadow-lg py-1 z-50">
              <div className="px-3 py-1 text-xs font-semibold text-slate-600 uppercase tracking-wider border-b border-slate-100 flex items-center justify-between">
                <span>Nalezeno pro "{globalSearchQuery}"</span>
                <span className="font-mono text-slate-600">{searchResults.total} výsledků</span>
              </div>

              {searchResults.total === 0 ? (
                <div className="px-4 py-4 text-center text-xs text-slate-500">
                  Nebyly nalezeny žádné odpovídající položky.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {/* Customers */}
                  {searchResults.customers.length > 0 && (
                    <div className="p-1.5">
                      <div className="px-2 py-0.5 text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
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
                          className="w-full text-left px-2 py-1 rounded-sm hover:bg-slate-50 flex items-center justify-between group"
                        >
                          <div>
                            <div className="text-xs font-semibold text-slate-900 group-hover:text-primary">
                              {c.name}
                            </div>
                            <div className="text-xs text-slate-500 font-mono">
                              {c.email} • {c.city}
                            </div>
                          </div>
                          <ArrowRight className="w-3 h-3 text-slate-700 group-hover:text-blue-500" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Devices */}
                  {searchResults.devices.length > 0 && (
                    <div className="p-1.5">
                      <div className="px-2 py-0.5 text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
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
                          className="w-full text-left px-2 py-1 rounded-sm hover:bg-slate-50 flex items-center justify-between group"
                        >
                          <div>
                            <div className="text-xs font-semibold text-slate-900 group-hover:text-primary">
                              {d.name}
                            </div>
                            <div className="text-xs text-slate-500 font-mono">
                              {d.vs ? `VS: ${d.vs}` : 'Skladem'}
                            </div>
                          </div>
                          <ArrowRight className="w-3 h-3 text-slate-700 group-hover:text-blue-500" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Schedules / Invoices */}
                  {searchResults.schedules.length > 0 && (
                    <div className="p-1.5">
                      <div className="px-2 py-0.5 text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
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
                          className="w-full text-left px-2 py-1 rounded-sm hover:bg-slate-50 flex items-center justify-between group"
                        >
                          <div>
                            <div className="text-xs font-semibold text-slate-900 group-hover:text-primary">
                              {s.invoiceNumber || s.id} ({formatPeriod(s.period)})
                            </div>
                            <div className="text-xs text-slate-500 font-mono">
                              VS: {s.vs} • Částka: {formatCurrency(s.scheduledAmount)}
                            </div>
                          </div>
                          <ArrowRight className="w-3 h-3 text-slate-700 group-hover:text-blue-500" />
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
            onClick={() => setIsPeriodMenuOpen(!isPeriodMenuOpen)}
            className="flex items-center gap-2 px-2.5 py-1 bg-white hover:bg-slate-50 border border-slate-200 rounded-sm text-xs font-medium text-slate-700 transition-colors shadow-2xs"
          >
            <Calendar className="w-3.5 h-3.5 text-slate-500" />
            <span className="font-semibold text-slate-900">{formatPeriod(selectedPeriod)}</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {isPeriodMenuOpen && (
            <div className="absolute right-0 mt-1 w-44 bg-white border border-slate-200 rounded-sm shadow-lg py-1 z-40">
              <div className="px-3 py-1 text-xs font-semibold uppercase text-slate-400 tracking-wider">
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
                      ? 'bg-slate-50 text-slate-900 font-semibold'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{formatPeriod(period)}</span>
                  {selectedPeriod === period && <CheckCircle2 className="w-3.5 h-3.5 text-primary" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* User Badge */}
        <div className="relative pl-2.5 border-l border-slate-200" ref={profileMenuRef}>
          <button
            onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
            className="flex items-center gap-2 px-1.5 py-1 rounded-full hover:bg-slate-100 transition-colors"
          >
            <div className="w-7 h-7 rounded-full bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700 font-bold text-xs uppercase">
              {user ? user.email.substring(0, 2) : 'U'}
            </div>
            <div className="hidden xl:flex items-center gap-1">
              <span className="text-xs font-semibold text-slate-800">{user?.fullName || user?.email || 'Uživatel'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-600" />
            </div>
          </button>

          {isProfileMenuOpen && (
            <div className="absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-md shadow-xl py-1 z-50 animate-in fade-in zoom-in-95 duration-100">
              <div className="px-4 py-3 border-b border-slate-100">
                <div className="text-sm font-bold text-slate-800 truncate">{user?.email}</div>
                <div className="text-xs text-slate-500 mt-0.5">{user?.role === 'admin' ? 'Správce systému' : 'Uživatel'}</div>
              </div>
              <div className="py-1">
                <button
                  onClick={() => { setIsPasswordModalOpen(true); setIsProfileMenuOpen(false); }}
                  className="w-full text-left px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <Lock className="w-4 h-4 text-slate-600" />
                  Můj účet (změna hesla)
                </button>
              </div>
              <div className="border-t border-slate-100 py-1">
                <button
                  onClick={async () => {
                    setIsProfileMenuOpen(false);
                    await logout();
                  }}
                  className="w-full text-left px-4 py-2 text-sm text-rose-600 hover:bg-rose-50 flex items-center gap-2 font-medium"
                >
                  <LogOut className="w-4 h-4 text-rose-500" />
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
