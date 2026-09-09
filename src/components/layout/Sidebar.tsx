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
    <aside className="w-56 bg-white text-slate-900 flex flex-col border-r border-slate-200 select-none shrink-0 h-screen sticky top-0">
      {/* Brand Header */}
      <div className="h-13 flex items-center gap-2.5 px-4 border-b border-slate-200 bg-white">
        <div className="w-6 h-6 rounded-md bg-blue-600 flex items-center justify-center text-white font-bold text-xs shadow-sm">
          <Layers className="w-3.5 h-3.5 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-slate-900 tracking-tight truncate leading-none">
            Správa pronájmů
          </div>
          <div className="text-[10px] text-slate-500 font-mono mt-0.5">Interní systém</div>
        </div>
      </div>

      {/* Nav Menu */}
      <nav className="flex-1 py-3 px-2 space-y-0.5 overflow-y-auto">
        <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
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
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-blue-50 text-blue-700 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-600' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </div>
              {item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-semibold ${
                    item.badgeType === 'rose'
                      ? 'bg-rose-100 text-rose-700 border border-rose-200'
                      : 'bg-amber-100 text-amber-800 border border-amber-200'
                  }`}
                >
                  {item.badge}
                </span>
              )}
              {item.id === 'dashboard' && summary.overdueCount > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shadow-[0_0_4px_rgba(244,63,94,0.5)]"></span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom section: Settings & System Status */}
      <div className="p-2 border-t border-slate-200 bg-white space-y-0.5">
        <button
          id="nav-btn-settings"
          onClick={() => handleNavClick('settings')}
          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
            currentView === 'settings'
              ? 'bg-blue-50 text-blue-700 font-semibold'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <Settings className={`w-4 h-4 ${currentView === 'settings' ? 'text-blue-600' : 'text-slate-500'}`} />
          <span>Nastavení</span>
        </button>

        <div className="px-2.5 pt-2 pb-1 text-[10px] text-slate-500">
          {currentUser?.role === 'admin' ? (
            <span className="flex items-center gap-1.5 text-slate-500">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_4px_rgba(16,185,129,0.4)]"></span>
              Backend API: Připojeno
            </span>
          ) : (
            <span className="text-slate-500 tracking-wider">v1.0.4-rc</span>
          )}
        </div>
      </div>
    </aside>
  );
};
