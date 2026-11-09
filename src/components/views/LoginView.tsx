import React, { useState } from 'react';
import { Lock, KeyRound, Loader2, AlertCircle, Info } from 'lucide-react';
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
  const fieldClass = 'block w-full px-3 py-2 border border-slate-500 rounded-lg bg-slate-700/50 text-white focus:outline-none focus:ring-2 focus:ring-blue-400';
  return <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
    <div className="max-w-md w-full bg-slate-800 rounded-xl shadow-2xl border border-slate-700 p-6 sm:p-8">
      <div className="text-center mb-6">
        <div className="flex justify-center mb-3 text-blue-300">{requires2fa ? <KeyRound /> : <Lock />}</div>
        {import.meta.env.DEV && <span className="text-xs text-amber-300">VÝVOJOVÉ PROSTŘEDÍ</span>}
        <h1 className="text-2xl font-bold text-white mt-2">{requires2fa ? 'Dvoufázové ověření' : 'Přihlášení'}</h1>
        <p className="text-slate-300 text-sm mt-2">{requires2fa ? 'Zadejte kód z aplikace nebo jednorázový obnovovací kód.' : 'Interní systém správy pronájmů a plateb.'}</p>
      </div>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <p role="alert" className="p-3 bg-rose-500/10 border border-rose-400/40 rounded text-rose-200 text-sm flex gap-2"><AlertCircle className="w-4 h-4 shrink-0" />{error}</p>}
        {requires2fa ? <div>
          <label htmlFor="login-code" className="block text-sm text-slate-200 mb-1.5">Ověřovací nebo obnovovací kód</label>
          <input id="login-code" required autoFocus autoComplete="one-time-code" maxLength={40} value={code} onChange={event => setCode(event.target.value.trim())} className={fieldClass} />
        </div> : <>
          <div><label htmlFor="login-email" className="block text-sm text-slate-200 mb-1.5">E-mail nebo uživatel</label><input id="login-email" required autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} className={fieldClass} /></div>
          <div><label htmlFor="login-password" className="block text-sm text-slate-200 mb-1.5">Heslo</label><input id="login-password" type="password" required autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} className={fieldClass} /></div>
        </>}
        <button type="submit" disabled={loading} className="w-full py-2.5 rounded-lg font-medium bg-primary hover:bg-primary-hover text-white disabled:opacity-50 inline-flex justify-center gap-2">{loading && <Loader2 className="w-5 h-5 animate-spin" />}{requires2fa ? 'Ověřit' : 'Přihlásit se'}</button>
        {requires2fa && <button type="button" onClick={() => { setTempToken(''); setCode(''); setError(''); }} className="w-full text-sm text-slate-200 hover:text-white">Zpět na přihlášení</button>}
      </form>
      {!requires2fa && <p className="flex items-start gap-2 text-xs text-slate-300 mt-5"><Info className="w-4 h-4 shrink-0" />Přístup přiděluje správce. Přihlašovací údaje se na této stránce nezveřejňují.</p>}
    </div>
  </div>;
};
