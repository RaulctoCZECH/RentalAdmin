import React, { useState } from 'react';
import { Shield, CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import type { TwoFactorSetupResponse } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';
import { Button } from '../ui/Button';

export const SecurityTab: React.FC = () => {
  const { user, setUser } = useAuth();
  const [loading, setLoading] = useState(false);
  const [qrCode, setQrCode] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const startSetup = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.post<TwoFactorSetupResponse>('/auth/2fa/setup');
      setQrCode(res.qrCode);
      setSecret(res.secret);
    } catch (setupError: unknown) {
      setError(getErrorMessage(setupError, 'Nepodařilo se zahájit nastavení 2FA.'));
    } finally {
      setLoading(false);
    }
  };

  const handleEnable = async () => {
    setLoading(true);
    setError('');
    try {
      await api.post('/auth/2fa/enable', { secret, code });
      setSuccess(true);
      if (user) {
        setUser({ ...user, twoFactorEnabled: true });
      }
      setQrCode('');
      setSecret('');
    } catch (verificationError: unknown) {
      setError(getErrorMessage(verificationError, 'Nesprávný ověřovací kód.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-md border border-slate-200 shadow-sm p-6">
      <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2 mb-4">
        <Shield className="w-5 h-5 text-blue-600" /> Zabezpečení účtu
      </h3>
      
      {user?.twoFactorEnabled ? (
        <div className="bg-emerald-50 border border-emerald-200 rounded-md p-4 flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <h4 className="font-semibold text-emerald-900">Dvoufázové ověření (2FA) je aktivní</h4>
            <p className="text-sm text-emerald-700 mt-1">
              Váš účet je chráněn silným zabezpečením. Při každém přihlášení je vyžadován unikátní kód z vaší mobilní aplikace.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-md p-4">
            <h4 className="font-semibold text-slate-800">Dvoufázové ověření (2FA) není aktivní</h4>
            <p className="text-sm text-slate-600 mt-1 mb-4">
              Důrazně doporučujeme zapnout dvoufázové ověření pro zvýšení bezpečnosti vašich dat. Budete potřebovat aplikaci jako Google Authenticator nebo Authy.
            </p>
            
            {!qrCode ? (
              <Button
                onClick={startSetup}
                isLoading={loading}
                loadingText="Generování..."
                className="flex items-center gap-2"
              >
                Zabezpečit účet pomocí 2FA
              </Button>
            ) : (
              <div className="bg-white border border-slate-200 rounded-md p-6 max-w-md mt-4">
                <h5 className="font-bold text-slate-800 mb-2">1. Naskenujte QR kód</h5>
                <p className="text-xs text-slate-500 mb-4">
                  Otevřete svou authenticator aplikaci a naskenujte tento kód. Případně zadejte klíč manuálně: <br/>
                  <code className="bg-slate-100 px-1 py-0.5 rounded font-mono font-bold text-blue-600 mt-1 inline-block">{secret}</code>
                </p>
                <div className="bg-white p-2 border border-slate-200 rounded-md inline-block mb-6">
                  <img src={qrCode} alt="2FA QR Code" className="w-48 h-48" />
                </div>
                
                <h5 className="font-bold text-slate-800 mb-2">2. Zadejte vygenerovaný kód</h5>
                <p className="text-xs text-slate-500 mb-2">
                  Pro dokončení nastavení zadejte 6místný kód, který se právě zobrazuje ve vaší aplikaci.
                </p>
                
                {error && (
                  <div className="mb-3 p-2 bg-rose-50 border border-rose-200 rounded text-rose-700 text-xs flex items-center gap-1">
                    <AlertCircle className="w-4 h-4 shrink-0" /> {error}
                  </div>
                )}
                
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={code}
                    onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="flex-1 px-3 py-2 border border-slate-300 rounded focus:border-blue-500 focus:outline-none tracking-widest font-mono text-center text-lg"
                  />
                  <Button
                    onClick={handleEnable}
                    disabled={code.length !== 6}
                    isLoading={loading}
                    loadingText="Ověřování..."
                  >
                    Potvrdit
                  </Button>
                </div>
              </div>
            )}
            
            {success && (
              <div className="mt-4 p-3 bg-emerald-50 border border-emerald-200 rounded flex items-center gap-2 text-emerald-800 text-sm font-medium">
                <CheckCircle2 className="w-5 h-5 shrink-0" /> 2FA bylo úspěšně aktivováno!
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
