import { TopProgressBar } from '../ui/TopProgressBar';
import { SelectField } from '../ui/SelectField';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Copy,
  KeyRound,
  Lock,
  MinusCircle,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  api,
  ApiError,
  type AccessAccount,
  type AccessDirectory,
  type AccessRole,
  type ActivateAccessAccountResponse,
  type AuditCategory,
  type AuditFeedResponse,
  type AuditResolvedTarget,
  type AuditSubjectPart,
  type AuditTargetKind,
  type CreateAccessAccountResponse,
  type OneTimePasswordResult,
  type ReadableAuditEvent,
  type ResetAccessPasswordResponse,
} from '../../api/client';
import {
  accessGroups,
  defaultUserPermissions,
  dependentPermissionsFor,
  diffPermissions,
  disableWithDependents,
  enableWithPrerequisites,
  isDelegablePermission,
  permissionLabel,
  samePermissions,
  type Permission,
} from '../../../server/src/shared/access';
import { useAuth, useCan } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { hasPaymentDetail } from '../../utils/paymentPresentation';
import { czechCount } from '../../utils/formatters';
import { getErrorMessage } from '../../utils/errors';
import { matchesSearch } from '../../utils/search';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { FilterSelect } from '../ui/FilterSelect';
import { EmptyState, ErrorState, LoadingState } from '../ui/AsyncState';
import { useConfirmation, unsavedChangesConfirmation } from '../common/ConfirmDialog';
import { WorkspaceTableSearch, WorkspaceTableToolbar } from '../common/WorkspaceTableToolbar';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import { useFocusTrap, useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { useSettingsDraftGuard } from './useSettingsDraftGuard';
import '../modals/modal-workspace.css';
import './access-settings.css';

const LEFT_GROUP_NAMES = new Set(['Přehled', 'Zákazníci', 'Zařízení', 'Pronájmy']);
const fieldClass = 'w-full rounded-control border border-field-border bg-surface text-ink px-3 py-1.5 form-control text-sm';

type SubView = 'accounts' | 'roles';

interface RoleDraft {
  id: string;
  name: string;
  builtIn?: boolean;
  editable?: boolean;
  isCustomized?: boolean;
  revision?: number;
  permissions: Permission[];
}

interface OneTimePasswordState extends OneTimePasswordResult {
  title: string;
  fullName: string;
  email: string;
  roleName: string;
  refreshWarning?: string;
}

function formatDateTimeCs(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('cs-CZ', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function roleToDraft(role: AccessRole): RoleDraft {
  return {
    id: role.id,
    name: role.name,
    builtIn: role.builtIn,
    editable: role.editable,
    isCustomized: role.isCustomized,
    revision: role.revision,
    permissions: [...role.permissions],
  };
}

function AccountStateBadge({ account }: { account: AccessAccount }) {
  if (account.state === 'active') {
    return (
      <Badge variant="success" className="access-inline-badge">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Aktivní</span>
      </Badge>
    );
  }
  if (account.state === 'pending_first_login') {
    return (
      <Badge variant="warning" className="access-inline-badge">
        <Clock3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Čeká na přihlášení</span>
      </Badge>
    );
  }
  if (account.state === 'expired_initial_password') {
    return (
      <Badge variant="danger" className="access-inline-badge">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Expirované heslo</span>
      </Badge>
    );
  }
  return (
    <Badge variant="neutral" className="access-inline-badge">
      <MinusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Neaktivní</span>
    </Badge>
  );
}

function OneTimePasswordBox({
  state,
  onDone,
}: {
  state: OneTimePasswordState;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const text = `Přihlášení do Evidence pronájmů\nE-mail: ${state.email}\nPočáteční heslo: ${state.initialPassword}\nPlatnost do: ${formatDateTimeCs(state.expiresAt)}\n(Při prvním přihlášení si nastavíte vlastní heslo.)`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 border border-warning-border bg-warning-soft rounded-control space-y-3 text-sm">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold text-warning">{state.title}</p>
            <p className="text-xs text-ink-secondary leading-relaxed">
              Počáteční heslo se zobrazuje pouze jednou. Předejte jej uživateli mimo aplikaci. Platí 24 hodin (do{' '}
              <strong className="text-ink tabular-nums">{formatDateTimeCs(state.expiresAt)}</strong>) a při prvním přihlášení si uživatel nastaví vlastní heslo.
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-1 gap-2 rounded-control border border-rule bg-surface p-3 text-xs">
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted">Účet</dt>
            <dd className="font-medium text-ink">{state.fullName || state.email}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted">E-mail (přihlášení)</dt>
            <dd className="font-medium text-ink break-all">{state.email}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted">Role</dt>
            <dd className="font-medium text-ink">{state.roleName}</dd>
          </div>
          <div className="pt-2 border-t border-rule space-y-1">
            <dt className="text-muted">Jednorázové počáteční heslo</dt>
            <dd>
              <code
                data-testid="one-time-initial-password"
                className="block w-full select-all rounded-control border border-field-border bg-surface-subtle px-3 py-2 text-center text-base font-semibold tracking-wider text-ink tabular-nums"
              >
                {state.initialPassword}
              </code>
            </dd>
          </div>
        </dl>
        {state.refreshWarning && (
          <p role="status" className="p-2.5 rounded-control border border-warning-border bg-warning-soft text-xs text-warning">
            {state.refreshWarning}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => void handleCopy()}>
            {copied ? <Check className="w-3.5 h-3.5 mr-1.5 text-success" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />}
            {copied ? 'Údaje zkopírovány' : 'Zkopírovat údaje'}
          </Button>
        </div>
      </div>
      <div className="flex justify-end">
        <Button type="button" onClick={onDone}>Údaje mám předané</Button>
      </div>
    </div>
  );
}

function AddAccountDrawer({
  isOpen,
  roles,
  onClose,
  onCreated,
}: {
  isOpen: boolean;
  roles: AccessRole[];
  onClose: () => void;
  onCreated: (created: CreateAccessAccountResponse, roleName: string) => Promise<void>;
}) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState('user');
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState('');
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<OneTimePasswordState | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFullName('');
    setEmail('');
    setRoleId('user');
    setError('');
    setIssued(null);
    setBusy(false);
  }, [isOpen]);

  const confirmClose = useDirtyForm(
    drawerRef,
    onClose,
    isOpen,
    () => Boolean(issued) || Boolean(fullName.trim() || email.trim() || roleId !== 'user'),
  );
  const requestClose = () => { if (!busy) void confirmClose(); };
  useOnClickOutside(drawerRef, requestClose, isOpen && !busy);
  useOnEscape(requestClose, isOpen && !busy);

  if (!isOpen) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setInvalidField('');
    if (fullName.trim().length < 2) {
      setInvalidField('name');
      setError('Zadejte jméno alespoň o 2 znacích.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setInvalidField('email');
      setError('Zadejte platnou e-mailovou adresu.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await api.post<CreateAccessAccountResponse>('/access/accounts', {
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        roleId,
      });
      const rName = roles.find(r => r.id === roleId)?.name ?? roleId;
      setIssued({
        title: 'Účet byl založen',
        fullName: result.account.fullName,
        email: result.account.email,
        roleName: rName,
        initialPassword: result.initialPassword,
        expiresAt: result.expiresAt,
      });
      try {
        await onCreated(result, rName);
      } catch {
        setIssued(prev => (prev ? {
          ...prev,
          refreshWarning: 'Účet byl založen, ale seznam účtů se nepodařilo automaticky obnovit. Po předání hesla seznam obnovte.',
        } : prev));
      }
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div
        ref={drawerRef}
        id="add-account-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-account-title"
        className="workspace-drawer documents-drawer"
      >
        <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
          <div className="min-w-0">
            <h2 id="add-account-title" className="text-base font-semibold text-ink tracking-tight">
              {issued ? 'Jednorázové přihlašovací údaje' : 'Přidat účet'}
            </h2>
            <p className="text-xs text-muted mt-0.5">
              {issued
                ? 'Počáteční heslo platí 24 hodin a po zavření už nepůjde zobrazit.'
                : 'Zadejte jméno, e-mail a roli. Aplikace vygeneruje jednorázové počáteční heslo.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Zavřít panel"
            disabled={busy}
            className="p-1.5 rounded-control text-muted hover:text-ink hover:bg-surface-subtle disabled:opacity-50 cursor-pointer inline-flex items-center justify-center shrink-0"
            onClick={requestClose}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="dialog-body flex-1 overflow-y-auto">
          {issued ? (
            <OneTimePasswordBox state={issued} onDone={onClose} />
          ) : (
            <form id="add-account-form" noValidate onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <p id="add-account-error" role="alert" className="p-3 rounded-control border border-danger-border bg-danger-soft text-sm text-danger">
                  {error}
                </p>
              )}
              <div className="space-y-1.5">
                <label htmlFor="new-account-name" className="block text-sm font-medium text-ink-secondary">
                  Jméno
                </label>
                <input
                  id="new-account-name"
                  aria-invalid={Boolean(error && invalidField === 'name')}
                  aria-describedby={error && invalidField === 'name' ? 'add-account-error' : undefined}
                  data-initial-focus="true"
                  className={fieldClass}
                  value={fullName}
                  onChange={e => { setFullName(e.target.value); setError(''); }}
                  required
                  minLength={2}
                  maxLength={100}
                  placeholder="Např. Petr Svoboda"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="new-account-email" className="block text-sm font-medium text-ink-secondary">
                  E-mail (přihlašovací údaj)
                </label>
                <input
                  id="new-account-email"
                  aria-invalid={Boolean(error && invalidField === 'email')}
                  aria-describedby={error && invalidField === 'email' ? 'add-account-error' : undefined}
                  type="email"
                  className={fieldClass}
                  value={email}
                  onChange={e => { setEmail(e.target.value); setError(''); }}
                  required
                  placeholder="petr@firma.cz"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="new-account-role" className="block text-sm font-medium text-ink-secondary">
                  Role
                </label>
                <SelectField
                  id="new-account-role" aria-describedby="new-account-role-description"
                  className={fieldClass}
                  value={roleId}
                  onChange={e => setRoleId(e.target.value)}
                >
                  {roles.map(role => (
                    <option key={role.id} value={role.id}>{role.name}</option>
                  ))}
                </SelectField>
                <p id="new-account-role-description" className="text-xs text-muted">Výchozí role je Uživatel. Po uložení můžete roli kdykoli změnit v seznamu účtů.</p>
              </div>
            </form>
          )}
        </div>

        {!issued && (
          <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex items-center justify-between gap-2 shrink-0">
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void confirmClose()}>
              Zrušit
            </Button>
            <Button type="submit" size="sm" form="add-account-form" isLoading={busy} loadingText="Vytvářím účet…">
              Vytvořit účet
            </Button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function OneTimePasswordModal({
  state,
  onClose,
}: {
  state: OneTimePasswordState | null;
  onClose: () => void;
}) {
  const modalRef = useRef<HTMLDivElement>(null);
  const confirm = useConfirmation();
  const confirmRef = useRef(false);
  const requestClose = useCallback(() => {
    if (confirmRef.current) return;
    confirmRef.current = true;
    void confirm({
      title: 'Zavřít jednorázové heslo?',
      message: 'Počáteční heslo se po zavření už znovu nezobrazí. Opravdu ho máte bezpečně uložené?',
      confirmLabel: 'Zavřít heslo',
      cancelLabel: 'Zůstat a zkopírovat',
    }).then(ok => {
      confirmRef.current = false;
      if (ok) onClose();
    });
  }, [confirm, onClose]);

  useFocusTrap(modalRef, Boolean(state));
  useOnEscape(requestClose, Boolean(state));

  if (!state) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-xs modal-overlay-enter"
      onMouseDown={e => { e.stopPropagation(); }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="otp-modal-title"
        className="w-full max-w-lg rounded-panel border border-rule bg-surface shadow-popover modal-dialog-enter"
      >
        <div className="dialog-heading shrink-0 border-b border-rule flex items-center justify-between">
          <h2 id="otp-modal-title" className="text-base font-semibold text-ink">{state.title}</h2>
          <button
            type="button"
            aria-label="Zavřít okno"
            className="size-11 sm:size-8 inline-flex items-center justify-center -mr-2 rounded-control text-muted hover:text-ink"
            onClick={requestClose}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="dialog-body">
          <OneTimePasswordBox state={state} onDone={onClose} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ActivateAccountModal({
  account,
  roles,
  busy,
  error,
  onClearError,
  onCancel,
  onConfirm,
}: {
  account: AccessAccount | null;
  roles: AccessRole[];
  busy: boolean;
  error?: string;
  onClearError?: () => void;
  onCancel: () => void;
  onConfirm: (account: AccessAccount, roleId: string) => void;
}) {
  const modalRef = useRef<HTMLDivElement>(null);
  const selectableRoles = useMemo(
    () => (account?.roleId !== 'admin' ? roles.filter(r => r.id !== 'admin') : roles),
    [account, roles],
  );
  const [roleId, setRoleId] = useState('user');

  useEffect(() => {
    if (!account) return;
    const preferred = account.isHistoricalCashier ? 'user' : account.roleId || 'user';
    setRoleId(selectableRoles.some(r => r.id === preferred) ? preferred : selectableRoles[0]?.id || 'user');
  }, [account, selectableRoles]);

  useFocusTrap(modalRef, Boolean(account));
  useOnClickOutside(modalRef, () => { if (!busy) onCancel(); }, Boolean(account));
  useOnEscape(() => { if (!busy) onCancel(); }, Boolean(account));

  if (!account) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-xs modal-overlay-enter"
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="activate-modal-title"
        className="w-full max-w-md rounded-panel border border-rule bg-surface shadow-popover modal-dialog-enter"
      >
        <div className="dialog-heading shrink-0 border-b border-rule">
          <h2 id="activate-modal-title" className="text-base font-semibold text-ink">Aktivovat účet</h2>
        </div>
        <div className="dialog-body space-y-4">
          {error && (
            <p role="alert" className="p-3 rounded-control border border-danger-border bg-danger-soft text-sm text-danger">
              {error}
            </p>
          )}
          <p className="text-sm text-ink-secondary">
            Účet <strong className="text-ink">{account.fullName || account.email}</strong> ({account.email}) bude aktivován a získá nové jednorázové počáteční heslo s platností 24 hodin.
          </p>
          {account.isHistoricalCashier && (
            <p className="text-xs text-muted rounded-control border border-rule bg-surface-subtle p-2.5">
              Historický účet pokladníka lze aktivovat jako Uživatele nebo s vlastní rolí.
            </p>
          )}
          <div className="space-y-1.5">
            <label htmlFor="activate-account-role" className="block text-sm font-medium text-ink-secondary">
              Role při aktivaci
            </label>
            <SelectField
              id="activate-account-role"
              data-initial-focus="true"
              className={fieldClass}
              value={roleId}
              disabled={busy}
              onChange={e => { setRoleId(e.target.value); onClearError?.(); }}
            >
              {selectableRoles.map(role => (
                <option key={role.id} value={role.id}>{role.name}</option>
              ))}
            </SelectField>
          </div>
        </div>
        <div className="dialog-actions border-t border-rule flex items-center justify-between gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={onCancel}>Zrušit</Button>
          <Button type="button" size="sm" isLoading={busy} loadingText="Aktivuji…" onClick={() => onConfirm(account, roleId)}>
            Aktivovat a vydat heslo
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function UsedRoleModal({
  role,
  accounts,
  onClose,
  onGoToAccounts,
}: {
  role: AccessRole | null;
  accounts: AccessAccount[];
  onClose: () => void;
  onGoToAccounts: (roleId: string) => void | Promise<void>;
}) {
  const modalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(modalRef, Boolean(role));
  useOnEscape(onClose, Boolean(role));

  if (!role) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-xs modal-overlay-enter"
      onMouseDown={e => { e.stopPropagation(); }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="used-role-title"
        className="w-full max-w-lg rounded-panel border border-rule bg-surface shadow-popover modal-dialog-enter"
      >
        <div className="dialog-heading shrink-0 border-b border-rule">
          <h2 id="used-role-title" className="text-base font-semibold text-ink">
            Roli „{role.name}“ nelze smazat, dokud ji používají účty
          </h2>
        </div>
        <div className="dialog-body space-y-3">
          <p className="text-sm text-ink-secondary">
            Nejprve těmto účtům vyberte v seznamu účtů jinou roli a změny uložte tlačítkem <strong>Uložit změny rolí</strong>:
          </p>
          <ul className="divide-y divide-rule rounded-control border border-rule max-h-60 overflow-y-auto">
            {accounts.map(account => (
              <li key={account.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-ink truncate">{account.fullName || account.email}</div>
                  <div className="text-xs text-muted truncate">{account.email}</div>
                </div>
                <AccountStateBadge account={account} />
              </li>
            ))}
          </ul>
        </div>
        <div className="dialog-actions border-t border-rule flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Zavřít</Button>
          <Button type="button" data-initial-focus="true" onClick={() => onGoToAccounts(role.id)}>
            Přejít na dotčené účty
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function AccessSettings() {
  const { user: currentUser } = useAuth();
  const confirm = useConfirmation();

  const [directory, setDirectory] = useState<AccessDirectory>();
  const [subView, setSubView] = useState<SubView>('accounts');
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [roleNameError, setRoleNameError] = useState('');
  const [message, setMessage] = useState('');
  const [busyAction, setBusyAction] = useState<'accountRoles' | 'reset' | 'deactivate' | 'activate' | 'saveRole' | 'deleteRole' | null>(null);
  const busy = busyAction !== null;

  // Accounts state
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});
  const [batchErrors, setBatchErrors] = useState<Record<string, string>>({});
  const [accountSearch, setAccountSearch] = useState('');
  const [accountRoleFilter, setAccountRoleFilter] = useState('');
  const [accountStateFilter, setAccountStateFilter] = useState('');
  const [addDrawerOpen, setAddDrawerOpen] = useState(false);
  const [otpModal, setOtpModal] = useState<OneTimePasswordState | null>(null);
  const [activateTarget, setActivateTarget] = useState<AccessAccount | null>(null);
  const [activateError, setActivateError] = useState('');

  // Roles state
  const [selectedRoleId, setSelectedRoleId] = useState<string>('user');
  const [roleDraft, setRoleDraft] = useState<RoleDraft | null>(null);
  const [mobileRoleEditorOpen, setMobileRoleEditorOpen] = useState(false);
  const [autoHighlight, setAutoHighlight] = useState<Permission[]>([]);
  const [dependencyNotice, setDependencyNotice] = useState('');
  const [usedRoleModal, setUsedRoleModal] = useState<AccessRole | null>(null);

  const loadDirectory = useCallback(async () => {
    const data = await api.get<AccessDirectory>('/access');
    setDirectory(data);
    return data;
  }, []);

  useEffect(() => {
    void loadDirectory()
      .then(data => {
        const defaultRole = data.roles.find(r => r.id === 'user') ?? data.roles[0];
        if (defaultRole) {
          setSelectedRoleId(defaultRole.id);
          setRoleDraft(roleToDraft(defaultRole));
        }
      })
      .catch(cause => setLoadError(getErrorMessage(cause)));
  }, [loadDirectory]);

  const roleName = useCallback(
    (id: string | null | undefined) => directory?.roles.find(r => r.id === id)?.name ?? 'Bez aktivní role',
    [directory],
  );

  const inUse = useCallback(
    (id: string) => directory?.accounts.filter(account => account.roleId === id && account.state !== 'inactive') ?? [],
    [directory],
  );

  const workingAdminCount = useMemo(
    () => (directory?.accounts.filter(a => a.roleId === 'admin' && a.state === 'active').length ?? 0),
    [directory],
  );

  const isSoleWorkingAdmin = useCallback(
    (account: AccessAccount) => account.roleId === 'admin' && account.state === 'active' && workingAdminCount <= 1,
    [workingAdminCount],
  );

  // Unsaved account role edits
  const dirtyAccountChanges = useMemo(() => {
    if (!directory) return [];
    return directory.accounts.filter(account => {
      if (account.state === 'inactive' || isSoleWorkingAdmin(account)) return false;
      const next = roleDrafts[account.id];
      return Boolean(next && next !== account.roleId);
    });
  }, [directory, roleDrafts, isSoleWorkingAdmin]);

  // Unsaved role editor state
  const savedRoleBaseline = useMemo(
    () => (roleDraft?.id ? directory?.roles.find(r => r.id === roleDraft.id) : undefined),
    [directory, roleDraft?.id],
  );

  const isRoleDirty = useMemo(() => {
    if (!roleDraft || roleDraft.id === 'admin') return false;
    if (!roleDraft.id) {
      const liveUserPerms = directory?.roles.find(r => r.id === 'user')?.permissions ?? defaultUserPermissions;
      return Boolean(roleDraft.name.trim()) || !samePermissions(roleDraft.permissions, liveUserPerms);
    }
    if (!savedRoleBaseline) return false;
    return roleDraft.name !== savedRoleBaseline.name || !samePermissions(roleDraft.permissions, savedRoleBaseline.permissions);
  }, [roleDraft, savedRoleBaseline, directory]);

  useSettingsDraftGuard(dirtyAccountChanges.length > 0 || isRoleDirty || Boolean(otpModal));

  const filteredAccounts = useMemo(() => {
    if (!directory) return [];
    return directory.accounts.filter(account => {
      if (accountRoleFilter && account.roleId !== accountRoleFilter) return false;
      if (accountStateFilter && account.state !== accountStateFilter) return false;
      if (accountSearch.trim()) {
        return matchesSearch(accountSearch, account.fullName, account.email);
      }
      return true;
    });
  }, [directory, accountRoleFilter, accountStateFilter, accountSearch]);

  const hasAccountFilters = Boolean(accountSearch || accountRoleFilter || accountStateFilter);

  const switchSubView = async (target: SubView) => {
    if (busy || target === subView) return;
    const hasUnsaved = target === 'roles' ? dirtyAccountChanges.length > 0 : isRoleDirty;
    if (hasUnsaved && !await confirm(unsavedChangesConfirmation)) return;
    setError('');
    setMessage('');
    setRoleNameError('');
    if (target === 'roles') {
      setRoleDrafts({});
      setBatchErrors({});
      setMobileRoleEditorOpen(false);
      const current = directory?.roles.find(r => r.id === selectedRoleId) ?? directory?.roles.find(r => r.id === 'user');
      if (current) {
        setSelectedRoleId(current.id);
        setRoleDraft(roleToDraft(current));
      }
    } else if (roleDraft) {
      if (savedRoleBaseline) setRoleDraft(roleToDraft(savedRoleBaseline));
      else {
        const fallback = directory?.roles.find(r => r.id === 'user');
        if (fallback) { setSelectedRoleId(fallback.id); setRoleDraft(roleToDraft(fallback)); }
      }
    }
    setSubView(target);
    requestAnimationFrame(() => document.getElementById(`access-tab-${target}`)?.focus({ preventScroll: true }));
  };

  const handleSaveAccountRoles = async () => {
    if (busy || dirtyAccountChanges.length === 0) return;
    const touchesAdmin = dirtyAccountChanges.some(
      account => account.roleId === 'admin' || roleDrafts[account.id] === 'admin',
    );
    if (touchesAdmin) {
      const lines = dirtyAccountChanges
        .filter(a => a.roleId === 'admin' || roleDrafts[a.id] === 'admin')
        .map(a => `${a.fullName || a.email}: ${roleName(a.roleId)} → ${roleName(roleDrafts[a.id])}`);
      const ok = await confirm({
        title: 'Potvrdit změnu role Správce?',
        message: `Změna se týká role Správce (${lines.join('; ')}). Dotčené účty budou po uložení odhlášeny.`,
        confirmLabel: 'Uložit změny',
        tone: 'primary',
      });
      if (!ok) return;
    }

    setBusyAction('accountRoles');
    setError('');
    setMessage('');
    setBatchErrors({});
    try {
      const plannedChanges = dirtyAccountChanges.map(account => ({
        accountId: account.id,
        roleId: roleDrafts[account.id],
        expectedRoleId: account.roleId,
      }));
      await api.patch('/access/accounts/roles', {
        changes: plannedChanges,
      });
      const updatedMap = new Map(plannedChanges.map(item => [item.accountId, item.roleId]));
      setRoleDrafts({});
      setBatchErrors({});
      setDirectory(prev => prev ? {
        ...prev,
        accounts: prev.accounts.map(account => updatedMap.has(account.id) ? { ...account, roleId: updatedMap.get(account.id)! } : account),
      } : prev);
      setMessage('Změny rolí byly uloženy. Dotčené účty byly odhlášeny.');
      try {
        await loadDirectory();
      } catch {
        setError('Změny rolí byly uloženy, ale seznam účtů se nepodařilo automaticky obnovit.');
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.fieldErrors) {
        setBatchErrors(cause.fieldErrors);
      }
      setError(getErrorMessage(cause));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDiscardAccountRoles = () => {
    setRoleDrafts({});
    setBatchErrors({});
    setError('');
  };

  const handleResetPassword = async (account: AccessAccount) => {
    if (busy) return;
    const ok = await confirm({
      title: `Vydat nové počáteční heslo?`,
      message: `Účtu ${account.fullName || account.email} (${account.email}) bude nastaveno nové 24h počáteční heslo a všechny jeho stávající relace budou ukončeny. Nastavené 2FA zůstane zachováno.`,
      confirmLabel: 'Vydat počáteční heslo',
      tone: 'primary',
    });
    if (!ok) return;
    setBusyAction('reset');
    setError('');
    setMessage('');
    try {
      const res = await api.post<ResetAccessPasswordResponse>(`/access/accounts/${account.id}/reset-password`);
      setOtpModal({
        title: 'Nové počáteční heslo připraveno',
        fullName: account.fullName,
        email: account.email,
        roleName: roleName(account.roleId),
        initialPassword: res.initialPassword,
        expiresAt: res.expiresAt,
      });
      try {
        await loadDirectory();
      } catch {
        setError('Počáteční heslo bylo vydáno, ale seznam účtů se nepodařilo automaticky obnovit.');
      }
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeactivate = async (account: AccessAccount) => {
    if (busy) return;
    const ok = await confirm({
      title: 'Deaktivovat účet?',
      message: `Účet ${account.fullName || account.email} (${account.email}) ztratí přístup a všechny jeho aktivní relace budou ihned odvolány.`,
      confirmLabel: 'Deaktivovat účet',
    });
    if (!ok) return;
    setBusyAction('deactivate');
    setError('');
    setMessage('');
    try {
      await api.patch(`/access/accounts/${account.id}`, { deactivate: true });
      setRoleDrafts(prev => {
        const next = { ...prev };
        delete next[account.id];
        return next;
      });
      setBatchErrors(prev => {
        const next = { ...prev };
        delete next[account.id];
        return next;
      });
      await loadDirectory();
      setMessage(`Účet ${account.fullName || account.email} byl deaktivován.`);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusyAction(null);
    }
  };

  const handleActivateConfirm = async (account: AccessAccount, targetRoleId: string) => {
    if (busy) return;
    setBusyAction('activate');
    setActivateError('');
    setError('');
    setMessage('');
    try {
      const res = await api.post<ActivateAccessAccountResponse>(`/access/accounts/${account.id}/activate`, {
        roleId: targetRoleId,
      });
      setRoleDrafts(prev => {
        const next = { ...prev };
        delete next[account.id];
        return next;
      });
      setBatchErrors(prev => {
        const next = { ...prev };
        delete next[account.id];
        return next;
      });
      setActivateTarget(null);
      setOtpModal({
        title: 'Účet byl aktivován',
        fullName: account.fullName,
        email: account.email,
        roleName: roleName(res.roleId),
        initialPassword: res.initialPassword,
        expiresAt: res.expiresAt,
      });
      try {
        const nextDir = await loadDirectory();
        const refreshedRoleName = nextDir.roles.find(r => r.id === res.roleId)?.name;
        if (refreshedRoleName) {
          setOtpModal(prev => (prev ? { ...prev, roleName: refreshedRoleName } : prev));
        }
      } catch {
        setError('Účet byl aktivován, ale seznam účtů se nepodařilo automaticky obnovit.');
      }
    } catch (cause) {
      setActivateError(getErrorMessage(cause));
    } finally {
      setBusyAction(null);
    }
  };

  // Role editor actions
  const selectRole = async (role: AccessRole) => {
    if (busy) return;
    if (roleDraft?.id === role.id) {
      setMobileRoleEditorOpen(true);
      return;
    }
    if (isRoleDirty && !await confirm(unsavedChangesConfirmation)) return;
    setError('');
    setRoleNameError('');
    setMessage('');
    setDependencyNotice('');
    setAutoHighlight([]);
    setSelectedRoleId(role.id);
    setRoleDraft(roleToDraft(role));
    setMobileRoleEditorOpen(true);
  };

  const startNewRole = async () => {
    if (busy) return;
    if (isRoleDirty && !await confirm(unsavedChangesConfirmation)) return;
    const liveUser = directory?.roles.find(r => r.id === 'user');
    setError('');
    setRoleNameError('');
    setMessage('');
    setDependencyNotice('');
    setAutoHighlight([]);
    setSelectedRoleId('');
    setRoleDraft({
      id: '',
      name: '',
      builtIn: false,
      editable: true,
      permissions: [...(liveUser?.permissions ?? defaultUserPermissions)],
    });
    setSubView('roles');
    setMobileRoleEditorOpen(true);
  };

  const togglePermission = async (id: Permission, enabled: boolean) => {
    if (!roleDraft || roleDraft.id === 'admin' || !isDelegablePermission(id)) return;
    setDependencyNotice('');
    if (enabled) {
      const { next, autoAdded } = enableWithPrerequisites(roleDraft.permissions, id);
      setRoleDraft({ ...roleDraft, permissions: next });
      if (autoAdded.length > 0) {
        setAutoHighlight(autoAdded);
        setDependencyNotice(`Automaticky zapnuto také: ${autoAdded.map(permissionLabel).join(', ')}.`);
        window.setTimeout(() => setAutoHighlight([]), 2400);
      }
    } else {
      const { next, autoRemoved } = disableWithDependents(roleDraft.permissions, id);
      if (autoRemoved.length > 0) {
        const ok = await confirm({
          title: 'Vypnout i závislá práva?',
          message: `Oprávnění „${permissionLabel(id)}“ je vyžadováno pro: ${autoRemoved.map(permissionLabel).join(', ')}. Vypnou se také.`,
          confirmLabel: 'Vypnout práva',
        });
        if (!ok) return;
      }
      setRoleDraft({ ...roleDraft, permissions: next });
    }
  };

  const handleResetUserToDefault = () => {
    if (!roleDraft || roleDraft.id !== 'user') return;
    setRoleDraft({ ...roleDraft, permissions: [...defaultUserPermissions] });
    setDependencyNotice('Do návrhu byla načtena výchozí oprávnění role Uživatel. Změnu potvrďte tlačítkem Uložit.');
  };

  const handleSaveRole = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!roleDraft || roleDraft.id === 'admin' || busy) return;
    if (!roleDraft.builtIn && (roleDraft.name.trim().length < 2 || roleDraft.name.trim().length > 80)) {
      setRoleNameError('Název role musí obsahovat 2 až 80 znaků.');
      return;
    }
    setRoleNameError('');

    const baseline = roleDraft.id ? directory?.roles.find(r => r.id === roleDraft.id) : undefined;
    const diff = baseline
      ? diffPermissions(baseline.permissions, roleDraft.permissions)
      : { added: roleDraft.permissions, removed: [] };
    const affectedCount = roleDraft.id ? inUse(roleDraft.id).length : 0;
    const permsChanged = diff.added.length > 0 || diff.removed.length > 0;

    if (baseline && affectedCount > 0 && permsChanged) {
      const parts = [
        `Změna se dotkne ${czechCount(affectedCount, 'účtu', 'účtů', 'účtů')} a odhlásí jejich aktivní relace.`,
        diff.added.length ? `Přidáno: ${diff.added.map(permissionLabel).join(', ')}.` : '',
        diff.removed.length ? `Odebráno: ${diff.removed.map(permissionLabel).join(', ')}.` : '',
      ].filter(Boolean);
      const ok = await confirm({
        title: `Uložit změny role „${baseline.name}“?`,
        message: parts.join(' '),
        confirmLabel: 'Uložit změny',
        tone: 'primary',
      });
      if (!ok) return;
    }

    setBusyAction('saveRole');
    setError('');
    setMessage('');
    try {
      let saved: AccessRole;
      if (baseline) {
        saved = await api.put<AccessRole>(`/access/roles/${roleDraft.id}`, {
          ...(roleDraft.id === 'user' ? {} : { name: roleDraft.name.trim() }),
          permissions: roleDraft.permissions,
          revision: roleDraft.revision ?? baseline.revision ?? 1,
        });
      } else {
        saved = await api.post<AccessRole>('/access/roles', {
          name: roleDraft.name.trim(),
          permissions: roleDraft.permissions,
        });
      }
      setDirectory(prev => {
        if (!prev) return prev;
        const exists = prev.roles.some(r => r.id === saved.id);
        return {
          ...prev,
          roles: exists ? prev.roles.map(r => (r.id === saved.id ? saved : r)) : [...prev.roles, saved],
        };
      });
      setSelectedRoleId(saved.id);
      setRoleDraft(roleToDraft(saved));
      setRoleNameError('');
      setDependencyNotice('');
      setMessage(baseline ? `Role „${saved.name}“ byla uložena.` : `Role „${saved.name}“ byla vytvořena.`);
      try {
        await loadDirectory();
      } catch {
        setError('Role byla uložena, ale seznam rolí se nepodařilo automaticky obnovit.');
      }
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteRole = async (role: AccessRole) => {
    if (busy || role.builtIn) return;
    const usedBy = inUse(role.id);
    if (usedBy.length > 0) {
      setUsedRoleModal(role);
      return;
    }
    const ok = await confirm({
      title: `Smazat roli „${role.name}“?`,
      message: isRoleDirty
        ? 'Role zmizí z nabídky a rozpracované neuložené úpravy se zahodí. Historie změn zůstane zachována.'
        : 'Role zmizí z nabídky. Historie změn zůstane zachována.',
      confirmLabel: 'Smazat roli',
    });
    if (!ok) return;
    setBusyAction('deleteRole');
    setError('');
    setRoleNameError('');
    setMessage('');
    try {
      await api.delete(`/access/roles/${role.id}`);
      if (accountRoleFilter === role.id) setAccountRoleFilter('');
      const remaining = directory?.roles.filter(r => r.id !== role.id) ?? [];
      setDirectory(prev => (prev ? { ...prev, roles: prev.roles.filter(r => r.id !== role.id) } : prev));
      const localNext = remaining.find(r => r.id === 'user') ?? remaining[0];
      if (localNext) {
        setSelectedRoleId(localNext.id);
        setRoleDraft(roleToDraft(localNext));
      }
      setDependencyNotice('');
      setMobileRoleEditorOpen(false);
      setMessage(`Role „${role.name}“ byla smazána.`);
      try {
        const nextDir = await loadDirectory();
        const nextRole = nextDir.roles.find(r => r.id === 'user') ?? nextDir.roles[0];
        if (nextRole) {
          setSelectedRoleId(nextRole.id);
          setRoleDraft(roleToDraft(nextRole));
        }
      } catch {
        setError('Role byla smazána, ale seznam rolí se nepodařilo automaticky obnovit.');
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        try {
          const fresh = await loadDirectory();
          if (fresh.accounts.some(account => account.roleId === role.id && account.state !== 'inactive')) {
            setUsedRoleModal(role);
            return;
          }
        } catch {
          // Fall back to standard error display below.
        }
      }
      setError(getErrorMessage(cause));
    } finally {
      setBusyAction(null);
    }
  };

  if (loadError) return <ErrorState message={loadError} onRetry={() => {
    setLoadError('');
    void loadDirectory()
      .then(data => {
        if (!roleDraft) {
          const defaultRole = data.roles.find(r => r.id === 'user') ?? data.roles[0];
          if (defaultRole) {
            setSelectedRoleId(defaultRole.id);
            setRoleDraft(roleToDraft(defaultRole));
          }
        }
      })
      .catch(c => setLoadError(getErrorMessage(c)));
  }} />;
  if (!directory) return <LoadingState compact />;

  const roleDiff = roleDraft && savedRoleBaseline
    ? diffPermissions(savedRoleBaseline.permissions, roleDraft.permissions)
    : { added: [], removed: [] };
  const roleAffectedCount = roleDraft?.id ? inUse(roleDraft.id).length : 0;

  const leftGroups = accessGroups.filter(([group]) => LEFT_GROUP_NAMES.has(group));
  const rightGroups = accessGroups.filter(([group]) => !LEFT_GROUP_NAMES.has(group));

  const filteredAccountIds = new Set(filteredAccounts.map(account => account.id));
  const hiddenDirtyChanges = dirtyAccountChanges.filter(account => !filteredAccountIds.has(account.id));

  return (
    <div className="space-y-3">
      <div className="access-subnav-bar">
        <div className="customer-ledger-segments" role="tablist" aria-label="Pohled správy přístupu" onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const target = event.key === 'Home' ? 'accounts' : event.key === 'End' ? 'roles' : subView === 'accounts' ? 'roles' : 'accounts';
          void switchSubView(target);
        }}>
          <button
            type="button"
            role="tab"
            id="access-tab-accounts"
            aria-controls="access-panel-accounts"
            aria-selected={subView === 'accounts'}
            tabIndex={subView === 'accounts' ? 0 : -1}
            onClick={() => void switchSubView('accounts')}
          >
            <span>Účty</span>
          </button>
          <button
            type="button"
            role="tab"
            id="access-tab-roles"
            aria-controls="access-panel-roles"
            aria-selected={subView === 'roles'}
            tabIndex={subView === 'roles' ? 0 : -1}
            onClick={() => void switchSubView('roles')}
          >
            <span>Role</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subView === 'accounts' ? (
            <Button
              type="button"
              size="sm"
              variant={dirtyAccountChanges.length > 0 ? 'secondary' : 'primary'}
              onClick={() => setAddDrawerOpen(true)}
            >
              <UserPlus className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              Přidat účet
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant={isRoleDirty ? 'secondary' : 'primary'}
              onClick={() => void startNewRole()}
            >
              <Plus className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              Nová role
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="p-3 rounded-control border border-danger-border bg-danger-soft text-sm text-danger">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="p-3 rounded-control border border-success-border bg-success-soft text-sm text-success">
          {message}
        </p>
      )}

      {subView === 'accounts' && (
        <section className="panel overflow-hidden access-section-panel" id="access-panel-accounts" role="tabpanel" aria-labelledby="access-tab-accounts">
          <WorkspaceTableToolbar
            title="Účty"
            count={filteredAccounts.length}
            onReset={hasAccountFilters ? () => {
              setAccountSearch('');
              setAccountRoleFilter('');
              setAccountStateFilter('');
            } : undefined}
          >
            <WorkspaceTableSearch
              id="access-accounts-search"
              label="Hledat účet podle jména nebo e-mailu"
              placeholder="Hledat jméno nebo e-mail…"
              value={accountSearch}
              onChange={setAccountSearch}
            />
            <FilterSelect
              aria-label="Filtrovat podle role"
              value={accountRoleFilter}
              onChange={e => setAccountRoleFilter(e.target.value)}
            >
              <option value="">Všechny role</option>
              {directory.roles.map(role => (
                <option key={role.id} value={role.id}>{role.name}</option>
              ))}
            </FilterSelect>
            <FilterSelect
              aria-label="Filtrovat podle stavu"
              value={accountStateFilter}
              onChange={e => setAccountStateFilter(e.target.value)}
            >
              <option value="">Všechny stavy</option>
              <option value="active">Aktivní</option>
              <option value="pending_first_login">Čeká na přihlášení</option>
              <option value="expired_initial_password">Expirované heslo</option>
              <option value="inactive">Neaktivní</option>
            </FilterSelect>
          </WorkspaceTableToolbar>

          {accountRoleFilter && (
            <div className="access-filter-banner" role="status">
              <span>
                Zobrazeny pouze účty s rolí <strong>{roleName(accountRoleFilter)}</strong>. Změňte jim roli a klikněte na <strong>Uložit změny rolí</strong>.
              </span>
              <button
                type="button"
                className="workspace-filter-reset"
                onClick={() => setAccountRoleFilter('')}
              >
                Zobrazit všechny účty
              </button>
            </div>
          )}

          {dirtyAccountChanges.length > 0 && (
            <div className="access-panel-actions access-panel-actions--dirty">
              <div className="access-panel-actions-top">
                <div className="access-dirty-summary" role="status">
                  <strong>{czechCount(dirtyAccountChanges.length, 'neuložená změna role', 'neuložené změny rolí', 'neuložených změn rolí')}</strong>
                  <span>Po uložení budou dotčené účty odhlášeny.</span>
                  {hiddenDirtyChanges.length > 0 && (
                    <>
                      <span>({czechCount(hiddenDirtyChanges.length, 'změna je skrytá filtrem', 'změny jsou skryté filtrem', 'změn je skrytých filtrem')})</span>
                      <button
                        type="button"
                        className="workspace-filter-reset"
                        onClick={() => {
                          setAccountSearch('');
                          setAccountRoleFilter('');
                          setAccountStateFilter('');
                        }}
                      >
                        Zobrazit všechny účty
                      </button>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={handleDiscardAccountRoles}>
                    Zahodit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    isLoading={busyAction === 'accountRoles'}
                    onClick={() => void handleSaveAccountRoles()}
                  >
                    {`Uložit změny rolí (${dirtyAccountChanges.length})`}
                  </Button>
                </div>
              </div>
              <ul className="access-dirty-list" aria-label="Dotčené účty ke změně role">
                {dirtyAccountChanges.map(account => {
                  const hidden = !filteredAccountIds.has(account.id);
                  return (
                    <li key={account.id} className="access-dirty-chip">
                      <span className="font-medium text-ink">{`${account.fullName || account.email}:`}</span>
                      <span className="text-ink-secondary">{roleName(account.roleId)} → {roleName(roleDrafts[account.id])}</span>
                      {hidden && <span className="access-dirty-chip-hidden">skryto filtrem</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {filteredAccounts.length === 0 ? (
            <div className="p-6">
              <EmptyState description="Zkuste upravit hledání nebo zrušit aktivní filtry.">
                Žádné účty neodpovídají filtru
              </EmptyState>
            </div>
          ) : (
            <div className="overflow-x-auto access-accounts-scroll">
              <table className="data-table access-accounts-table">
                <colgroup>
                  <col />
                  <col />
                  <col />
                  <col />
                </colgroup>
                <thead>
                  <tr>
                    <th>Účet</th>
                    <th>Stav</th>
                    <th>Role</th>
                    <th>Akce</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {filteredAccounts.map(account => {
                    const selectedRole = roleDrafts[account.id] ?? account.roleId ?? '';
                    const isChanged = account.state !== 'inactive' && Boolean(roleDrafts[account.id] && roleDrafts[account.id] !== account.roleId);
                    const rowError = batchErrors[account.id];
                    const rowClass = rowError ? 'access-row-error' : isChanged ? 'access-row-dirty' : '';
                    return (
                      <tr key={account.id} className={rowClass}>
                        <td data-label="Účet">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-ink">{account.fullName || account.email}</span>
                              {isChanged && <Badge variant="warning">Změněno</Badge>}
                              {account.id === currentUser?.id && <Badge variant="neutral">Vy</Badge>}
                            </div>
                            <p className="text-xs text-muted truncate">{account.email}</p>
                          </div>
                        </td>
                        <td data-label="Stav">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <AccountStateBadge account={account} />
                            {account.twoFactorEnabled && <Badge variant="neutral">2FA</Badge>}
                          </div>
                          {account.state === 'pending_first_login' && account.initialPasswordExpiresAt && (
                            <p className="text-xs text-muted mt-1 tabular-nums">
                              Heslo do {formatDateTimeCs(account.initialPasswordExpiresAt)}
                            </p>
                          )}
                          {account.isHistoricalCashier && (
                            <p className="text-xs text-muted mt-1">Historický pokladník</p>
                          )}
                        </td>
                        <td data-label="Role">
                          {account.state === 'inactive' ? (
                            <div className="space-y-0.5">
                              <div className="text-sm font-medium text-muted">
                                {account.isHistoricalCashier ? 'Bez aktivní role' : roleName(account.roleId)}
                              </div>
                              <p className="text-xs text-muted">Roli nastavíte při aktivaci účtu</p>
                            </div>
                          ) : isSoleWorkingAdmin(account) ? (
                            <div className="space-y-0.5">
                              <div className="text-sm font-medium text-ink">{roleName(account.roleId)}</div>
                              <p className="text-xs text-muted">Poslední aktivní správce: roli nelze odebrat</p>
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <FilterSelect
                                aria-label={`Role účtu ${account.fullName || account.email}`}
                                aria-invalid={Boolean(rowError) || undefined}
                                aria-describedby={rowError ? `account-error-${account.id}` : undefined}
                                value={selectedRole}
                                disabled={busy}
                                onChange={event => {
                                  const next = event.target.value;
                                  setBatchErrors(prev => {
                                    if (!prev[account.id]) return prev;
                                    const copy = { ...prev };
                                    delete copy[account.id];
                                    return copy;
                                  });
                                  setRoleDrafts(prev => {
                                    const copy = { ...prev };
                                    if (next === account.roleId) delete copy[account.id];
                                    else copy[account.id] = next;
                                    return copy;
                                  });
                                }}
                              >
                                {directory.roles.map(role => (
                                  <option key={role.id} value={role.id}>{role.name}</option>
                                ))}
                              </FilterSelect>
                              {isChanged && (
                                <p className="text-xs text-primary-ink">
                                  {roleName(account.roleId)} → {roleName(selectedRole)}
                                </p>
                              )}
                              {rowError && (
                                <p id={`account-error-${account.id}`} role="alert" className="text-xs text-danger">
                                  {rowError}
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                        {account.state === 'inactive' || account.id !== currentUser?.id ? (
                          <td data-label="Akce">
                            <div className="access-row-actions flex flex-wrap items-center gap-1.5">
                              {account.state === 'inactive' ? (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => { setActivateError(''); setActivateTarget(account); }}
                                >
                                  Aktivovat účet
                                </Button>
                              ) : (
                                <>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={busy}
                                    onClick={() => void handleResetPassword(account)}
                                  >
                                    <KeyRound className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                                    Vydat heslo
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={busy || isSoleWorkingAdmin(account)}
                                    title={isSoleWorkingAdmin(account) ? 'Posledního aktivního Správce nelze deaktivovat.' : undefined}
                                    onClick={() => void handleDeactivate(account)}
                                  >
                                    Deaktivovat
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        ) : (
                          <td className="access-cell-empty" />
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {subView === 'roles' && (
        <div className="access-roles-layout" id="access-panel-roles" role="tabpanel" aria-labelledby="access-tab-roles">
          <section
            className={`panel overflow-hidden ${mobileRoleEditorOpen ? 'hidden lg:block' : 'block'}`}
            aria-label="Seznam rolí"
          >
            <div className="section-heading">
              <h3>Role</h3>
              <span className="section-count-pill">{directory.roles.length}</span>
            </div>
            <ul className="divide-y divide-rule">
              {directory.roles.map(role => {
                const count = inUse(role.id).length;
                const isSelected = roleDraft?.id === role.id;
                return (
                  <li key={role.id}>
                    <button
                      type="button"
                      className={`access-role-list-item ${isSelected ? 'access-role-list-item--active' : ''}`}
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => void selectRole(role)}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-sm text-ink truncate">{role.name}</span>
                          {role.id === 'user' && (
                            <Badge variant={role.isCustomized ? 'warning' : 'neutral'}>
                              {role.isCustomized ? 'Upravená výchozí' : 'Výchozí'}
                            </Badge>
                          )}
                          {role.id === 'admin' && <Badge variant="neutral">Pevná</Badge>}
                        </div>
                        <p className="text-xs text-muted mt-0.5 tabular-nums">
                          {czechCount(count, 'účet', 'účty', 'účtů')}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {roleDraft && (
            <form
              className={`panel overflow-hidden ${mobileRoleEditorOpen ? 'block' : 'hidden lg:block'}`}
              noValidate
              onSubmit={handleSaveRole}
              aria-label="Editor role"
            >
              <div className="access-editor-header">
                <div className="flex-1 min-w-60 space-y-1.5">
                  <button
                    type="button"
                    className="record-back-link lg:hidden mb-1"
                    onClick={() => setMobileRoleEditorOpen(false)}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Zpět na seznam rolí
                  </button>
                  {roleDraft.builtIn ? (
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-ink">{roleDraft.name}</h3>
                        <Badge variant="neutral">
                          {roleDraft.id === 'admin' ? 'Vestavěná pevná role' : 'Výchozí role pro nové účty'}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted mt-0.5">
                        {roleDraft.id === 'admin'
                          ? 'Správce má všechna práva včetně kritických finančních a správních operací.'
                          : 'Delegovatelná práva role Uživatel můžete upravit nebo obnovit na výchozí hodnoty.'}
                      </p>
                    </div>
                  ) : (
                    <div className="max-w-md space-y-1">
                      <label htmlFor="role-editor-name" className="block text-xs font-medium text-ink-secondary">
                        Název role
                      </label>
                      <input
                        id="role-editor-name"
                        aria-invalid={Boolean(roleNameError)}
                        aria-describedby={roleNameError ? 'role-editor-name-error' : undefined}
                        className={fieldClass}
                        value={roleDraft.name}
                        onChange={e => { setRoleNameError(''); setRoleDraft({ ...roleDraft, name: e.target.value }); }}
                        required
                        minLength={2}
                        maxLength={80}
                        placeholder="Např. Obsluha plateb"
                      />
                      {roleNameError && <p id="role-editor-name-error" role="alert" className="text-xs text-danger">{roleNameError}</p>}
                    </div>
                  )}
                </div>

                <div className="access-editor-actions">
                  {roleDraft.id === 'user' && (
                    roleDraft.isCustomized || !samePermissions(roleDraft.permissions, defaultUserPermissions)
                  ) && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy || samePermissions(roleDraft.permissions, defaultUserPermissions)}
                      onClick={handleResetUserToDefault}
                    >
                      <RotateCcw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                      Obnovit výchozí práva
                    </Button>
                  )}
                  {!roleDraft.builtIn && roleDraft.id && savedRoleBaseline && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleDeleteRole(savedRoleBaseline)}
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                      Smazat roli
                    </Button>
                  )}
                  {roleDraft.id !== 'admin' && isRoleDirty && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        if (savedRoleBaseline) setRoleDraft(roleToDraft(savedRoleBaseline));
                        else {
                          const fallback = directory.roles.find(r => r.id === 'user');
                          if (fallback) { setSelectedRoleId(fallback.id); setRoleDraft(roleToDraft(fallback)); }
                        }
                        setRoleNameError('');
                        setDependencyNotice('');
                      }}
                    >
                      Zahodit
                    </Button>
                  )}
                  {roleDraft.id !== 'admin' && (
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!isRoleDirty || busy}
                      isLoading={busyAction === 'saveRole'}
                    >
                      {roleDraft.id ? 'Uložit' : 'Vytvořit roli'}
                    </Button>
                  )}
                </div>
              </div>

              {roleDraft.id !== 'admin' && (
                <div className={`access-impact-bar ${isRoleDirty ? 'access-impact-bar--dirty' : ''}`}>
                  <div className="space-y-0.5 text-ink-secondary">
                    {!roleDraft.id ? (
                      <span>Nová role přebírá aktuálně nastavená práva role Uživatel.</span>
                    ) : isRoleDirty ? (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>
                          Dotkne se <strong className="text-ink">{czechCount(roleAffectedCount, 'účtu', 'účtů', 'účtů')}</strong>
                          {roleAffectedCount > 0 && ', po uložení budou odhlášeny.'}
                        </span>
                        {roleDiff.added.length > 0 && (
                          <span className="text-primary-ink font-medium">
                            + Přidáno: {roleDiff.added.map(permissionLabel).join(', ')}
                          </span>
                        )}
                        {roleDiff.removed.length > 0 && (
                          <span className="text-warning font-medium">
                            − Odebráno: {roleDiff.removed.map(permissionLabel).join(', ')}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span>
                        Přiřazeno <strong className="text-ink">{czechCount(roleAffectedCount, 'účtu', 'účtům', 'účtům')}</strong>. Zapnutí nebo vypnutí práva hlídá závislosti automaticky.
                      </span>
                    )}
                    {dependencyNotice && (
                      <p role="status" className="text-primary-ink font-medium">{dependencyNotice}</p>
                    )}
                  </div>
                </div>
              )}

              <div className="access-perm-columns">
                {[leftGroups, rightGroups].map((colGroups, colIndex) => (
                  <div key={colIndex} className="access-perm-column">
                    {colGroups.map(([group, rights]) => {
                      const enabledInGroup = rights.filter(([id]) => roleDraft.permissions.includes(id)).length;
                      return (
                        <section key={group} className="access-perm-group" aria-label={group}>
                          <header className="access-perm-group-head">
                            <span>{group}</span>
                            <span className="text-muted tabular-nums">{enabledInGroup}/{rights.length}</span>
                          </header>
                          <div className="divide-y divide-rule">
                            {rights.map(([id, label, , delegable, ...required]) => {
                              const checked = roleDraft.permissions.includes(id);
                              const locked = roleDraft.id === 'admin' || !delegable;
                              const isAdded = roleDiff.added.includes(id);
                              const isRemoved = roleDiff.removed.includes(id);
                              const isHighlighted = autoHighlight.includes(id);
                              const activeDependents = checked
                                ? dependentPermissionsFor(id).filter(dep => roleDraft.permissions.includes(dep))
                                : [];
                              const labelId = `perm-label-${id}`;
                              const requirementsId = required.length > 0 ? `perm-requirements-${id}` : undefined;
                              const dependentsId = activeDependents.length > 0 ? `perm-dependents-${id}` : undefined;
                              const rowClasses = [
                                'access-perm-row',
                                locked ? 'access-perm-row--locked' : '',
                                isAdded ? 'access-perm-row--added' : isRemoved ? 'access-perm-row--removed' : '',
                                isHighlighted ? 'access-perm-row--highlighted' : '',
                              ].filter(Boolean).join(' ');

                              return (
                                <div key={id} className={rowClasses}>
                                  <div
                                    className={`min-w-0 flex-1 ${!locked && !busy ? 'cursor-pointer' : ''}`}
                                    onClick={() => { if (!locked && !busy) void togglePermission(id, !checked); }}
                                  >
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span id={labelId} className={`text-sm font-medium ${locked && !checked ? 'text-ink-secondary' : 'text-ink'}`}>
                                        {label}
                                      </span>
                                      {!delegable && roleDraft.id !== 'admin' && (
                                        <Badge variant="neutral" className="access-inline-badge shrink-0">
                                          <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                          <span>Jen Správce</span>
                                        </Badge>
                                      )}
                                      {isAdded && <Badge variant="success">+ Přidáno</Badge>}
                                      {isRemoved && <Badge variant="warning">− Odebráno</Badge>}
                                    </div>
                                    {required.length > 0 && (
                                      <p id={requirementsId} className="text-xs text-muted mt-0.5">
                                        Vyžaduje: {required.map(req => permissionLabel(req)).join(', ')}
                                      </p>
                                    )}
                                    {activeDependents.length > 0 && (
                                      <p id={dependentsId} className="text-xs text-muted mt-0.5">
                                        Potřebné pro: {activeDependents.map(dep => permissionLabel(dep)).join(', ')}
                                      </p>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={checked}
                                    aria-labelledby={labelId}
                                    aria-describedby={[requirementsId, dependentsId].filter(Boolean).join(' ') || undefined}
                                    disabled={locked || busy}
                                    className="access-switch"
                                    onClick={() => void togglePermission(id, !checked)}
                                  >
                                    <span className="access-switch-thumb" aria-hidden="true" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                ))}
              </div>
            </form>
          )}
        </div>
      )}

      <AddAccountDrawer
        isOpen={addDrawerOpen}
        roles={directory.roles}
        onClose={() => setAddDrawerOpen(false)}
        onCreated={async () => { await loadDirectory(); }}
      />

      <OneTimePasswordModal state={otpModal} onClose={() => setOtpModal(null)} />

      <ActivateAccountModal
        account={activateTarget}
        roles={directory.roles}
        busy={busy}
        error={activateError}
        onClearError={() => setActivateError('')}
        onCancel={() => { setActivateTarget(null); setActivateError(''); }}
        onConfirm={(account, rId) => void handleActivateConfirm(account, rId)}
      />

      <UsedRoleModal
        role={usedRoleModal}
        accounts={usedRoleModal ? inUse(usedRoleModal.id) : []}
        onClose={() => setUsedRoleModal(null)}
        onGoToAccounts={async (rId) => {
          if (isRoleDirty && !await confirm(unsavedChangesConfirmation)) return;
          if (savedRoleBaseline) setRoleDraft(roleToDraft(savedRoleBaseline));
          else {
            const fallback = directory.roles.find(r => r.id === 'user');
            if (fallback) { setSelectedRoleId(fallback.id); setRoleDraft(roleToDraft(fallback)); }
          }
          setRoleNameError('');
          setDependencyNotice('');
          setUsedRoleModal(null);
          setAccountRoleFilter(rId);
          setAccountSearch('');
          setAccountStateFilter('');
          setSubView('accounts');
        }}
      />
    </div>
  );
}

const AUDIT_CATEGORIES: ReadonlySet<AuditCategory> = new Set(['accounts', 'payments', 'adjustments', 'organization']);

interface StoredAuditFeedState {
  scrollTop: number;
  count: number;
  openIds: number[];
}

export function AccessAudit() {
  const can = useCan();
  const { transactions, schedules, refreshFinanceData, addToast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();

  const rawCategory = searchParams.get('cat') ?? '';
  const category: AuditCategory | '' = AUDIT_CATEGORIES.has(rawCategory as AuditCategory)
    ? (rawCategory as AuditCategory)
    : '';
  const urlQuery = searchParams.get('q') ?? '';
  const stateKey = `auditFeedState:${location.pathname}${location.search}`;

  const [searchInput, setSearchInput] = useState(urlQuery);
  const lastUrlQueryRef = useRef(urlQuery);
  useEffect(() => {
    if (urlQuery !== lastUrlQueryRef.current) {
      lastUrlQueryRef.current = urlQuery;
      setSearchInput(urlQuery);
    }
  }, [urlQuery]);

  const [items, setItems] = useState<ReadableAuditEvent[]>();
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [loadMoreError, setLoadMoreError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [resolvingKey, setResolvingKey] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const feedAbortRef = useRef<AbortController | null>(null);
  const loadMoreAbortRef = useRef<AbortController | null>(null);
  const lastFilterSignatureRef = useRef(`${category}|${urlQuery}`);

  const openEventNumbersRef = useRef<Set<number>>(new Set());
  const detailsNodesRef = useRef<Map<number, HTMLDetailsElement>>(new Map());
  const pendingRestoreRef = useRef<StoredAuditFeedState | null>(null);
  const didCheckInitialRestoreRef = useRef(false);
  if (!didCheckInitialRestoreRef.current) {
    didCheckInitialRestoreRef.current = true;
    if (navigationType === 'POP') {
      try {
        const rawSaved = sessionStorage.getItem(stateKey);
        if (rawSaved) {
          const parsed = JSON.parse(rawSaved) as Partial<StoredAuditFeedState>;
          pendingRestoreRef.current = {
            scrollTop: typeof parsed.scrollTop === 'number' ? parsed.scrollTop : 0,
            count: typeof parsed.count === 'number' && parsed.count > 0 ? parsed.count : 30,
            openIds: Array.isArray(parsed.openIds) ? parsed.openIds.filter(n => typeof n === 'number') : [],
          };
        }
      } catch {
        // Ignore malformed storage entries.
      }
    }
  }

  const updateQueryParams = useCallback((updates: { cat?: AuditCategory | ''; q?: string }) => {
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.set('tab', 'audit');
        if (updates.cat !== undefined) {
          if (updates.cat) next.set('cat', updates.cat);
          else next.delete('cat');
        }
        if (updates.q !== undefined) {
          const trimmed = updates.q.trim();
          if (trimmed) next.set('q', updates.q);
          else next.delete('q');
        }
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  }, [setSearchParams]);

  useEffect(() => {
    if (searchInput === urlQuery) return;
    const timer = window.setTimeout(() => {
      updateQueryParams({ q: searchInput });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlQuery, updateQueryParams]);

  const fetchFeed = useCallback(async (opts?: { cursor?: number; append?: boolean; cat?: AuditCategory | ''; q?: string; minCount?: number; signal?: AbortSignal; seq?: number }) => {
    const requestedLimit = opts?.minCount && !opts.append ? Math.min(Math.max(opts.minCount, 30), 100) : 30;
    const qs = new URLSearchParams();
    qs.set('limit', String(requestedLimit));
    if (opts?.cursor) qs.set('cursor', String(opts.cursor));
    if (opts?.cat) qs.set('category', opts.cat);
    if (opts?.q?.trim()) qs.set('q', opts.q.trim());

    let response = await api.get<AuditFeedResponse>(`/access/audit?${qs.toString()}`, opts?.signal ? { signal: opts.signal } : undefined);
    if (opts?.signal?.aborted || (opts?.seq !== undefined && opts.seq !== requestSeqRef.current)) return;

    if (!opts?.append && opts?.minCount && response.items.length < opts.minCount && response.hasMore && response.nextCursor) {
      let accumulated = [...response.items];
      let curCursor: number | null = response.nextCursor;
      let curHasMore: boolean = response.hasMore;
      while (accumulated.length < opts.minCount && curHasMore && curCursor) {
        if (opts?.signal?.aborted || (opts?.seq !== undefined && opts.seq !== requestSeqRef.current)) return;
        const pageQs = new URLSearchParams();
        pageQs.set('limit', String(Math.min(opts.minCount - accumulated.length, 100)));
        pageQs.set('cursor', String(curCursor));
        if (opts?.cat) pageQs.set('category', opts.cat);
        if (opts?.q?.trim()) pageQs.set('q', opts.q.trim());
        const nextPage = await api.get<AuditFeedResponse>(`/access/audit?${pageQs.toString()}`, opts?.signal ? { signal: opts.signal } : undefined);
        const seenIds = new Set(accumulated.map(item => item.id));
        accumulated = [...accumulated, ...nextPage.items.filter(item => !seenIds.has(item.id))];
        curCursor = nextPage.nextCursor;
        curHasMore = nextPage.hasMore;
        if (!nextPage.items.length) break;
      }
      response = { items: accumulated, nextCursor: curCursor, hasMore: curHasMore };
    }

    if (opts?.signal?.aborted || (opts?.seq !== undefined && opts.seq !== requestSeqRef.current)) return;
    setItems(prev => {
      if (opts?.append && prev) {
        const seen = new Set(prev.map(item => item.id));
        return [...prev, ...response.items.filter(item => !seen.has(item.id))];
      }
      return response.items;
    });
    setNextCursor(response.nextCursor);
    setHasMore(response.hasMore);
  }, []);

  useEffect(() => {
    const signature = `${category}|${urlQuery}`;
    if (lastFilterSignatureRef.current !== signature) {
      lastFilterSignatureRef.current = signature;
      pendingRestoreRef.current = null;
    }
    feedAbortRef.current?.abort();
    loadMoreAbortRef.current?.abort();
    loadMoreAbortRef.current = null;
    const controller = new AbortController();
    feedAbortRef.current = controller;
    const seq = ++requestSeqRef.current;
    setError('');
    setLoadMoreError('');
    setLoadingMore(false);
    setRefreshing(true);
    const minCount = pendingRestoreRef.current?.count;
    void fetchFeed({ cat: category, q: urlQuery, minCount, signal: controller.signal, seq })
      .catch(cause => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setError(getErrorMessage(cause));
      }).finally(() => {
        if (!controller.signal.aborted && seq === requestSeqRef.current) setRefreshing(false);
      });
    return () => {
      controller.abort();
    };
  }, [fetchFeed, category, urlQuery]);

  useEffect(() => {
    const saved = pendingRestoreRef.current;
    if (!items || !saved) return;
    pendingRestoreRef.current = null;
    try {
      sessionStorage.removeItem(stateKey);
    } catch {
      // Ignore storage failures.
    }
    for (const id of saved.openIds) {
      openEventNumbersRef.current.add(id);
      const node = detailsNodesRef.current.get(id);
      if (node) node.open = true;
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const main = document.getElementById('main-content');
        if (main) main.scrollTop = saved.scrollTop;
      });
    });
  }, [items, stateKey]);

  const canFollowTarget = (kind: AuditTargetKind): boolean => {
    if (kind === 'payment') return can('payments.read');
    if (kind === 'schedule') return can('schedules.read') && can('customers.read');
    if (kind === 'customer') return can('customers.read');
    if (kind === 'accounts') return can('accounts.manage');
    return can('organization.manage');
  };

  const handleOpenTarget = async (event: ReadableAuditEvent, part: AuditSubjectPart, idx: number) => {
    if (!part.targetKind || resolvingKey) return;
    const key = `${event.eventNumber}:${part.targetKind}:${idx}`;
    const recordOrigin = location.pathname + location.search;
    setResolvingKey(key);
    try {
      try {
        const main = document.getElementById('main-content');
        sessionStorage.setItem(
          stateKey,
          JSON.stringify({
            scrollTop: main?.scrollTop ?? 0,
            count: items?.length ?? 30,
            openIds: [...openEventNumbersRef.current],
          } satisfies StoredAuditFeedState),
        );
      } catch {
        // Ignore storage quota errors.
      }

      const target = await api.get<AuditResolvedTarget>(
        `/access/audit/${event.eventNumber}/target?kind=${encodeURIComponent(part.targetKind)}`,
      );

      if (target.kind === 'payment') {
        let txList = transactions;
        let existingTx = txList.find(t => t.id === target.transactionId);
        if (!existingTx) {
          const fresh = await refreshFinanceData();
          txList = fresh.transactions;
          existingTx = txList.find(t => t.id === target.transactionId);
        }
        const url = `/payments?tab=all${target.searchQuery ? `&q=${encodeURIComponent(target.searchQuery)}` : ''}`;
        if (existingTx && !hasPaymentDetail(existingTx) && existingTx.status !== 'cancelled' && can('payments.pair')) {
          navigate(url, { state: { openPairingTransactionId: existingTx.id, recordOrigin } });
        } else {
          navigate(url, { state: { openTransactionId: target.transactionId, recordOrigin } });
        }
        return;
      }

      if (target.kind === 'schedule') {
        if (!schedules.some(s => s.id === target.scheduleId)) await refreshFinanceData();
        navigate(`/customers/${encodeURIComponent(target.customerId)}?tab=schedules`, {
          state: { openScheduleId: target.scheduleId, recordOrigin },
        });
        return;
      }

      if (target.kind === 'customer') {
        navigate(`/customers/${encodeURIComponent(target.customerId)}${target.tab ? `?tab=${target.tab}` : ''}`, {
          state: { recordOrigin },
        });
        return;
      }

      if (target.kind === 'accounts') {
        navigate('/settings?tab=access');
        return;
      }

      navigate('/settings?tab=general');
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 403) {
        addToast('K cílovému záznamu nemáte oprávnění.', 'error');
      } else if (cause instanceof ApiError && cause.status === 404) {
        addToast('Cílový záznam již není dostupný.', 'info');
      } else {
        addToast(getErrorMessage(cause), 'error');
      }
    } finally {
      setResolvingKey(null);
    }
  };

  if (error) return (
    <ErrorState
      message={error}
      onRetry={() => {
        feedAbortRef.current?.abort();
        loadMoreAbortRef.current?.abort();
        const controller = new AbortController();
        feedAbortRef.current = controller;
        const seq = ++requestSeqRef.current;
        setError('');
        setLoadMoreError('');
        void fetchFeed({ cat: category, q: urlQuery, signal: controller.signal, seq })
          .catch(c => {
            if (!controller.signal.aborted && seq === requestSeqRef.current) {
              setError(getErrorMessage(c));
            }
          });
      }}
    />
  );
  if (!items) return <LoadingState compact />;

  const hasFilters = Boolean(category || searchInput.trim() || urlQuery.trim());

  return (
    <section className="panel overflow-hidden access-section-panel" aria-label="Důležité změny" aria-busy={refreshing}>
      {refreshing && <TopProgressBar label="Načítání změn…" />}
      <WorkspaceTableToolbar
        title="Důležité změny"
        count={items.length}
        onReset={hasFilters ? () => { setSearchInput(''); updateQueryParams({ cat: '', q: '' }); } : undefined}
      >
        <WorkspaceTableSearch
          id="audit-search"
          label="Hledat v důležitých změnách"
          placeholder="Hledat aktéra, doklad, účet…"
          value={searchInput}
          onChange={setSearchInput}
        />
        <FilterSelect
          aria-label="Filtrovat události podle oblasti"
          value={category}
          onChange={e => updateQueryParams({ cat: e.target.value as AuditCategory | '' })}
        >
          <option value="">Všechny oblasti</option>
          <option value="accounts">Účty a role</option>
          <option value="payments">Platby a párování</option>
          <option value="adjustments">Kredit, storna a slevy</option>
          <option value="organization">Organizace a doklady</option>
        </FilterSelect>
      </WorkspaceTableToolbar>

      {items.length === 0 ? (
        <div className="p-6">
          <EmptyState description={hasFilters ? 'Zkuste upravit hledaný výraz nebo kategorii.' : 'Po provedení změn v účtech, rolích, platbách či nastavení se zde zobrazí přehled.'}>
            {hasFilters ? 'Žádné události neodpovídají filtru' : 'Zatím nejsou evidované důležité změny'}
          </EmptyState>
        </div>
      ) : (
        <ul className="divide-y divide-rule">
          {items.map(event => {
            const formattedDateTime = new Date(event.createdAt).toLocaleString('cs-CZ', {
              day: 'numeric',
              month: 'numeric',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });
            return (
              <li key={event.id} className="access-audit-item">
                <div className="access-audit-main">
                  <div className="access-audit-headline">
                    <Badge variant={event.badgeTone} className="access-audit-badge">
                      {event.badgeLabel}
                    </Badge>
                    <span className="access-audit-title">{event.title}</span>
                  </div>

                  <div className="access-audit-meta">
                    {event.subjectParts.length > 0 && (
                      <>
                        {event.subjectParts.map((part, idx) => {
                          const clickable = Boolean(part.targetKind && canFollowTarget(part.targetKind));
                          return (
                            <React.Fragment key={idx}>
                              {idx > 0 && <span className="text-muted">,</span>}
                              {clickable ? (
                                <button
                                  type="button"
                                  className="access-audit-link"
                                  disabled={Boolean(resolvingKey)}
                                  onClick={() => void handleOpenTarget(event, part, idx)}
                                >
                                  {part.label}
                                </button>
                              ) : (
                                <span className="access-audit-subject">{part.label}</span>
                              )}
                            </React.Fragment>
                          );
                        })}
                        <span className="text-muted" aria-hidden="true">,</span>
                      </>
                    )}
                    <span className="access-audit-actor">
                      {event.actorName}
                      {event.actorRoleName && event.actorRoleName !== event.actorName ? ` (${event.actorRoleName})` : ''}
                    </span>
                    <span className="text-muted" aria-hidden="true">,</span>
                    <time dateTime={event.createdAt} className="access-audit-time tabular-nums">
                      {formattedDateTime}
                    </time>
                  </div>
                </div>

                <details
                  className="access-audit-details"
                  ref={node => {
                    if (node) detailsNodesRef.current.set(event.eventNumber, node);
                    else detailsNodesRef.current.delete(event.eventNumber);
                  }}
                  onToggle={e => {
                    if (e.currentTarget.open) openEventNumbersRef.current.add(event.eventNumber);
                    else openEventNumbersRef.current.delete(event.eventNumber);
                  }}
                >
                  <summary className="access-audit-toggle">
                    <span>{event.detailLabel}</span>
                    <ChevronDown className="access-audit-chevron" size={14} aria-hidden="true" />
                  </summary>

                  <div className="access-audit-detail-body">
                    {event.detailSummary && (
                      <p className="access-audit-detail-lead">{event.detailSummary}</p>
                    )}

                    {event.details.length > 0 && (
                      <dl className="access-audit-dl">
                        {event.details.map((item, idx) => (
                          <div key={idx} className="access-audit-dl-row">
                            <dt>{item.label}</dt>
                            <dd>
                              {item.before != null && item.after != null ? (
                                <span className="access-audit-diff">
                                  <span className="text-muted tabular-nums">{item.before}</span>
                                  <span className="access-audit-arrow" aria-hidden="true">→</span>
                                  <span className="font-medium text-ink tabular-nums">{item.after}</span>
                                </span>
                              ) : (
                                <span className="text-ink tabular-nums">{item.value ?? item.after ?? item.before ?? ''}</span>
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}

                    <p className="access-audit-record-id">Záznam #{event.eventNumber}</p>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && nextCursor && (
        <div className="p-3 border-t border-rule flex flex-col items-center gap-2 bg-surface-subtle">
          {loadMoreError && (
            <p role="alert" className="text-xs text-danger text-center">
              {loadMoreError}
            </p>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={loadingMore}
            onClick={() => {
              if (loadingMore || !nextCursor) return;
              loadMoreAbortRef.current?.abort();
              const controller = new AbortController();
              loadMoreAbortRef.current = controller;
              const seq = requestSeqRef.current;
              setLoadMoreError('');
              setLoadingMore(true);
              void fetchFeed({ cursor: nextCursor, append: true, cat: category, q: urlQuery, signal: controller.signal, seq })
                .catch(cause => {
                  if (controller.signal.aborted || seq !== requestSeqRef.current) return;
                  setLoadMoreError(getErrorMessage(cause));
                })
                .finally(() => {
                  if (loadMoreAbortRef.current === controller) {
                    setLoadingMore(false);
                  }
                });
            }}
          >
            Načíst starší události
          </Button>
        </div>
      )}
    </section>
  );
}
