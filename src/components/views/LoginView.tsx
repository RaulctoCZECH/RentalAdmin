import { ThemeSwitcher } from '../ui/ThemeSwitcher';
import React, { useRef, useState } from 'react';
import { Loader2, AlertCircle, Info, Layers, HardDrive, Users, CreditCard } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import type { AuthLoginResponse, AuthSuccessResponse } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';

type LoginError = { message: string; field?: 'email' | 'password' | 'code' };

export const LoginView: React.FC = () => {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<LoginError | null>(null);
  const [loading, setLoading] = useState(false);
  const [tempToken, setTempToken] = useState('');
  const [code, setCode] = useState('');
  const requires2fa = Boolean(tempToken);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const returningFrom2fa = useRef(false);
  const errorAttributes = (field: LoginError['field']) => ({
    'aria-invalid': error?.field === field || undefined,
    'aria-describedby': error?.field === field ? 'login-error' : undefined,
  });
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    if (requires2fa) {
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
    setError(null); setLoading(true);
    try {
      if (requires2fa) {
        const res = await api.post<AuthSuccessResponse>('/auth/2fa/verify', { tempToken, code });
        login(res.user);
      } else {
        const res = await api.post<AuthLoginResponse>('/auth/login', { email, password });
        if (res.status === '2fa_required') { setTempToken(res.tempToken); setPassword(''); }
        else login(res.user);
      }
    } catch (cause) {
      setError({ message: getErrorMessage(cause, 'Přihlášení se nezdařilo.'), field: requires2fa ? 'code' : undefined });
    } finally { setLoading(false); }
  };
  const fieldClass = 'block w-full px-3 py-2 border border-field-border rounded-lg bg-surface text-ink';
  return <div className="auth-layout">
    <section className="auth-intro" aria-label="Správa pronájmů a plateb">
      <div className="flex items-center gap-3 text-ink font-semibold"><div className="brand-mark"><Layers size="1.25rem" aria-hidden="true" /></div>Správa pronájmů</div>
      <div>
        <h2>Pronájmy a platby na jednom místě.</h2>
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
        <span className="text-sm font-medium text-ink lg:invisible">Správa pronájmů</span>
        <ThemeSwitcher compact />
      </div>
      <div className="auth-form">
        <div className="mb-8">
          <h1 className="text-ink">{requires2fa ? 'Dvoufázové ověření' : 'Přihlášení'}</h1>
          {requires2fa && (
            <p className="text-muted text-sm mt-3">Zadejte kód z aplikace nebo jednorázový obnovovací kód.</p>
          )}
        </div>
        <form noValidate onSubmit={handleSubmit} className="space-y-5">
          {error && <p id="login-error" role="alert" className="p-3 bg-danger-soft border border-danger-border rounded-lg text-danger text-sm flex gap-2"><AlertCircle aria-hidden="true" className="w-4 h-4 shrink-0" />{error.message}</p>}
          {requires2fa ? <div>
            <label htmlFor="login-code" className="block text-sm text-ink-secondary mb-2 font-medium">Ověřovací nebo obnovovací kód</label>
            <input ref={codeInput} id="login-code" autoFocus autoComplete="one-time-code" maxLength={40} value={code} onChange={event => setCode(event.target.value.trim())} className={fieldClass} {...errorAttributes('code')} />
          </div> : <>
            <div><label htmlFor="login-email" className="block text-sm text-ink-secondary mb-2 font-medium">E-mail nebo uživatelské jméno</label><input ref={emailInput} id="login-email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} className={fieldClass} {...errorAttributes('email')} /></div>
            <div><label htmlFor="login-password" className="block text-sm text-ink-secondary mb-2 font-medium">Heslo</label><input ref={passwordInput} id="login-password" type="password" autoFocus={returningFrom2fa.current} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} className={fieldClass} {...errorAttributes('password')} /></div>
          </>}
          <button type="submit" disabled={loading} className="w-full py-2.5 rounded-lg font-medium bg-primary hover:bg-primary-hover text-on-solid inline-flex items-center justify-center gap-2">{loading && <Loader2 aria-hidden="true" className="w-5 h-5 animate-spin" />}{requires2fa ? 'Ověřit' : 'Přihlásit se'}</button>
          {requires2fa && <button type="button" disabled={loading} onClick={() => {
            returningFrom2fa.current = true;
            setTempToken('');
            setCode('');
            setError(null);
          }} className="w-full text-sm text-ink-secondary hover:text-ink">Zpět na přihlášení</button>}
        </form>
        {!requires2fa && <p className="flex items-start gap-2 text-xs text-muted mt-6 leading-relaxed"><Info aria-hidden="true" className="w-4 h-4 shrink-0" />Přístup přiděluje správce. Přihlašovací údaje se na této stránce nezveřejňují.</p>}
        {import.meta.env.DEV && <p className="text-xs text-warning mt-6">Vývojové prostředí</p>}
      </div>
    </div>
  </div>;
};


export function InvitationView({token}: {token:string}) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password !== confirmation) { setError('Hesla se neshodují.'); return; }
    setBusy(true); setError('');
    try {
      await api.post('/auth/accept-invitation',{token,password});
      setAccepted(true);
      window.history.replaceState(window.history.state,'',window.location.pathname);
    } catch (cause) { setError(getErrorMessage(cause)); }
    finally { setBusy(false); }
  }
  if (accepted) return <><p role="status" className="p-4 text-success">Účet je aktivní. Přihlaste se novým heslem.</p><LoginView/></>;
  return <main className="workspace-page p-4">
    <form className="panel mx-auto max-w-lg p-5 space-y-4" onSubmit={submit}>
      <h1 className="page-title">Přijmout pozvánku</h1>
      <label className="block">Nové heslo<input className="form-control w-full border border-field-border p-2" type="password" autoComplete="new-password" required minLength={12} value={password} onChange={event=>setPassword(event.target.value)}/></label>
      <label className="block">Potvrďte heslo<input className="form-control w-full border border-field-border p-2" type="password" autoComplete="new-password" required value={confirmation} onChange={event=>setConfirmation(event.target.value)}/></label>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <button className="page-action" disabled={busy}>Přijmout pozvánku</button>
    </form>
  </main>;
}
