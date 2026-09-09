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
import { GlobalReceiptModal } from './components/modals/GlobalReceiptModal';
import { TransactionDetailModal } from './components/modals/TransactionDetailModal';
import { LoginPage } from './components/views/LoginPage';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginView } from './components/views/LoginView';
import { useState } from 'react';


import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useApp();
  
  if (toasts.length === 0) return null;
  
  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2.5">
      {toasts.map((toast) => (
        <div 
          key={toast.id}
          className={`flex items-start gap-3 p-4 shadow-lg w-80 translate-x-0 opacity-100 transition-all duration-300 ease-out ${
            toast.type === 'success' ? 'bg-white border border-emerald-200 text-slate-800 rounded-xl' :
            toast.type === 'error' ? 'bg-slate-900/95 border border-rose-500/30 rounded-lg' :
            'bg-slate-900/95 border border-blue-500/30 rounded-lg'
          }`}
        >
          <div className="shrink-0 mt-0.5">
            {toast.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-500" />}
            {toast.type === 'error' && <AlertCircle className="w-5 h-5 text-rose-400" />}
            {toast.type === 'info' && <Info className="w-5 h-5 text-blue-400" />}
          </div>
          <div className={`flex-1 text-sm font-medium leading-tight ${toast.type === 'success' ? 'text-slate-800' : 'text-white'}`}>
            {toast.message}
          </div>
          <button 
            onClick={() => removeToast(toast.id)} 
            className={`shrink-0 p-1 -mr-1 -mt-1 rounded-md transition-colors ${toast.type === 'success' ? 'text-slate-400 hover:text-slate-600 hover:bg-slate-100' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};

import { TopProgressBar } from './components/ui/TopProgressBar';

const MainLayout: React.FC = () => {
  const { currentView } = useApp();

  return (
    <div className="flex h-screen w-full bg-slate-50 overflow-hidden font-sans text-slate-900 antialiased selection:bg-blue-600 selection:text-white">
      <TopProgressBar />
      {/* Fixed Left Navigation Sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header */}
        <Header />

        {/* Dynamic Viewport Container */}
        <main className="flex-1 overflow-y-auto bg-transparent">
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
      <GlobalReceiptModal />
      <TransactionDetailModal />
      <ToastContainer />
    </div>
  );
};

const AuthWrapper: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-900">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  return (
    <AppProvider>
      <MainLayout />
    </AppProvider>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <AuthWrapper />
    </AuthProvider>
  );
}
