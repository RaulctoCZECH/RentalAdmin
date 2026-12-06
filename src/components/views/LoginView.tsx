import { ThemeSwitcher } from '../ui/ThemeSwitcher';
import React, { useEffect, useRef, useState } from 'react';
import { Loader2, AlertCircle, Info, Layers, HardDrive, Users, CreditCard } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import type { AuthLoginResponse, AuthSuccessResponse } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';

type LoginError = { message: string; field?: 'email' | 'password' | 'code' | 'newPassword' | 'confirmPassword' };

export const LoginView: React.FC<{
  mode?: 'login' | 'reauth';
  banner?: React.ReactNode;
  footer?: React.ReactNode;
}> = ({ mode = 'login', banner, footer }) => {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<LoginError | null>(null);
  const [loading, setLoading] = useState(false);
  const [tempToken, setTempToken] = useState('');
  const [code, setCode] = useState('');
  const [passwordChangeToken, setPasswordChangeToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const requires2fa = Boolean(tempToken);
  const requiresPasswordChange = Boolean(passwordChangeToken);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const newPasswordInput = useRef<HTMLInputElement>(null);
  const confirmPasswordInput = useRef<HTMLInputElement>(null);
  const returningFromChallenge = useRef(false);

  useEffect(() => {
    if (mode === 'login') {
      document.title = 'Přihlášení | Správa pronájmů';
    }
  }, [mode]);

  const errorAttributes = (field: LoginError['field']) => ({
    'aria-invalid': error?.field === field || undefined,
    'aria-describedby': error?.field === field ? 'login-error' : undefined,
  });

  const resetToCredentials = () => {
    returningFromChallenge.current = true;
    setTempToken('');
    setCode('');
    setPasswordChangeToken('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    if (requiresPasswordChange) {
      if (newPassword.length < 12) {
        setError({ field: 'newPassword', message: 'Nové heslo musí mít alespoň 12 znaků.' });
        newPasswordInput.current?.focus();
        return;
      }
      if (newPassword !== confirmPassword) {
        setError({ field: 'confirmPassword', message: 'Nová hesla se neshodují.' });
        confirmPasswordInput.current?.focus();
        return;
      }
    } else if (requires2fa) {
      if (!code.trim()) {
        setError({ field: 'code', message: 'Zadejte ověřovací nebo obnovovací kód.' });
        codeInput.current?.focus();
        return;
      }
    } else if (!email.trim()) {
      setError({ field: 'email', message: 'Zadejte e-mail nebo uživatelské jméno.' });
      emailInput.current?.focus();
      return;
    } else if (!password) {
      setError({ field: 'password', message: 'Zadejte heslo.' });
      passwordInput.current?.focus();
      return;
    }

    setError(null);
    setLoading(true);
    try {
      if (requiresPasswordChange) {
        const res = await api.post<AuthSuccessResponse>('/auth/complete-initial-password', {
          tempToken: passwordChangeToken,
          newPassword,
        });
        login(res.user);
      } else if (requires2fa) {
        const res = await api.post<AuthLoginResponse>('/auth/2fa/verify', { tempToken, code });
        if (res.status === 'password_change_required') {
          setTempToken('');
          setCode('');
          setPasswordChangeToken(res.tempToken);
        } else if (res.status === 'success') {
          login(res.user);
        }
      } else {
        const res = await api.post<AuthLoginResponse>('/auth/login', { email, password });
        if (res.status === '2fa_required') {
          setTempToken(res.tempToken);
          setPassword('');
        } else if (res.status === 'password_change_required') {
          setPasswordChangeToken(res.tempToken);
          setPassword('');
        } else {
          login(res.user);
        }
      }
    } catch (cause) {
      setError({
        message: getErrorMessage(cause, 'Přihlášení se nezdařilo.'),
        field: requiresPasswordChange ? 'newPassword' : requires2fa ? 'code' : undefined,
      });
    } finally {
      setLoading(false);
    }
  };

  const fieldClass = 'block w-full px-3 py-2 border border-field-border rounded-control bg-surface text-ink';
  const headingContent = (
    <div className={mode === 'reauth' ? 'mb-5' : 'mb-8'}>
      <h1 className="text-ink">
        {requiresPasswordChange ? 'Nastavení vlastního hesla' : requires2fa ? 'Dvoufázové ověření' : 'Přihlášení'}
      </h1>
      {requiresPasswordChange && (
        <p className="text-muted text-sm mt-3">
          Před vstupem do evidence si nastavte vlastní heslo o délce alespoň 12 znaků.
        </p>
      )}
      {!requiresPasswordChange && requires2fa && (
        <p className="text-muted text-sm mt-3">Zadejte kód z aplikace nebo jednorázový obnovovací kód.</p>
      )}
    </div>
  );

  const formContent = (
    <form noValidate onChange={() => { if (error) setError(null); }} onSubmit={handleSubmit} className={mode === 'reauth' ? 'space-y-4' : 'space-y-5'}>
      {error && (
        <p id="login-error" role="alert" className="p-3 bg-danger-soft border border-danger-border rounded-control text-danger text-sm flex gap-2">
          <AlertCircle aria-hidden="true" className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error.message}</span>
        </p>
      )}
      {requiresPasswordChange ? (
        <>
          <div>
            <label htmlFor="initial-new-password" className="block text-sm text-ink-secondary mb-2 font-medium">
              Nové heslo (alespoň 12 znaků)
            </label>
            <input
              ref={newPasswordInput}
              id="initial-new-password"
              type="password"
              autoFocus
              autoComplete="new-password"
              value={newPassword}
              onChange={event => setNewPassword(event.target.value)}
              className={fieldClass}
              {...errorAttributes('newPassword')}
            />
          </div>
          <div>
            <label htmlFor="initial-confirm-password" className="block text-sm text-ink-secondary mb-2 font-medium">
              Potvrzení nového hesla
            </label>
            <input
              ref={confirmPasswordInput}
              id="initial-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={event => setConfirmPassword(event.target.value)}
              className={fieldClass}
              {...errorAttributes('confirmPassword')}
            />
          </div>
        </>
      ) : requires2fa ? (
        <div>
          <label htmlFor="login-code" className="block text-sm text-ink-secondary mb-2 font-medium">
            Ověřovací nebo obnovovací kód
          </label>
          <input
            ref={codeInput}
            id="login-code"
            autoFocus
            autoComplete="one-time-code"
            maxLength={40}
            value={code}
            onChange={event => setCode(event.target.value.trim())}
            className={fieldClass}
            {...errorAttributes('code')}
          />
        </div>
      ) : (
        <>
          <div>
            <label htmlFor="login-email" className="block text-sm text-ink-secondary mb-2 font-medium">
              E-mail nebo uživatelské jméno
            </label>
            <input
              ref={emailInput}
              id="login-email"
              name="email"
              data-initial-focus={mode === 'reauth' ? 'true' : undefined}
              autoComplete="username"
              value={email}
              onChange={event => setEmail(event.target.value)}
              className={fieldClass}
              {...errorAttributes('email')}
            />
          </div>
          <div>
            <label htmlFor="login-password" className="block text-sm text-ink-secondary mb-2 font-medium">
              Heslo
            </label>
            <input
              ref={passwordInput}
              id="login-password"
              name="password"
              type="password"
              autoFocus={returningFromChallenge.current}
              autoComplete="current-password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              className={fieldClass}
              {...errorAttributes('password')}
            />
          </div>
        </>
      )}
      <button
        type="submit"
        disabled={loading}
        className="w-full py-2.5 rounded-control font-medium bg-primary hover:bg-primary-hover text-on-solid inline-flex items-center justify-center gap-2 min-h-11"
      >
        {loading && <Loader2 aria-hidden="true" className="w-5 h-5 animate-spin" />}
        {requiresPasswordChange ? 'Uložit heslo a vstoupit' : requires2fa ? 'Ověřit' : 'Přihlásit se'}
      </button>
      {(requires2fa || requiresPasswordChange) && (
        <button
          type="button"
          disabled={loading}
          onClick={resetToCredentials}
          className="w-full text-sm text-ink-secondary hover:text-ink"
        >
          Zpět na přihlášení
        </button>
      )}
    </form>
  );

  if (mode === 'reauth') {
    return (
      <div className="min-h-full flex flex-col p-3 sm:p-6">
        <div className="my-auto mx-auto w-full max-w-md bg-surface border border-rule rounded-panel shadow-popover p-4 sm:p-6 space-y-4">
          {banner}
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-ink">Správa pronájmů</span>
            <ThemeSwitcher compact />
          </div>
          <div className="auth-form reauth-form">
            {headingContent}
            {formContent}
          </div>
          {footer}
        </div>
      </div>
    );
  }

  return (
    <div className="auth-layout">
      <section className="auth-intro" aria-label="Správa pronájmů a plateb">
        <div className="flex items-center gap-3 text-ink font-semibold">
          <div className="brand-mark"><Layers size="1.25rem" aria-hidden="true" /></div>
          Správa pronájmů
        </div>
        <div>
          <p className="auth-intro-headline">Pronájmy a platby na jednom místě.</p>
          <p>Interní systém pro evidenci zařízení, zákazníků a úhrad.</p>
        </div>
        <div className="auth-topics">
          <span className="flex items-center gap-2"><HardDrive size="1rem" aria-hidden="true" />Zařízení</span>
          <span className="flex items-center gap-2"><Users size="1rem" aria-hidden="true" />Zákazníci</span>
          <span className="flex items-center gap-2"><CreditCard size="1rem" aria-hidden="true" />Platby</span>
        </div>
      </section>
      <div className="auth-form-area">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-ink lg:invisible">
            <div className="brand-mark shrink-0"><Layers size="1.125rem" aria-hidden="true" /></div>
            <span>Správa pronájmů</span>
          </div>
          <ThemeSwitcher compact />
        </div>
        <div className="auth-form">
          {headingContent}
          {formContent}
          {!requires2fa && !requiresPasswordChange && (
            <p className="flex items-start gap-2 text-xs text-muted mt-6 leading-relaxed">
              <Info aria-hidden="true" className="w-4 h-4 shrink-0" />
              Přístup přiděluje správce. Přihlašovací údaje se na této stránce nezveřejňují.
            </p>
          )}
          {import.meta.env.DEV && <p className="text-xs text-warning mt-6">Vývojové prostředí</p>}
        </div>
      </div>
    </div>
  );
};
