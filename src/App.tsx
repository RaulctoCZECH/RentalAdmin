import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { DashboardView } from './components/views/DashboardView';
import { DevicesView } from './components/views/DevicesView';
import { CustomersView } from './components/views/CustomersView';
import { PaymentsView } from './components/views/PaymentsView';
import { BankImportView } from './components/views/BankImportView';
import { SettingsView } from './components/views/SettingsView';
import { ManualPairingModal } from './components/modals/ManualPairingModal';
import { ScheduleDetailModal } from './components/modals/ScheduleDetailModal';
import { TransactionDetailModal } from './components/modals/TransactionDetailModal';
import { GlobalReceiptModal } from './components/modals/GlobalReceiptModal';
import { LoginPage } from './components/views/LoginPage';
import { useState } from 'react';


import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useApp();
  
  if (toasts.length === 0) return null;
  
  return (
    <div className="fixed bottom-4 right-4 z-[9999] flex flex-col gap-2">
      {toasts.map((toast) => (
        <div 
          key={toast.id}
          className={`flex items-center gap-3 px-4 py-3 rounded shadow-lg border animate-in slide-in-from-right-8 fade-in duration-300 w-80 ${
            toast.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' :
            toast.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-900' :
            'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          {toast.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />}
          {toast.type === 'error' && <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />}
          {toast.type === 'info' && <Info className="w-5 h-5 text-blue-600 shrink-0" />}
          <div className="flex-1 text-sm font-medium leading-tight">{toast.message}</div>
          <button onClick={() => removeToast(toast.id)} className="shrink-0 p-1 rounded hover:bg-black/5">
            <X className="w-4 h-4 opacity-60" />
          </button>
        </div>
      ))}
    </div>
  );
};

const MainLayout: React.FC = () => {
  const { currentView, isLoading } = useApp();

  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-100">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full bg-slate-100 overflow-hidden font-sans text-slate-900 antialiased selection:bg-blue-600 selection:text-white">
      {/* Fixed Left Navigation Sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header */}
        <Header />

        {/* Dynamic Viewport Container */}
        <main className="flex-1 overflow-y-auto bg-slate-100/70">
          {currentView === 'dashboard' && <DashboardView />}
          {currentView === 'devices' && <DevicesView />}
          {currentView === 'customers' && <CustomersView />}
          {currentView === 'payments' && <PaymentsView />}
          {currentView === 'bank_import' && <BankImportView />}
          {currentView === 'settings' && <SettingsView />}
        </main>
      </div>

      {/* Global Interactive Modals */}
      <ManualPairingModal />
      <ScheduleDetailModal />
      <TransactionDetailModal />
      <GlobalReceiptModal />
      <ToastContainer />
    </div>
  );
};

const AuthWrapper: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  if (!isAuthenticated) {
    return <LoginPage onLogin={() => setIsAuthenticated(true)} />;
  }

  return (
    <AppProvider>
      <MainLayout />
    </AppProvider>
  );
};

export default function App() {
  return <AuthWrapper />;
}
