import type { Permission } from '../server/src/shared/access';
import { ThemeProvider } from './context/ThemeContext';
import { LoadingState, ErrorState } from './components/ui/AsyncState';
import React, { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { useFocusTrap } from './hooks/useDismiss';
import { Routes, Route, Navigate, Link, useLocation, useNavigate } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { WorkspaceScroll } from './components/layout/WorkspaceScroll';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { AuthProvider, useAuth, useCan } from './context/AuthContext';
import { LoginView } from './components/views/LoginView';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { TopProgressBar } from './components/ui/TopProgressBar';
import { ViewErrorBoundary } from './components/common/AppErrorBoundary';

const MonthlySchedulesView = lazy(() => import('./components/views/MonthlySchedulesView'));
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

function RequirePermission({ permission, children }: {permission: Permission; children: React.ReactNode}) {
  const can = useCan();
  return can(permission) ? children : <div className="workspace-page"><section className="panel p-6 space-y-2">
    <h2 className="page-title">K této části nemáte oprávnění</h2>
    <Link className="record-action" to="/settings">Přejít do Nastavení</Link>
  </section></div>;
}

const ViewFallback = LoadingState;

const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useApp();
  
  if (toasts.length === 0) return null;
  
  return (
    <div aria-live="polite" aria-atomic="false" className="fixed top-14 left-3 right-3 sm:left-auto sm:top-auto sm:bottom-20 sm:right-6 z-[110] flex flex-col items-end gap-2.5 pointer-events-none">
      {toasts.map((toast) => (
        <div 
          key={toast.id}
          className={`pointer-events-auto toast-enter flex items-start gap-3 p-4 shadow-lg w-full sm:w-80 max-w-full sm:max-w-[calc(100vw_-_3rem)] transition-colors duration-300 ease-out ${
            toast.type === 'success' ? 'bg-surface border border-success-border text-ink rounded-xl' :
            toast.type === 'error' ? 'bg-slate-900 border border-rose-400/40 text-slate-50 rounded-lg' :
            'bg-slate-900 border border-blue-400/40 text-slate-50 rounded-lg'
          }`}
        >
          <div className="shrink-0 mt-0.5">
            {toast.type === 'success' && <CheckCircle2 className="w-5 h-5 text-success" />}
            {toast.type === 'error' && <AlertCircle className="w-5 h-5 text-rose-300" />}
            {toast.type === 'info' && <Info className="w-5 h-5 text-blue-300" />}
          </div>
          <div className={`flex-1 text-sm font-medium leading-tight ${toast.type === 'success' ? 'text-ink' : 'text-slate-50'}`}>
            {toast.message}
          </div>
          <button 
            aria-label="Zavřít oznámení"
            onClick={() => removeToast(toast.id)} 
            className={`shrink-0 p-1 -mr-1 -mt-1 rounded-md transition-colors ${toast.type === 'success' ? 'text-muted hover:text-ink-secondary hover:bg-surface-raised' : 'text-slate-300 hover:text-white hover:bg-slate-800'}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};

const MainLayout: React.FC = () => {
  const can = useCan();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const close = () => { if (query.matches) setMenuOpen(false); };
    query.addEventListener('change', close);
    return () => query.removeEventListener('change', close);
  }, []);
  const {
    isLoading, loadError, retryLoad,
    globalReceiptData,
    pairingTransaction,
    selectedScheduleId,
    selectedTransactionId,
  } = useApp();

  return (
    <div className="app-shell flex h-dvh w-full overflow-hidden font-sans text-ink antialiased">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[120] focus:bg-surface focus:p-3 focus:rounded">Přejít k hlavnímu obsahu</a>
      <TopProgressBar />
      <Sidebar isOpen={menuOpen} onClose={() => setMenuOpen(false)} />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header menuOpen={menuOpen} onMenuClick={() => setMenuOpen(true)} />

        <main id="main-content" tabIndex={-1} className="workspace-main flex-1 overflow-y-auto bg-transparent">
          {loadError ? <ErrorState message={loadError} onRetry={retryLoad} /> : isLoading ? <LoadingState /> : (
            <ViewErrorBoundary
              resetKey={`${location.pathname}${location.search}`}
              onNavigateDashboard={() => navigate('/dashboard')}
            >
              <Suspense fallback={<ViewFallback />}>
                <WorkspaceScroll>
                <div key={location.pathname} className="route-stage">
                  <Routes>
                    <Route path="/" element={<Navigate to={can('overview') ? "/dashboard" : can('payments.read') ? "/payments" : "/settings"} replace />} />
                    <Route path="/login" element={<Navigate to={can('overview') ? "/dashboard" : can('payments.read') ? "/payments" : "/settings"} replace />} />
                    <Route path="/dashboard" element={<RequirePermission permission="overview"><DashboardView /></RequirePermission>} />
                    <Route path="/dashboard/schedules" element={<RequirePermission permission="schedules.read"><MonthlySchedulesView /></RequirePermission>} />
                    <Route path="/devices" element={<RequirePermission permission="devices.read"><DevicesView /></RequirePermission>} />
                    <Route path="/devices/:deviceId" element={<RequirePermission permission="devices.read"><DevicesView /></RequirePermission>} />
                    {/* /customers lists all customers; /customers/:id shows detail – both handled inside CustomersView via useParams */}
                    <Route path="/customers" element={<RequirePermission permission="customers.read"><CustomersView /></RequirePermission>} />
                    <Route path="/customers/:customerId" element={<RequirePermission permission="customers.read"><CustomersView /></RequirePermission>} />
                    <Route path="/payments" element={<RequirePermission permission="payments.read"><PaymentsView /></RequirePermission>} />
                    <Route path="/import" element={<RequirePermission permission="gpc.preview"><BankImportView /></RequirePermission>} />
                    <Route path="/settings" element={<SettingsView />} />
                    {/* Preserve the unknown URL and offer an explicit way back. */}
                    <Route path="*" element={
                      <div className="workspace-page items-center justify-center py-12">
                        <section className="panel w-full max-w-lg p-6 space-y-3">
                          <h2 className="text-lg font-semibold text-ink">Stránka nebyla nalezena</h2>
                          <p className="text-sm text-ink-secondary">Zkontrolujte adresu v prohlížeči nebo se vraťte na hlavní přehled.</p>
                          <div className="pt-1">
                            <Link className="page-action inline-flex" to="/dashboard">Otevřít přehled</Link>
                          </div>
                        </section>
                      </div>
                    } />
                  </Routes>
                </div>
                </WorkspaceScroll>
              </Suspense>
            </ViewErrorBoundary>
          )}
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

const ReauthenticationOverlay: React.FC = () => {
  const ref = useRef<HTMLDivElement>(null);
  const { logout } = useAuth();
  useFocusTrap(ref, true);
  return <div ref={ref} data-reauth-dialog role="dialog" aria-modal="true" aria-label="Obnovení přihlášení" className="fixed inset-0 z-[200] overflow-y-auto bg-surface-subtle">
    <p role="alert" className="p-3 text-center bg-warning-soft text-warning">Relace vypršela nebo se změnil přístup k účtu. Přihlaste se znovu a před potvrzením zkontrolujte aktuální údaje.</p>
    <LoginView />
    <button type="button" className="block mx-auto p-3 text-danger underline" onClick={()=>void logout().catch(()=>{})}>Odhlásit a zahodit rozepsanou práci</button>
  </div>;
};

const AuthWrapper: React.FC = () => {
  const { user, loading, reauthenticationRequired } = useAuth();

  if (loading) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-contrast" role="status" aria-label="Ověřování přihlášení" aria-busy="true">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" aria-hidden="true"></div>
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  return (
    <AppProvider key={user.id + (user.roleId ?? user.role) + (user.permissions ?? []).join(',')}>
      <div inert={reauthenticationRequired}><MainLayout /></div>
      {reauthenticationRequired && <ReauthenticationOverlay />}
    </AppProvider>
  );
};

export default function App() {
  return (
    <ThemeProvider><AuthProvider>
      <AuthWrapper />
    </AuthProvider></ThemeProvider>
  );
}


