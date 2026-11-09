import React from 'react';
import { useRef } from 'react';
import { useFocusTrap, useOnEscape } from '../../hooks/useDismiss';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  HardDrive,
  Users,
  CreditCard,
  FileSpreadsheet,
  Settings,
  Layers
} from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const Sidebar: React.FC<{ isOpen?: boolean; onClose?: () => void }> = ({ isOpen = false, onClose = () => {} }) => {
  const sidebarRef = useRef<HTMLElement>(null);
  useFocusTrap(sidebarRef, isOpen);
  useOnEscape(onClose, isOpen);
  const {
    getPeriodSummary,
    selectedPeriod,
    currentUser,
    loadError,
    isLoading,
  } = useApp();

  const location = useLocation();
  const summary = getPeriodSummary(selectedPeriod);

  const navItems: { path: string; label: string; icon: React.FC<{ className?: string }>; badge?: number; badgeType?: 'rose' | 'amber' }[] = [
    {
      path: '/dashboard',
      label: 'Přehled',
      icon: LayoutDashboard,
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
      badge: summary.unassignedTransactionsCount > 0 ? summary.unassignedTransactionsCount : undefined,
      badgeType: 'amber',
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
    {isOpen && <button type="button" aria-label="Zavřít hlavní navigaci" onClick={onClose} className="fixed inset-0 bg-slate-900/50 z-40 lg:hidden" />}
    <aside ref={sidebarRef} id="app-sidebar" aria-label="Hlavní navigace" role={isOpen ? 'dialog' : undefined} aria-modal={isOpen || undefined} className={`w-56 bg-white text-slate-900 flex-col border-r border-slate-200 select-none shrink-0 h-dvh fixed inset-y-0 left-0 z-50 transition-transform lg:sticky lg:top-0 lg:translate-x-0 ${isOpen ? 'flex translate-x-0' : 'hidden -translate-x-full'} lg:flex`}>
      {/* Brand Header */}
      <div className="h-13 flex items-center gap-2.5 px-4 border-b border-slate-200 bg-white">
        <div className="w-6 h-6 rounded-md bg-primary flex items-center justify-center text-white font-bold text-xs shadow-sm">
          <Layers className="w-3.5 h-3.5 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-slate-900 tracking-tight truncate leading-none">
            Správa pronájmů
          </div>
          <div className="text-xs text-slate-500 font-mono mt-0.5">Interní systém</div>
        </div>
      </div>

      {/* Nav Menu */}
      <nav className="flex-1 py-3 px-2 space-y-0.5 overflow-y-auto">
        <div className="px-2.5 py-1 text-xs font-semibold tracking-wider text-slate-400 uppercase">
          Navigace
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.path);
          return (
            <Link
              key={item.path}
              to={item.path}
              onClick={onClose}
              id={`nav-btn-${item.path.replace('/', '')}`}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                active
                  ? 'bg-blue-50 text-blue-700 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-primary' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </div>
              {item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`text-xs px-1.5 py-0.2 rounded-full font-mono font-semibold ${
                    item.badgeType === 'rose'
                      ? 'bg-rose-100 text-rose-700 border border-rose-200'
                      : 'bg-amber-100 text-amber-800 border border-amber-200'
                  }`}
                >
                  {item.badge}
                </span>
              )}
              {item.path === '/dashboard' && summary.overdueCount > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shadow-sm"></span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Bottom section: Settings & System Status */}
      <div className="p-2 border-t border-slate-200 bg-white space-y-0.5">
        <Link
          to="/settings"
          onClick={onClose}
          id="nav-btn-settings"
          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
            isActive('/settings')
              ? 'bg-blue-50 text-blue-700 font-semibold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <Settings className={`w-4 h-4 ${isActive('/settings') ? 'text-primary' : 'text-slate-500'}`} />
          <span>Nastavení</span>
        </Link>

        <div className="px-2.5 pt-2 pb-1 text-xs text-slate-500">
          {currentUser?.role === 'admin' ? (
            <span className="flex items-center gap-1.5 text-slate-500">
              <span className={`w-1.5 h-1.5 rounded-full ${loadError ? 'bg-destructive' : isLoading ? 'bg-amber-500' : 'bg-emerald-500'}`} />
              {loadError ? 'Data nejsou dostupná' : isLoading ? 'Načítání dat…' : 'Data jsou načtena'}
            </span>
          ) : (
            <span className="text-slate-500 tracking-wider">v1.0.4-rc</span>
          )}
        </div>
      </div>
    </aside>
    </>
  );
};
