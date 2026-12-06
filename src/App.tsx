import type { Permission } from '../server/src/shared/access';
import { ThemeProvider } from './context/ThemeContext';
import { LoadingState, ErrorState, NotFoundState } from './components/ui/AsyncState';
import React, { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap } from './hooks/useDismiss';
import { Routes, Route, Navigate, Link, useLocation, useNavigate } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { WorkspaceDrawerLayer } from './components/modals/WorkspaceDrawerLayer';
import { WorkspaceScroll } from './components/layout/WorkspaceScroll';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { AuthProvider, useAuth, useCan } from './context/AuthContext';
import { LoginView } from './components/views/LoginView';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { Spinner } from './components/ui/Spinner';
import { TopProgressBar } from './components/ui/TopProgressBar';
import { ViewErrorBoundary } from './components/common/AppErrorBoundary';
import { getDefaultRoute } from './utils/navigation';
import { clearAllDirtyForms } from './hooks/dirtyRegistry';

const MonthlySchedulesView = lazy(() => import('./components/views/MonthlySchedulesView'));
const DashboardView = lazy(() => import('./components/views/DashboardView').then((module) => ({ default: module.DashboardView })));
const DevicesView = lazy(() => import('./components/views/DevicesView').then((module) => ({ default: module.DevicesView })));
const CustomersView = lazy(() => import('./components/views/CustomersView').then((module) => ({ default: module.CustomersView })));
const PaymentsView = lazy(() => import('./components/views/PaymentsView').then((module) => ({ default: module.PaymentsView })));
const BankImportView = lazy(() => import('./components/views/BankImportView').then((module) => ({ default: module.BankImportView })));
const SettingsView = lazy(() => import('./components/views/SettingsView').then((module) => ({ default: module.SettingsView })));
const GoogleDriveCallbackView = lazy(() => import('./components/views/BackupDeliverySettings').then((module) => ({ default: module.GoogleDriveCallbackView })));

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

function ViewFallback() {
  const { isLoading } = useApp();
  return isLoading ? null : <TopProgressBar label="Načítání pohledu…" />;
}

const TOAST_DURATION_MS = 5000;

const ToastItem: React.FC<{
  toast: ReturnType<typeof useApp>['toasts'][number];
  onRemove: (id: string) => void;
}> = ({ toast, onRemove }) => {
  const Icon = toast.type === 'success' ? CheckCircle2 : toast.type === 'error' ? AlertCircle : Info;
  const tone = toast.type === 'success' ? 'border-success-border text-success' : toast.type === 'error' ? 'border-danger-border text-danger' : 'border-info-border text-info';
  const toastRef = useRef<HTMLDivElement>(null);
  const exiting = useRef(false);
  const closeToast = () => {
    if (exiting.current) return;
    exiting.current = true;
    const node = toastRef.current;
    if (!node || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onRemove(toast.id);
      return;
    }
    node.inert = true;
    const animation = node.animate([
      { opacity: getComputedStyle(node).opacity, transform: getComputedStyle(node).transform },
      { opacity: 0, transform: 'translateY(6px)' },
    ], { duration: 120, easing: 'ease-in', fill: 'forwards' });
    void animation.finished.then(() => onRemove(toast.id), () => {});
  };
  const remainingRef = useRef(TOAST_DURATION_MS);
  const startedAtRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const hoveringRef = useRef(false);
  const focusingRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const startTimer = () => {
    if (toast.type === 'error' || pausedRef.current) return;
    clearTimer();
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      closeToast();
    }, Math.max(0, remainingRef.current));
  };

  const syncPause = () => {
    if (toast.type === 'error') return;
    const shouldPause = hoveringRef.current || focusingRef.current;
    if (shouldPause && !pausedRef.current) {
      pausedRef.current = true;
      if (startedAtRef.current !== null) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
        startedAtRef.current = null;
      }
      clearTimer();
    } else if (!shouldPause && pausedRef.current) {
      pausedRef.current = false;
      startTimer();
    }
  };

  useEffect(() => {
    if (toast.type === 'error') return;
    startTimer();
    return () => {
      clearTimer();
    };
  }, [toast.id, toast.type, onRemove]);

  return (
    <div
      ref={toastRef}
      onMouseEnter={() => { hoveringRef.current = true; syncPause(); }}
      onMouseLeave={() => { hoveringRef.current = false; syncPause(); }}
      onFocus={() => { focusingRef.current = true; syncPause(); }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          focusingRef.current = false;
          syncPause();
        }
      }}
      className={`toast-enter pointer-events-auto flex w-80 max-w-full items-start gap-3 rounded-lg border bg-surface p-4 shadow-lg ${tone}`}
    >
      <Icon className="size-5 shrink-0" aria-hidden="true" />
      <p role={toast.type === 'error' ? 'alert' : 'status'} className="min-w-0 flex-1 text-sm font-medium leading-tight text-ink [overflow-wrap:anywhere]">{toast.message}</p>
      <button type="button" aria-label="Zavřít oznámení" onClick={closeToast} className="shrink-0 size-11 sm:size-7 inline-flex items-center justify-center rounded-md text-muted hover:bg-surface-raised hover:text-ink -my-1.5 -mr-1.5 sm:my-0 sm:mr-0">
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
};

