import { useCan } from '../../context/AuthContext';
import { isCurrentDebtSchedule, getScheduleEffectiveStatus } from '../../utils/financeUtils';
import { canPairPayment } from '../../utils/paymentPresentation';
import { getDefaultRoute } from '../../utils/navigation';
import { ThemeSwitcher } from '../ui/ThemeSwitcher';
import React from 'react';
import { useRef } from 'react';
import { useFocusTrap, useOnEscape } from '../../hooks/useDismiss';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarDays,
  HardDrive,
  Users,
  CreditCard,
  FileSpreadsheet,
  Settings,
  Layers, AlertCircle, Loader2, X
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { czechCount } from '../../utils/formatters';

export const Sidebar: React.FC<{
  isOpen?: boolean;
  onClose?: () => void;
  returnFocusRef?: React.RefObject<HTMLButtonElement | null>;
  shouldRestoreFocus?: () => boolean;
}> = ({ isOpen = false, onClose = () => {}, returnFocusRef, shouldRestoreFocus }) => {
  const can = useCan();
  const defaultRoute = getDefaultRoute(can);
  const enabledPaths = new Set([
    can('overview') && '/dashboard', can('schedules.read') && !can('overview') && '/dashboard/schedules',
    can('devices.read') && '/devices', can('customers.read') && '/customers',
    can('payments.read') && '/payments', can('gpc.preview') && '/import',
  ]);
  const sidebarRef = useRef<HTMLElement>(null);
  useFocusTrap(sidebarRef, isOpen, { restoreFocusRef: returnFocusRef, shouldRestoreFocus });
  useOnEscape(onClose, isOpen);
  const {
    schedules,
    transactions,
    loadErrors,
    isLoading,
  } = useApp();

  const hasLoadErrors = loadErrors.length > 0;
  const location = useLocation();
  const overdueCount = schedules.filter(s => isCurrentDebtSchedule(s) && getScheduleEffectiveStatus(s) === 'overdue').length;
  const pendingCount = transactions.filter(canPairPayment).length;

  const navItems: { path: string; label: string; icon: React.FC<{ className?: string }>; badge?: number; badgeType?: 'rose' | 'amber'; badgeLabel?: string }[] = [
    {
      path: '/dashboard',
      label: 'Přehled',
      icon: LayoutDashboard,
    },
    {
      path: '/dashboard/schedules',
      label: 'Předpisy',
      icon: CalendarDays,
    },
    {
      path: '/devices',
      label: 'Zařízení',
      icon: HardDrive,
    },
    {
      path: '/customers',
      label: 'Zákazníci',
      icon: Users,
    },
    {
      path: '/payments',
      label: 'Platby',
      icon: CreditCard,
      badge: pendingCount > 0 ? pendingCount : undefined,
      badgeType: 'amber',
      badgeLabel: czechCount(pendingCount, 'platba nepřiřazená nebo ke schválení', 'platby nepřiřazené nebo ke schválení', 'plateb nepřiřazených nebo ke schválení'),
    },
    {
      path: '/import',
      label: 'Import banky',
      icon: FileSpreadsheet,
    },
  ];

  const isActive = (path: string) => {
    if (path === '/customers') {
      return location.pathname === '/customers' || location.pathname.startsWith('/customers/');
    }
    return location.pathname === path || location.pathname.startsWith(path + '/');
  };

  return (
    <>
    {isOpen && <div aria-hidden="true" onClick={onClose} className="fixed inset-0 bg-overlay/50 z-[45] lg:hidden" />}
    <aside ref={sidebarRef} id="app-sidebar" aria-label="Hlavní navigace" role={isOpen ? 'dialog' : undefined} aria-modal={isOpen || undefined} className={`app-sidebar text-ink flex-col border-r select-none shrink-0 h-dvh fixed inset-y-0 left-0 z-50 transition-transform lg:sticky lg:top-0 lg:translate-x-0 ${isOpen ? 'flex translate-x-0' : 'hidden -translate-x-full'} lg:flex`}>
      <div className="sidebar-brand">
        <Link to={defaultRoute} onClick={() => { if (location.pathname === defaultRoute) onClose(); }} aria-label="Správa pronájmů, úvodní stránka" className="flex items-center gap-3 min-w-0">
          <div className="brand-mark shrink-0"><Layers className="w-5 h-5" aria-hidden="true" /></div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink leading-tight">Správa pronájmů</div>
          </div>
        </Link>
        <button type="button" aria-label="Zavřít menu" onClick={onClose} className="lg:hidden size-11 inline-grid place-items-center -mr-2 text-muted hover:text-ink rounded"><X className="w-4 h-4" aria-hidden="true" /></button>
      </div>

      {/* Nav Menu */}
      <nav className="sidebar-nav flex-1 overflow-y-auto">
        {navItems.filter(item => enabledPaths.has(item.path)).map((item) => {
          const Icon = item.icon;
          const active = isActive(item.path);
          return (
            <Link
              key={item.path}
              to={item.path}
              onClick={() => { if (location.pathname === item.path) onClose(); }}
              id={`nav-btn-${item.path.replace('/', '')}`}
              aria-current={active ? 'page' : undefined}
              className="sidebar-link"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-primary-ink' : 'text-muted'}`} />
                <span className="truncate">{item.label}</span>
              </div>
              {item.badge !== undefined && item.badge > 0 && (
                <span
                  title={item.badgeLabel}
                  className={`text-xs px-1.5 rounded-full tabular-nums font-semibold ${
                    item.badgeType === 'rose'
                      ? 'bg-danger-soft text-danger border border-danger-border'
                      : 'bg-warning-soft text-warning border border-warning-border'
                  }`}
                >
                  <span aria-hidden="true">{item.badge}</span>
                  <span className="sr-only">{item.badgeLabel}</span>
                </span>
              )}
              {item.path === '/dashboard' && overdueCount > 0 && (
                <span className="shrink-0 text-xs leading-none text-danger tabular-nums" title={czechCount(overdueCount, 'předpis po splatnosti', 'předpisy po splatnosti', 'předpisů po splatnosti')}>
                  <span aria-hidden="true" className="font-semibold">{overdueCount}</span>
                  <span className="sr-only">{czechCount(overdueCount, 'předpis po splatnosti', 'předpisy po splatnosti', 'předpisů po splatnosti')}</span>
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Bottom section: Settings & System Status */}
      <div className="sidebar-footer space-y-4">
        <Link
          to="/settings"
          onClick={() => { if (location.pathname === '/settings') onClose(); }}
          id="nav-btn-settings"
          aria-current={isActive('/settings') ? 'page' : undefined}
          className="sidebar-link"
        >
          <Settings className={`w-4 h-4 ${isActive('/settings') ? 'text-primary-ink' : 'text-muted'}`} />
          <span>Nastavení</span>
        </Link>

        <ThemeSwitcher compact />
        {(hasLoadErrors || isLoading) && (
          <div className="px-2.5 pt-2 pb-1 text-xs text-muted">
            <span className="flex items-center gap-1.5 text-muted">
              {hasLoadErrors ? <AlertCircle className="w-3.5 h-3.5 text-danger" aria-hidden="true" /> : <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {hasLoadErrors ? 'Některá data nejsou dostupná' : 'Načítání dat…'}
            </span>
          </div>
        )}
      </div>
    </aside>
    </>
  );
};
