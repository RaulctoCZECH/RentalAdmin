import { czechCount, formatCurrency } from '../../utils/formatters';
import React, { useState, useRef, useEffect } from 'react';
import { normalizeSearch } from '../../utils/search';
import { statusPresentation } from '../../utils/statusPresentation';
import { useLocation, useNavigate } from 'react-router-dom';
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

export const Header: React.FC<{ onMenuClick?: () => void; menuOpen?: boolean }> = ({ onMenuClick, menuOpen }) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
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

  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const periodMenuRef = useRef<HTMLDivElement>(null);
  const periodButtonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useOnClickOutside(profileMenuRef, () => setIsProfileMenuOpen(false), isProfileMenuOpen);
  useOnClickOutside(periodMenuRef, () => setIsPeriodMenuOpen(false), isPeriodMenuOpen);

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  useOnClickOutside(searchRef, () => setIsSearchOpen(false), isSearchOpen);
  useOnEscape(() => {
    if (isProfileMenuOpen && profileMenuRef.current?.contains(document.activeElement)) profileButtonRef.current?.focus();
    if (isPeriodMenuOpen && periodMenuRef.current?.contains(document.activeElement)) periodButtonRef.current?.focus();
    setIsProfileMenuOpen(false);
    setIsPeriodMenuOpen(false);
    setIsSearchOpen(false);
    setActiveSearchIndex(-1);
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
        return { title: 'Zákazníci a účty', subtitle: 'Přehled odběratelů a přidružených bankovních účtů' };
      case 'payments':
        return { title: 'Platby', subtitle: 'Bankovní převody a hotovostní doklady' };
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
      .filter((c) => normalizeSearch([c.name, c.ic, c.contactPerson, c.email, c.variableSymbol, c.vs].filter(Boolean).join(' ')).includes(query) || (query.replace(/\D/g, '').length >= 3 && c.phone?.replace(/\D/g, '').includes(query.replace(/\D/g, ''))));

    const matchedDevices = devices
      .filter(
        (d) =>
          normalizeSearch(d.name).includes(query) ||
          (d.code && d.code.toLowerCase().includes(query)) ||
          (d.serialNumber && d.serialNumber.toLowerCase().includes(query)) ||
          (d.vs && d.vs.includes(query))
      );

    const matchedSchedules = schedules
      .filter((s) => s.vs.includes(query) || (s.invoiceNumber && s.invoiceNumber.toLowerCase().includes(query)));

    const total = matchedCustomers.length + matchedDevices.length + matchedSchedules.length;
    const customersShown = matchedCustomers.slice(0, 4);
    const devicesShown = matchedDevices.slice(0, 5);
    const schedulesShown = matchedSchedules.slice(0, 4);
    const shown = customersShown.length + devicesShown.length + schedulesShown.length;
    return {
      customers: customersShown,
      devices: devicesShown,
      schedules: schedulesShown,
      total,
      truncated: total > shown,
    };
  }, [query, customers, devices, schedules]);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const searchOptionIds = searchResults ? [...searchResults.customers.map(c => `global-customer-${c.id}`), ...searchResults.devices.map(d => `global-device-${d.id}`), ...searchResults.schedules.map(s => `global-schedule-${s.id}`)] : [];
  const activeSearchId = isSearchOpen ? searchOptionIds[activeSearchIndex] : undefined;
  useEffect(() => { if (activeSearchId) document.getElementById(activeSearchId)?.scrollIntoView({ block: 'nearest' }); }, [activeSearchId]);
  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && isSearchOpen) { event.stopPropagation(); setIsSearchOpen(false); setActiveSearchIndex(-1); return; }
    if (!searchOptionIds.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setIsSearchOpen(true);
      setActiveSearchIndex(index => event.key === 'ArrowDown' ? (index + 1) % searchOptionIds.length : (index <= 0 ? searchOptionIds.length : index) - 1);
    } else if (event.key === 'Enter' && isSearchOpen) {
      event.preventDefault();
      document.getElementById(searchOptionIds[activeSearchIndex] ?? searchOptionIds[0])?.click();
    }
  };
  useEffect(() => { document.title = `${title} | Správa pronájmů`; }, [title]);



  return (
    <>
    <header className="app-header border-b border-rule relative z-40 select-none">
    <div className="app-header-inner flex flex-wrap lg:flex-nowrap gap-2 items-center justify-between">
      {/* Title & Subtitle */}
      <div className="flex items-center gap-3 min-w-0">
        <button type="button" onClick={onMenuClick} aria-label="Otevřít hlavní navigaci" aria-controls="app-sidebar" aria-expanded={menuOpen} className="lg:hidden size-11 inline-grid place-items-center shrink-0 rounded border border-rule-strong"><Menu className="w-4 h-4" aria-hidden="true" /></button>
        <h1 title={subtitle} className="text-base font-semibold text-ink tracking-tight leading-tight truncate">
          {title}
        </h1>


      </div>

      {/* Center / Right controls */}
      <div className="relative flex flex-wrap items-center gap-2 sm:gap-3 w-full lg:w-auto min-w-0">
        {/* Global Search with Live Dropdown */}
        <div ref={searchRef} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setIsSearchOpen(false);
            setActiveSearchIndex(-1);
          }
        }} className="w-full min-[360px]:w-auto min-[360px]:flex-1 lg:relative lg:flex-none min-w-0">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-ink-secondary absolute left-2.5 pointer-events-none" />
            <input
              id="global-search-input"
              ref={searchInputRef}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={Boolean(isSearchOpen && searchResults)}
              aria-controls={isSearchOpen && searchResults ? 'global-search-results' : undefined}
              aria-activedescendant={activeSearchId}
              onKeyDown={handleSearchKeyDown}
              aria-label="Hledat v celé evidenci: zařízení, zákazník, telefon nebo variabilní symbol"
              type="text"
              placeholder="Hledat…"
              value={globalSearchQuery}
              onChange={(e) => {
                setGlobalSearchQuery(e.target.value);
                setActiveSearchIndex(-1);
                setIsSearchOpen(true);
              }}
              onFocus={() => setIsSearchOpen(true)}
              onClick={() => setIsSearchOpen(true)}
              className="w-full lg:w-56 xl:w-72 2xl:w-80 pl-8 pr-7 py-1.5 text-xs bg-surface-subtle border border-rule rounded-md focus:bg-surface focus:border-rule-strong transition-colors placeholder:text-ink-secondary"
            />
            {globalSearchQuery && (
              <button
                type="button"
                onClick={() => {
                  searchInputRef.current?.focus();
                  setGlobalSearchQuery('');
                  setIsSearchOpen(false);
                  setActiveSearchIndex(-1);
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
            <div className="absolute left-0 right-0 lg:left-auto mt-1 max-w-96 lg:w-96 max-h-[min(26.25rem,50dvh)] overflow-y-auto bg-surface border border-rule rounded-sm shadow-lg py-1 z-50" id="global-search-results" role="listbox" aria-label="Výsledky hledání">
              <div className="px-3 py-1 text-xs font-semibold text-ink-secondary border-b border-rule flex items-center justify-between gap-2">
                <span>Hledání v celé evidenci</span>
                <span className="tabular-nums text-ink-secondary">{czechCount(searchResults.total, 'výsledek', 'výsledky', 'výsledků')}</span>
              </div>
              {searchResults.truncated && <p className="px-3 py-1 text-xs text-muted">Zobrazena jen část shod. Upřesněte dotaz.</p>}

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
                          type="button"
                          id={`global-customer-${c.id}`}
                          role="option"
                          aria-selected={activeSearchId === `global-customer-${c.id}`}
                          tabIndex={-1}
                          onMouseDown={event => event.preventDefault()}
                          onMouseEnter={() => setActiveSearchIndex(searchOptionIds.indexOf(`global-customer-${c.id}`))}
                          onClick={() => {
                            navigateToCustomer(c.id);
                            setIsSearchOpen(false);
                            setGlobalSearchQuery('');
                          }}
                          className="w-full text-left px-2 py-1 rounded-sm hover:bg-surface-subtle aria-selected:bg-primary-soft flex items-center justify-between group"
                        >
                          <div className="min-w-0 [overflow-wrap:anywhere]">
                            <div className="text-xs font-semibold text-ink group-hover:text-primary-ink">
                              {c.name}
                            </div>
                            <div className="text-xs text-muted tabular-nums">
                              {[c.email, c.city].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                          <ArrowRight className="w-3 h-3 shrink-0 text-ink-secondary group-hover:text-primary-ink" />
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
                          type="button"
                          id={`global-device-${d.id}`}
                          role="option"
                          aria-selected={activeSearchId === `global-device-${d.id}`}
                          tabIndex={-1}
                          onMouseDown={event => event.preventDefault()}
                          onMouseEnter={() => setActiveSearchIndex(searchOptionIds.indexOf(`global-device-${d.id}`))}
                          onClick={() => {
                            navigateToDevice(d.id);
                            setIsSearchOpen(false);
                            setGlobalSearchQuery('');
                          }}
                          className="w-full text-left px-2 py-1 rounded-sm hover:bg-surface-subtle aria-selected:bg-primary-soft flex items-center justify-between group"
                        >
                          <div className="min-w-0 [overflow-wrap:anywhere]">
                            <div className="text-xs font-semibold text-ink group-hover:text-primary-ink">
                              {d.name}
                            </div>
                            <div className="text-xs text-muted tabular-nums">
                              {d.vs ? `VS: ${d.vs}` : statusPresentation.device[d.status]?.label}
                            </div>
                          </div>
                          <ArrowRight className="w-3 h-3 shrink-0 text-ink-secondary group-hover:text-primary-ink" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Schedules / Invoices */}
                  {searchResults.schedules.length > 0 && (
                    <div className="p-1.5">
                      <div className="px-2 py-0.5 text-xs font-bold text-ink-secondary flex items-center gap-1.5">
                        <CalendarDays className="w-3 h-3" /> Předpisy
                      </div>
                      {searchResults.schedules.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          id={`global-schedule-${s.id}`}
                          role="option"
                          aria-selected={activeSearchId === `global-schedule-${s.id}`}
                          tabIndex={-1}
                          onMouseDown={event => event.preventDefault()}
                          onMouseEnter={() => setActiveSearchIndex(searchOptionIds.indexOf(`global-schedule-${s.id}`))}
                          onClick={() => {
                            navigateToSchedule(s.id);
                            setIsSearchOpen(false);
                            setGlobalSearchQuery('');
                          }}
                          className="w-full text-left px-2 py-1 rounded-sm hover:bg-surface-subtle aria-selected:bg-primary-soft flex items-center justify-between group"
                        >
                          <div className="min-w-0 [overflow-wrap:anywhere]">
                            <div className="text-xs font-semibold text-ink group-hover:text-primary-ink">
                              {s.invoiceNumber || s.id} ({formatPeriod(s.period)})
                            </div>
                            <div className="text-xs text-muted tabular-nums">
                              VS: {s.vs}; Částka: {formatCurrency(s.scheduledAmount)}
                            </div>
                          </div>
                          <ArrowRight className="w-3 h-3 shrink-0 text-ink-secondary group-hover:text-primary-ink" />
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
            ref={periodButtonRef}
            type="button"
            aria-expanded={isPeriodMenuOpen}
            aria-label={`Zúčtovací období: ${formatPeriod(selectedPeriod)}`}
            onClick={() => setIsPeriodMenuOpen(!isPeriodMenuOpen)}
            className="flex shrink-0 items-center gap-2 px-2.5 py-1 bg-surface hover:bg-surface-subtle border border-rule rounded-control text-xs font-medium text-ink-secondary transition-colors shadow-2xs"
          >
            <Calendar className="w-3.5 h-3.5 text-muted" />
            <span className="font-semibold text-ink">{formatPeriod(selectedPeriod)}</span>
            <ChevronDown className="w-3 h-3 text-muted" />
          </button>

          {isPeriodMenuOpen && (
            <div className="absolute left-0 min-[360px]:left-auto min-[360px]:right-0 mt-1 w-44 max-h-[min(18rem,45dvh)] overflow-y-auto bg-surface border border-rule rounded-sm shadow-lg py-1 z-40">
              <div className="px-3 py-1 text-xs font-semibold text-muted ">
                Zúčtovací období
              </div>
              {availablePeriods.map((period) => (
                <button
                  key={period}
                  type="button"
                  aria-current={selectedPeriod === period ? 'true' : undefined}
                  onClick={async () => {
                    periodButtonRef.current?.focus();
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
        <div className="relative ml-auto shrink-0 pl-2.5 border-l border-rule min-[360px]:ml-0" ref={profileMenuRef}>
          <button
            ref={profileButtonRef}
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
                  onClick={() => { setIsProfileMenuOpen(false); navigate('/settings?tab=security'); }}
                  className="w-full text-left px-4 py-2 text-sm text-ink-secondary hover:bg-surface-subtle flex items-center gap-2"
                >
                  <Lock className="w-4 h-4 text-ink-secondary" />
                  Zabezpečení a heslo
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
    </div>
    </header>
    </>
  );
};
