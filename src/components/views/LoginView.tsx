import { ThemeSwitcher } from '../ui/ThemeSwitcher';
import React, { useState } from 'react';
import { Loader2, AlertCircle, Info, Layers, HardDrive, Users, CreditCard } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import type { AuthLoginResponse, AuthSuccessResponse } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';

export const LoginView: React.FC = () => {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tempToken, setTempToken] = useState('');
  const [code, setCode] = useState('');
  const requires2fa = Boolean(tempToken);
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    if (requires2fa) {
      if (!code.trim()) { setError('Zadejte ověřovací nebo obnovovací kód.'); return; }
    } else if (!email.trim()) {
      setError('Zadejte e-mail nebo uživatelské jméno.'); return;
    } else if (!password) {
      setError('Zadejte heslo.'); return;
    }
    setError(''); setLoading(true);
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
      setError(getErrorMessage(cause, 'Přihlášení se nezdařilo.'));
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
          <p className="text-muted text-sm mt-3">{requires2fa ? 'Zadejte kód z aplikace nebo jednorázový obnovovací kód.' : 'Interní systém správy pronájmů a plateb.'}</p>
        </div>
        <form noValidate onSubmit={handleSubmit} className="space-y-5">
          {error && <p role="alert" className="p-3 bg-danger-soft border border-danger-border rounded-lg text-danger text-sm flex gap-2"><AlertCircle aria-hidden="true" className="w-4 h-4 shrink-0" />{error}</p>}
          {requires2fa ? <div>
            <label htmlFor="login-code" className="block text-sm text-ink-secondary mb-2 font-medium">Ověřovací nebo obnovovací kód</label>
            <input id="login-code" autoFocus autoComplete="one-time-code" maxLength={40} aria-invalid={Boolean(error)} value={code} onChange={event => setCode(event.target.value.trim())} className={fieldClass} />
          </div> : <>
            <div><label htmlFor="login-email" className="block text-sm text-ink-secondary mb-2 font-medium">E-mail nebo uživatel</label><input id="login-email" autoComplete="username" aria-invalid={Boolean(error) && !email.trim()} value={email} onChange={event => setEmail(event.target.value)} className={fieldClass} /></div>
            <div><label htmlFor="login-password" className="block text-sm text-ink-secondary mb-2 font-medium">Heslo</label><input id="login-password" type="password" autoComplete="current-password" aria-invalid={Boolean(error) && !password} value={password} onChange={event => setPassword(event.target.value)} className={fieldClass} /></div>
          </>}
          <button type="submit" disabled={loading} className="w-full py-2.5 rounded-lg font-medium bg-primary hover:bg-primary-hover text-on-solid inline-flex items-center justify-center gap-2">{loading && <Loader2 aria-hidden="true" className="w-5 h-5 animate-spin" />}{requires2fa ? 'Ověřit' : 'Přihlásit se'}</button>
          {requires2fa && <button type="button" onClick={() => { setTempToken(''); setCode(''); setError(''); }} className="w-full text-sm text-ink-secondary hover:text-ink">Zpět na přihlášení</button>}
        </form>
        {!requires2fa && <p className="flex items-start gap-2 text-xs text-muted mt-6 leading-relaxed"><Info aria-hidden="true" className="w-4 h-4 shrink-0" />Přístup přiděluje správce. Přihlašovací údaje se na této stránce nezveřejňují.</p>}
        {import.meta.env.DEV && <p className="text-xs text-warning mt-6">Vývojové prostředí</p>}
      </div>
    </div>
  </div>;
};