const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useApp();

  return (
    <div aria-live="polite" aria-atomic="false" className="fixed bottom-4 left-3 right-3 sm:left-auto sm:bottom-20 sm:right-6 z-[110] print:hidden no-print flex flex-col items-end gap-2.5 pointer-events-none">
      {toasts.map(toast => <ToastItem key={toast.id} toast={toast} onRemove={removeToast} />)}
    </div>
  );
};

const MainLayout: React.FC = () => {
  const can = useCan();
  const defaultRoute = getDefaultRoute(can);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuCloseReasonRef = useRef<'dismiss' | 'navigate'>('dismiss');
  const prevMenuOpenRef = useRef(false);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    menuCloseReasonRef.current = 'navigate';
    setMenuOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    if (prevMenuOpenRef.current && !menuOpen && menuCloseReasonRef.current === 'navigate') {
      requestAnimationFrame(() => {
        document.getElementById('main-content')?.focus({ preventScroll: true });
      });
    }
    prevMenuOpenRef.current = menuOpen;
  }, [menuOpen]);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const close = () => {
      if (query.matches) {
        menuCloseReasonRef.current = 'dismiss';
        setMenuOpen(false);
      }
    };
    query.addEventListener('change', close);
    return () => query.removeEventListener('change', close);
  }, []);
  const {
    isLoading, loadErrors, retryLoad,
    globalReceiptData,
    pairingTransaction,
    selectedScheduleId,
    selectedTransactionId,
  } = useApp();

  const root = location.pathname.split('/')[1];
  const isOrgSettings = root === 'settings' && new URLSearchParams(location.search).get('tab') === 'general';
  const displayAppData = ['dashboard', 'devices', 'customers', 'payments', 'import'].includes(root);
  const hasDataError = isOrgSettings ? loadErrors.includes('settings') || loadErrors.includes('application')
    : displayAppData && loadErrors.some(source => source !== 'settings' && (root !== 'import' || source === 'payments' || source === 'application'));

  return (
    <div className="app-shell flex h-dvh w-full overflow-hidden font-sans text-ink antialiased">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[120] focus:bg-surface focus:p-3 focus:rounded">Přejít k hlavnímu obsahu</a>
      {isLoading && <TopProgressBar />}
      <Sidebar
        isOpen={menuOpen}
        onClose={() => {
          menuCloseReasonRef.current = 'dismiss';
          setMenuOpen(false);
        }}
        returnFocusRef={menuButtonRef}
        shouldRestoreFocus={() => menuCloseReasonRef.current === 'dismiss'}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden" inert={menuOpen}>
        <Header
          menuOpen={menuOpen}
          menuButtonRef={menuButtonRef}
          onMenuClick={() => {
            menuCloseReasonRef.current = 'dismiss';
            setMenuOpen(true);
          }}
        />

        <main id="main-content" tabIndex={-1} className="workspace-main flex-1 overflow-y-auto bg-transparent">
          {hasDataError && <ErrorState message="Některá data se nepodařilo načíst." onRetry={retryLoad} />}
          <WorkspaceScroll>
          {hasDataError && !isOrgSettings ? null : (
            <ViewErrorBoundary
              resetKey={`${location.pathname}${location.search}`}
              onNavigateDashboard={() => navigate(defaultRoute)}
            >
              <Suspense fallback={<ViewFallback />}>
                <div key={location.pathname} className="route-stage">
                  <Routes>
                    <Route path="/" element={<Navigate to={defaultRoute} replace />} />
                    <Route path="/login" element={<Navigate to={defaultRoute} replace />} />
                    <Route path="/dashboard" element={<RequirePermission permission="overview"><DashboardView /></RequirePermission>} />
                    <Route path="/dashboard/schedules" element={<RequirePermission permission="schedules.read"><MonthlySchedulesView /></RequirePermission>} />
                    <Route path="/devices" element={<RequirePermission permission="devices.read"><DevicesView key="device-list" /></RequirePermission>} />
                    <Route path="/devices/:deviceId" element={<RequirePermission permission="devices.read"><DevicesView key={location.pathname} /></RequirePermission>} />
                    {/* /customers lists all customers; /customers/:id shows detail – both handled inside CustomersView via useParams */}
                    <Route path="/customers" element={<RequirePermission permission="customers.read"><CustomersView key="customer-list" /></RequirePermission>} />
                    <Route path="/customers/:customerId" element={<RequirePermission permission="customers.read"><CustomersView key={location.pathname} /></RequirePermission>} />
                    <Route path="/payments" element={<RequirePermission permission="payments.read"><PaymentsView /></RequirePermission>} />
                    <Route path="/import" element={<RequirePermission permission="gpc.preview">{isLoading ? <LoadingState /> : <BankImportView />}</RequirePermission>} />
                    <Route path="/settings" element={<SettingsView />} />
                    <Route path="/settings/backup-google-callback" element={<GoogleDriveCallbackView />} />
                    {/* Preserve the unknown URL and offer an explicit way back. */}
                    <Route path="*" element={
                      <NotFoundState
                        title="Stránka nebyla nalezena"
                        description="Zkontrolujte adresu v prohlížeči nebo se vraťte na hlavní přehled."
                        backTo={defaultRoute}
                        backLabel={defaultRoute === '/dashboard' ? 'Otevřít přehled' : 'Přejít na úvodní stránku'}
                      />
                    } />
                  </Routes>
                </div>
              </Suspense>
            </ViewErrorBoundary>
          )}
          </WorkspaceScroll>
        </main>
      </div>

      {(pairingTransaction || selectedScheduleId || selectedTransactionId) && (
        <WorkspaceDrawerLayer>
          <Suspense fallback={<TopProgressBar label="Otevírání dialogu…" />}>
            {pairingTransaction && <ManualPairingModal />}
            {selectedScheduleId && <ScheduleDetailModal />}
            {selectedTransactionId && <TransactionDetailModal />}
          </Suspense>
        </WorkspaceDrawerLayer>
      )}
      <Suspense fallback={<TopProgressBar label="Otevírání dokladu…" />}>
        {globalReceiptData && <GlobalReceiptModal />}
      </Suspense>
      <ToastContainer />
    </div>
  );
};

