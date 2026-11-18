import React, { useState } from 'react';
import { Shield, CheckCircle2, AlertCircle, UserCheck, KeyRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import type { TwoFactorSetupResponse } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';
import { Button } from '../ui/Button';

export const SecurityTab: React.FC = () => {
  const { user, setUser } = useAuth();
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isTwoFactorLoading, setIsTwoFactorLoading] = useState(false);
  const [qrCode, setQrCode] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [message, setMessage] = useState('');

  const startSetup = async () => {
    setIsTwoFactorLoading(true);
    setError('');
    try {
      const res = await api.post<TwoFactorSetupResponse>('/auth/2fa/setup', { password });
      setQrCode(res.qrCode);
      setSecret(res.secret);
    } catch (setupError: unknown) {
      setError(getErrorMessage(setupError, 'Nepodařilo se zahájit nastavení 2FA.'));
    } finally {
      setIsTwoFactorLoading(false);
    }
  };

  const handleEnable = async () => {
    setIsTwoFactorLoading(true);
    setError('');
    try {
      const result = await api.post<{ recoveryCodes: string[] }>('/auth/2fa/enable', { code });
      setRecoveryCodes(result.recoveryCodes);
      setSuccess(true);
      if (user) {
        setUser({ ...user, twoFactorEnabled: true });
      }
      setQrCode('');
      setSecret('');
      setPassword('');
    } catch (verificationError: unknown) {
      setError(getErrorMessage(verificationError, 'Nesprávný ověřovací kód.'));
    } finally {
      setIsTwoFactorLoading(false);
    }
  };

  const inputClass =
    'w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm';

  return (
    <div id="account-security" className="space-y-4">
      {error && (
        <p role="alert" className="p-3 rounded-panel border border-danger-border bg-danger-soft text-sm text-danger">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="p-3 rounded-panel border border-success-border bg-success-soft text-sm text-success">
          {message}
        </p>
      )}

      {/* Karta 1: Profil pokladníka */}
      <form
        noValidate
        className="panel form-panel space-y-4"
        onSubmit={async event => {
          event.preventDefault();
          if (fullName.trim().length < 2) {
            setError('Zadejte jméno alespoň o 2 znacích.');
            setMessage('');
            return;
          }
          setError('');
          setIsSavingProfile(true);
          try {
            const response = await api.post<{ user: NonNullable<typeof user> }>('/auth/profile', { fullName: fullName.trim() });
            setUser(response.user);
            setMessage('Jméno pro nové doklady bylo uloženo.');
          } catch (cause) {
            setError(getErrorMessage(cause));
          } finally {
            setIsSavingProfile(false);
          }
        }}
      >
        <h3 className="text-sm font-bold text-ink flex items-center gap-2 border-b border-rule pb-3">
          <UserCheck className="w-4 h-4 text-primary-ink" aria-hidden="true" />
          <span>Profil pokladníka</span>
        </h3>
        <div className="max-w-md space-y-1.5">
          <label htmlFor="profile-name" className="block text-sm font-medium text-ink-secondary">
            Jméno pokladníka na nových dokladech
          </label>
          <input
            id="profile-name"
            maxLength={100}
            value={fullName}
            onChange={event => setFullName(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="pt-3 border-t border-rule flex justify-end">
          <Button type="submit" isLoading={isSavingProfile}>
            Uložit jméno
          </Button>
        </div>
      </form>

      {/* Karta 2: Heslo a přístup */}
      <div className="panel form-panel space-y-4">
        <h3 className="text-sm font-bold text-ink flex items-center gap-2 border-b border-rule pb-3">
          <KeyRound className="w-4 h-4 text-primary-ink" aria-hidden="true" />
          <span>Zabezpečení účtu a změna hesla</span>
        </h3>

        <form
          noValidate
          className="space-y-4"
          onSubmit={async event => {
            event.preventDefault();
            if (!password) {
              setMessage('');
              setError('Zadejte současné heslo.');
              return;
            }
            if (newPassword.length < 12) {
              setMessage('');
              setError('Heslo musí mít alespoň 12 znaků.');
              return;
            }
            if (newPassword !== confirmPassword) {
              setMessage('');
              setError('Nová hesla se neshodují.');
              return;
            }
            setError('');
            setIsChangingPassword(true);
            try {
              await api.post('/auth/password', { currentPassword: password, newPassword });
              setPassword('');
              setNewPassword('');
              setConfirmPassword('');
              setMessage('Heslo bylo změněno. Ostatní relace byly odhlášeny.');
            } catch (cause) {
              setError(getErrorMessage(cause));
            } finally {
              setIsChangingPassword(false);
            }
          }}
        >
          <div className="form-grid">
            <div className="md:col-span-2 max-w-md">
              <label htmlFor="security-password" className="block text-sm font-medium text-ink-secondary mb-1.5">
                Současné heslo pro změnu zabezpečení
              </label>
              <input
                id="security-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="security-new-password" className="block text-sm font-medium text-ink-secondary mb-1.5">
                Nové heslo (alespoň 12 znaků)
              </label>
              <input
                id="security-new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={event => setNewPassword(event.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="security-confirm-password" className="block text-sm font-medium text-ink-secondary mb-1.5">
                Potvrzení nového hesla
              </label>
              <input
                id="security-confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={event => setConfirmPassword(event.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="pt-3 border-t border-rule flex justify-end">
            <Button type="submit" disabled={!password} isLoading={isChangingPassword}>
              Změnit heslo
            </Button>
          </div>
        </form>
      </div>

      {/* Karta 3: Dvoufázové ověření (2FA) */}
      <div className="panel form-panel space-y-4">
        <h3 className="text-sm font-bold text-ink flex items-center gap-2 border-b border-rule pb-3">
          <Shield className="w-4 h-4 text-primary-ink" aria-hidden="true" />
          <span>Dvoufázové ověření (2FA)</span>
        </h3>

        {recoveryCodes.length > 0 && (
          <div className="p-4 border border-warning-border bg-warning-soft rounded-control text-sm">
            <p className="font-semibold text-warning">
              Uložte obnovovací kódy na bezpečné místo. Každý lze použít jednou; znovu se nezobrazí.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 tabular-nums my-3 text-ink">
              {recoveryCodes.map(value => (
                <code key={value}>{value}</code>
              ))}
            </div>
            <Button onClick={() => setRecoveryCodes([])}>Kódy mám uložené</Button>
          </div>
        )}

        {user?.twoFactorEnabled ? (
          <div className="bg-success-soft border border-success-border rounded-control p-4 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h4 className="text-sm font-semibold text-success">Dvoufázové ověření (2FA) je aktivní</h4>
              <p className="text-sm text-success mt-1">
                Váš účet je chráněn silným zabezpečením. Při každém přihlášení je vyžadován unikátní kód z vaší mobilní aplikace.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="bg-surface-subtle border border-rule rounded-control p-4 space-y-3">
              <div>
                <h4 className="text-sm font-semibold text-ink">Dvoufázové ověření (2FA) není aktivní</h4>
                <p className="text-sm text-ink-secondary mt-1">
                  Důrazně doporučujeme zapnout dvoufázové ověření pro zvýšení bezpečnosti vašich dat. Nejprve zadejte současné heslo výše a použijte aplikaci jako Google Authenticator nebo Authy.
                </p>
              </div>

              {!qrCode ? (
                <Button
                  onClick={startSetup}
                  disabled={!password}
                  isLoading={isTwoFactorLoading}
                  loadingText="Generování..."
                >
                  Zabezpečit účet pomocí 2FA
                </Button>
              ) : (
                <div className="bg-surface border border-rule rounded-control p-5 max-w-md">
                  <h5 className="text-sm font-semibold text-ink mb-2">1. Naskenujte QR kód</h5>
                  <p className="text-xs text-muted mb-4">
                    Otevřete svou authenticator aplikaci a naskenujte tento kód. Případně zadejte klíč manuálně: <br />
                    <code className="bg-surface-raised px-1.5 py-0.5 rounded tabular-nums font-semibold text-primary-ink mt-1 inline-block">
                      {secret}
                    </code>
                  </p>
                  <div className="bg-surface p-2 border border-rule rounded-control inline-block mb-5">
                    <img src={qrCode} alt="2FA QR Code" className="w-48 h-48" />
                  </div>

                  <h5 className="text-sm font-semibold text-ink mb-2">2. Zadejte vygenerovaný kód</h5>
                  <p className="text-xs text-muted mb-3">
                    Pro dokončení nastavení zadejte 6místný kód, který se právě zobrazuje ve vaší aplikaci.
                  </p>

                  {error && (
                    <div className="mb-3 p-2 bg-danger-soft border border-danger-border rounded text-danger text-xs flex items-center gap-1">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" /> {error}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      value={code}
                      onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="flex-1 px-3 py-1.5 bg-surface border border-rule-strong form-control focus:border-primary tabular-nums text-center text-base"
                    />
                    <Button
                      onClick={handleEnable}
                      disabled={code.length !== 6}
                      isLoading={isTwoFactorLoading}
                      loadingText="Ověřování..."
                    >
                      Potvrdit
                    </Button>
                  </div>
                </div>
              )}

              {success && (
                <div className="p-3 bg-success-soft border border-success-border rounded-control flex items-center gap-2 text-success text-sm font-medium">
                  <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" /> 2FA bylo úspěšně aktivováno!
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
