import React from 'react';
import {
  LayoutDashboard,
  HardDrive,
  Users,
  CalendarDays,
  CreditCard,
  FileSpreadsheet,
  Settings,
  Layers,
  AlertCircle
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { NavigationView } from '../../types';

export const Sidebar: React.FC = () => {
  const {
    currentView,
    setCurrentView,
    setSelectedDeviceId,
    setSelectedCustomerId,
    setSelectedScheduleId,
    setSelectedTransactionId,
    getPeriodSummary,
    selectedPeriod,
    currentUser
  } = useApp();

  const summary = getPeriodSummary(selectedPeriod);

  const navItems: { id: NavigationView; label: string; icon: React.FC<{ className?: string }>; badge?: number; badgeType?: 'rose' | 'amber' }[] = [
    {
      id: 'dashboard',
      label: 'Přehled',
      icon: LayoutDashboard,
    },
    {
      id: 'devices',
      label: 'Zařízení',
      icon: HardDrive,
    },
    {
      id: 'customers',
      label: 'Zákazníci',
      icon: Users,
    },
    {
      id: 'payments',
      label: 'Platby',
      icon: CreditCard,
      badge: summary.unassignedTransactionsCount > 0 ? summary.unassignedTransactionsCount : undefined,
      badgeType: 'amber',
    },
    {
      id: 'bank_import',
      label: 'Import banky',
      icon: FileSpreadsheet,
    },
  ];

  const handleNavClick = (viewId: NavigationView) => {
    setSelectedDeviceId(null);
    setSelectedCustomerId(null);
    setSelectedScheduleId(null);
    setSelectedTransactionId(null);
    setCurrentView(viewId);
  };

  return (
    <aside className="w-56 bg-slate-950 text-slate-300 flex flex-col border-r border-slate-800/80 select-none shrink-0 h-screen sticky top-0">
      {/* Brand Header */}
      <div className="h-13 flex items-center gap-2.5 px-4 border-b border-slate-800/80 bg-slate-950">
        <div className="w-6 h-6 rounded-sm bg-blue-600 flex items-center justify-center text-white font-bold text-xs">
          <Layers className="w-3.5 h-3.5 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-white tracking-tight truncate leading-none">
            Správa pronájmů
          </div>
          <div className="text-[10px] text-slate-500 font-mono mt-0.5">Interní systém</div>
        </div>
      </div>

      {/* Nav Menu */}
      <nav className="flex-1 py-3 px-2 space-y-0.5 overflow-y-auto">
        <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
          Navigace
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentView === item.id;
          return (
            <button
              key={item.id}
              id={`nav-btn-${item.id}`}
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-slate-800 text-white font-semibold shadow-2xs'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-400' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </div>
              {item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-sm font-mono font-semibold ${
                    item.badgeType === 'rose'
                      ? 'bg-rose-950/80 text-rose-300 border border-rose-800/60'
                      : 'bg-amber-950/80 text-amber-300 border border-amber-800/60'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Compact Alert Pill in Sidebar if overdue */}
      {summary.overdueCount > 0 && (
        <div className="mx-2 mb-2 p-2 rounded-sm bg-rose-950/30 border border-rose-900/40 text-rose-300 text-[11px]">
          <div className="flex items-center gap-1.5 font-medium text-rose-300">
            <AlertCircle className="w-3 h-3 text-rose-400 shrink-0" />
            <span>{summary.overdueCount} po splatnosti</span>
          </div>
        </div>
      )}

      {/* Bottom section: Settings & System Status */}
      <div className="p-2 border-t border-slate-800/80 bg-slate-950 space-y-0.5">
        <button
          id="nav-btn-settings"
          onClick={() => handleNavClick('settings')}
          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors ${
            currentView === 'settings'
              ? 'bg-slate-800 text-white font-semibold'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <Settings className="w-4 h-4 text-slate-500" />
          <span>Nastavení</span>
        </button>

        <div className="px-2.5 pt-2 pb-1 text-[10px] text-slate-500">
          {currentUser?.role === 'admin' ? (
            <span className="flex items-center gap-1.5 text-slate-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/70 shadow-[0_0_4px_rgba(16,185,129,0.4)]"></span>
              Backend API: Připojeno
            </span>
          ) : (
            <span className="text-slate-600 tracking-wider">v1.0.4-rc</span>
          )}
        </div>
      </div>
    </aside>
  );
};
