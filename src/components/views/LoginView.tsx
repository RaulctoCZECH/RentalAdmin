import React, { useState, useEffect } from 'react';
import { Lock, Mail, KeyRound, Loader2, AlertCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import type { AuthLoginResponse, AuthSuccessResponse } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';

export const LoginView: React.FC = () => {
  const { login } = useAuth();
  
  const [email, setEmail] = useState('admin@admin.cz');
  const [password, setPassword] = useState('admin123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isRegister, setIsRegister] = useState(false);
  
  // 2FA state
  const [requires2fa, setRequires2fa] = useState(false);
  const [tempToken, setTempToken] = useState('');
  const [code, setCode] = useState('');

  // Handle 2FA auto-submit
  useEffect(() => {
    if (requires2fa && code.length === 6) {
      handle2FASubmit();
    }
  }, [code, requires2fa]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (isRegister) {
        const res = await api.post<Pick<AuthSuccessResponse, 'status'>>('/auth/register', { email, password });
        if (res.status === 'success') {
          // Immediately login
          const loginRes = await api.post<AuthLoginResponse>('/auth/login', { email, password });
          if (loginRes.status === 'success') login(loginRes.user);
        }
      } else {
        const res = await api.post<AuthLoginResponse>('/auth/login', { email, password });
        if (res.status === '2fa_required') {
          setTempToken(res.tempToken);
          setRequires2fa(true);
        } else if (res.status === 'success') {
          login(res.user);
        }
      }
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Chyba při přihlášení'));
    } finally {
      setLoading(false);
    }
  };

  const handle2FASubmit = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await api.post<AuthSuccessResponse>('/auth/2fa/verify', { tempToken, code });
      if (res.status === 'success') {
        login(res.user);
      }
    } catch (error: unknown) {
      setError(getErrorMessage(error, 'Nesprávný kód'));
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-slate-800 rounded-xl shadow-2xl overflow-hidden border border-slate-700 relative">
        <div className="p-8">
          <div className="text-center mb-8">
            <div className="w-12 h-12 bg-blue-500/20 rounded-xl flex items-center justify-center mx-auto mb-4 border border-blue-500/30">
              {requires2fa ? <KeyRound className="w-6 h-6 text-blue-400" /> : <Lock className="w-6 h-6 text-blue-400" />}
            </div>
            <h2 className="text-2xl font-bold text-white mb-2">
              {requires2fa ? 'Dvoufázové ověření' : (isRegister ? 'Registrace administrátora' : 'Přihlášení')}
            </h2>
            <p className="text-slate-400 text-sm">
              {requires2fa 
                ? 'Zadejte 6místný kód z vaší autentizační aplikace' 
                : 'Přístup do systému Rental Management'}
            </p>
          </div>

          {!requires2fa && !isRegister && (
            <div className="mb-5 p-3 bg-slate-700/50 border border-slate-600/60 rounded-lg flex items-center justify-between text-xs text-slate-300">
              <div>
                <span className="text-slate-400">Přístup: </span>
                <span className="font-mono text-blue-400 font-semibold">admin@admin.cz</span> / <span className="font-mono text-blue-400 font-semibold">admin123</span>
              </div>
              <button
                type="button"
                onClick={() => { setEmail('admin@admin.cz'); setPassword('admin123'); setError(''); }}
                className="px-2 py-1 bg-slate-600 hover:bg-slate-500 text-white rounded text-xs font-medium transition-colors"
              >
                Vyplnit
              </button>
            </div>
          )}

          {error && (
            <div className="mb-6 p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg flex items-center gap-2 text-rose-400 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!requires2fa ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">Email nebo uživatel</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Mail className="h-4 w-4 text-slate-500" />
                  </div>
                  <input
                    type="text"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="block w-full pl-10 pr-3 py-2 border border-slate-600 rounded-lg bg-slate-700/50 text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-shadow"
                    placeholder="admin@admin.cz nebo admin"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">Heslo</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-4 w-4 text-slate-500" />
                  </div>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="block w-full pl-10 pr-3 py-2 border border-slate-600 rounded-lg bg-slate-700/50 text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-shadow"
                    placeholder="••••••••"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex justify-center items-center py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : (isRegister ? 'Zaregistrovat se' : 'Přihlásit se')}
              </button>

              <div className="text-center mt-4">
                <button
                  type="button"
                  onClick={() => { setIsRegister(!isRegister); setError(''); }}
                  className="text-xs text-slate-600 hover:text-white transition-colors"
                >
                  {isRegister ? 'Zpět na přihlášení' : 'První spuštění? Vytvořit účet'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5 text-center">Kód z aplikace</label>
                <input
                  type="text"
                  required
                  autoFocus
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  className="block w-full text-center text-3xl tracking-widest py-3 border border-slate-600 rounded-lg bg-slate-700/50 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-shadow"
                  placeholder="000000"
                />
              </div>

              <button
                onClick={handle2FASubmit}
                disabled={loading || code.length !== 6}
                className="w-full flex justify-center items-center py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Ověřit'}
              </button>
              
              <div className="text-center mt-4">
                <button
                  type="button"
                  onClick={() => { setRequires2fa(false); setCode(''); setTempToken(''); setPassword(''); }}
                  className="text-xs text-slate-600 hover:text-white transition-colors"
                >
                  Zpět na přihlášení
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
