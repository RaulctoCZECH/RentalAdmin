import { LoadingState, ErrorState } from './components/ui/AsyncState';
import React, { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginView } from './components/views/LoginView';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { TopProgressBar } from './components/ui/TopProgressBar';

const DashboardView = lazy(() => import('./components/views/DashboardView').then((module) => ({ default: module.DashboardView })));
const DevicesView = lazy(() => import('./components/views/DevicesView').then((module) => ({ default: module.DevicesView })));
const CustomersView = lazy(() => import('./components/views/CustomersView').then((module) => ({ default: module.CustomersView })));
const PaymentsView = lazy(() => import('./components/views/PaymentsView').then((module) => ({ default: module.PaymentsView })));
const BankImportView = lazy(() => import('./components/views/BankImportView').then((module) => ({ default: module.BankImportView })));
const SettingsView = lazy(() => import('./components/views/SettingsView').then((module) => ({ default: module.SettingsView })));

const ManualPairingModal = lazy(() => import('./components/modals/ManualPairingModal').then((module) => ({ default: module.ManualPairingModal })));
const ScheduleDetailModal = lazy(() => import('./components/modals/ScheduleDetailModal').then((module) => ({ default: module.ScheduleDetailModal })));
const GlobalReceiptModal = lazy(() => import('./components/modals/GlobalReceiptModal').then((module) => ({ default: module.GlobalReceiptModal })));
const TransactionDetailModal = lazy(() => import('./components/modals/TransactionDetailModal').then((module) => ({ default: module.TransactionDetailModal })));

const ViewFallback = LoadingState;

const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useApp();
  
  if (toasts.length === 0) return null;
  
  return (
    <div aria-live="polite" aria-atomic="false" className="fixed bottom-6 right-6 z-50 flex flex-col gap-2.5">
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

const MainLayout: React.FC = () => {
  const {
    isLoading, loadError, retryLoad,
    globalReceiptData,
    pairingTransaction,
    selectedScheduleId,
    selectedTransactionId,
  } = useApp();

  return (
    <div className="flex h-screen w-full bg-slate-50 overflow-hidden font-sans text-slate-900 antialiased selection:bg-primary selection:text-white">
      <TopProgressBar />
      <Sidebar />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header />

        <main className="flex-1 overflow-y-auto bg-transparent">
          {loadError ? <ErrorState message={loadError} onRetry={retryLoad} /> : isLoading ? <LoadingState /> : <Suspense fallback={<ViewFallback />}>
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<DashboardView />} />
              <Route path="/devices" element={<DevicesView />} />
              <Route path="/devices/:deviceId" element={<DevicesView />} />
              {/* /customers lists all customers; /customers/:id shows detail – both handled inside CustomersView via useParams */}
              <Route path="/customers" element={<CustomersView />} />
              <Route path="/customers/:customerId" element={<CustomersView />} />
              <Route path="/payments" element={<PaymentsView />} />
              <Route path="/import" element={<BankImportView />} />
              <Route path="/settings" element={<SettingsView />} />
              {/* Fallback: redirect unknown paths to dashboard */}
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>}
        </main>
      </div>

      <Suspense fallback={null}>
        {pairingTransaction && <ManualPairingModal />}
        {selectedScheduleId && <ScheduleDetailModal />}
        {globalReceiptData && <GlobalReceiptModal />}
        {selectedTransactionId && <TransactionDetailModal />}
      </Suspense>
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