const ReauthenticationOverlay: React.FC = () => {
  const ref = useRef<HTMLDivElement>(null);
  const { logout } = useAuth();
  const navigate = useNavigate();
  useFocusTrap(ref, true);
  useEffect(() => {
    const el = ref.current;
    const previousInert = new Map<HTMLElement, boolean>();
    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (el && (child === el || child.contains(el))) continue;
      previousInert.set(child, child.inert);
      child.inert = true;
    }
    return () => {
      for (const [child, wasInert] of previousInert) {
        child.inert = wasInert;
      }
    };
  }, []);
  return createPortal(
    <div ref={ref} data-reauth-dialog role="dialog" aria-modal="true" aria-label="Obnovení přihlášení" className="fixed inset-0 z-[200] overflow-y-auto bg-surface-subtle">
      <LoginView
        mode="reauth"
        banner={
          <p role="alert" className="p-3 rounded-control border border-warning-border bg-warning-soft text-warning text-sm leading-relaxed">
            Relace vypršela nebo se změnil přístup k účtu. Přihlaste se znovu a před potvrzením zkontrolujte aktuální údaje.
          </p>
        }
        footer={
          <button
            type="button"
            className="w-full py-2.5 text-sm text-danger underline whitespace-normal text-center min-h-11"
            onClick={() => void (async () => {
              clearAllDirtyForms();
              await logout().catch(() => {});
              navigate('/login', { replace: true });
            })()}
          >
            Odhlásit a zahodit rozepsanou práci
          </button>
        }
      />
    </div>,
    document.body,
  );
};

const AuthWrapper: React.FC = () => {
  const { user, loading, reauthenticationRequired } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const handleSwitch = () => navigate('/', { replace: true });
    const handleLogout = () => {
      if (location.pathname !== '/login') {
        navigate('/login', { replace: true });
      }
    };
    window.addEventListener('rental:user-switched', handleSwitch);
    window.addEventListener('rental:logout', handleLogout);
    return () => {
      window.removeEventListener('rental:user-switched', handleSwitch);
      window.removeEventListener('rental:logout', handleLogout);
    };
  }, [navigate, location.pathname]);

  if (loading) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-canvas" role="status" aria-label="Ověřování přihlášení" aria-busy="true">
        <Spinner className="size-8 text-primary" />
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


