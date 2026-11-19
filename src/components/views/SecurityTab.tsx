import React, { useEffect, useRef, useState } from 'react';
import { Shield, CheckCircle2, UserCheck, KeyRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import type { TwoFactorSetupResponse } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';
import { Button } from '../ui/Button';
import { useSettingsDraftGuard } from './useSettingsDraftGuard';

function SecurityFeedback({ error, message, id }: { error?: string; message?: string; id?: string }) {
  return (
    <>
      {error && (
        <p id={id} role="alert" className="p-3 rounded-control border border-danger-border bg-danger-soft text-sm text-danger">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="p-3 rounded-control border border-success-border bg-success-soft text-sm text-success">
          {message}
        </p>
      )}
    </>
  );
}

export const SecurityTab: React.FC = () => {
  const { user, setUser } = useAuth();
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isTwoFactorLoading, setIsTwoFactorLoading] = useState(false);
  const [qrCode, setQrCode] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileMessage, setProfileMessage] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');
  const [twoFactorError, setTwoFactorError] = useState('');
  const [password, setPassword] = useState('');
  const [twoFactorPassword, setTwoFactorPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  useSettingsDraftGuard(fullName !== (user?.fullName || '') || Boolean(newPassword || confirmPassword || qrCode || recoveryCodes.length));
  const setupHeading = useRef<HTMLHeadingElement>(null);
  const recoveryHeading = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (qrCode) setupHeading.current?.focus();
  }, [qrCode]);
  useEffect(() => {
    if (recoveryCodes.length > 0) recoveryHeading.current?.focus();
  }, [recoveryCodes]);

  const startSetup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!twoFactorPassword || isTwoFactorLoading) return;
    setIsTwoFactorLoading(true);
    setTwoFactorError('');
    try {
      const res = await api.post<TwoFactorSetupResponse>('/auth/2fa/setup', { password: twoFactorPassword });
      setQrCode(res.qrCode);
      setSecret(res.secret);
      setTwoFactorPassword('');
    } catch (setupError: unknown) {
      setTwoFactorError(getErrorMessage(setupError, 'Nepodařilo se zahájit nastavení 2FA.'));
    } finally {
      setIsTwoFactorLoading(false);
    }
  };

  const handleEnable = async (event: React.FormEvent) => {
    event.preventDefault();
    if (code.length !== 6 || isTwoFactorLoading) return;
    setIsTwoFactorLoading(true);
    setTwoFactorError('');
    try {
      const result = await api.post<{ recoveryCodes: string[] }>('/auth/2fa/enable', { code });
      setRecoveryCodes(result.recoveryCodes);
      setUser(current => current && { ...current, twoFactorEnabled: true });
      setQrCode('');
      setSecret('');
      setCode('');
    } catch (verificationError: unknown) {
      setTwoFactorError(getErrorMessage(verificationError, 'Nesprávný ověřovací kód.'));
    } finally {
      setIsTwoFactorLoading(false);
    }
  };

  const inputClass =
    'w-full px-3 py-1.5 bg-surface border border-rule-strong form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm';

  return (
    <div id="account-security" className="space-y-4">
      {/* Karta 1: Profil pokladníka */}
      <form
        noValidate
        className="panel form-panel space-y-4"
        onSubmit={async event => {
          event.preventDefault();
          if (isSavingProfile) return;
          setProfileMessage('');
          if (fullName.trim().length < 2) {
            setProfileError('Zadejte jméno alespoň o 2 znacích.');
            return;
          }
          setProfileError('');
          setIsSavingProfile(true);
          try {
            const response = await api.post<{ user: NonNullable<typeof user> }>('/auth/profile', { fullName: fullName.trim() });
            setUser(response.user);
            setFullName(response.user.fullName || '');
            setProfileMessage('Jméno pro nové doklady bylo uloženo.');
          } catch (cause) {
            setProfileError(getErrorMessage(cause));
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
            readOnly={isSavingProfile}
            autoComplete="name"
            aria-describedby={profileError ? 'profile-error' : undefined}
            aria-invalid={Boolean(profileError) || undefined}
            onChange={event => { setFullName(event.target.value); setProfileError(''); }}
            className={inputClass}
          />
        </div>
        <SecurityFeedback id="profile-error" error={profileError} message={profileMessage} />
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
            if (isChangingPassword) return;
            setPasswordMessage('');
            if (!password) {
              setPasswordError('Zadejte současné heslo.');
              return;
            }
            if (newPassword.length < 12) {
              setPasswordError('Heslo musí mít alespoň 12 znaků.');
              return;
            }
            if (newPassword !== confirmPassword) {
              setPasswordError('Nová hesla se neshodují.');
              return;
            }
            setPasswordError('');
            setIsChangingPassword(true);
            try {
              await api.post('/auth/password', { currentPassword: password, newPassword });
              setPassword('');
              setNewPassword('');
              setConfirmPassword('');
              setPasswordMessage('Heslo bylo změněno. Ostatní relace byly odhlášeny.');
            } catch (cause) {
              setPasswordError(getErrorMessage(cause));
            } finally {
              setIsChangingPassword(false);
            }
          }}
        >
          <div className="form-grid">
            <div className="md:col-span-2 max-w-md">
              <label htmlFor="security-password" className="block text-sm font-medium text-ink-secondary mb-1.5">
                Současné heslo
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
          <SecurityFeedback error={passwordError} message={passwordMessage} />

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
            <p ref={recoveryHeading} tabIndex={-1} className="font-semibold text-warning">
              Uložte obnovovací kódy na bezpečné místo. Každý lze použít jednou a znovu se nezobrazí.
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
                Při přihlášení použijte kód z ověřovací aplikace nebo jeden z obnovovacích kódů.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="bg-surface-subtle border border-rule rounded-control p-4 space-y-3">
              <div>
                <h4 className="text-sm font-semibold text-ink">Dvoufázové ověření (2FA) není aktivní</h4>
                <p className="text-sm text-ink-secondary mt-1">
                  Pro aktivaci použijte současné heslo a ověřovací aplikaci, například Google Authenticator.
                </p>
              </div>

              {!qrCode ? (
                <form onSubmit={startSetup} className="space-y-3">
                  <div className="max-w-md space-y-1.5">
                    <label htmlFor="setup-2fa-password" className="block text-sm font-medium text-ink-secondary">Současné heslo pro ověření</label>
                    <input
                      id="setup-2fa-password"
                      type="password"
                      autoComplete="current-password"
                      value={twoFactorPassword}
                      onChange={event => { setTwoFactorPassword(event.target.value); setTwoFactorError(''); }}
                      className={inputClass}
                    />
                  </div>
                  <SecurityFeedback error={twoFactorError} />
                  <Button type="submit" disabled={!twoFactorPassword} isLoading={isTwoFactorLoading} loadingText="Připravuji ověření…">
                    Zabezpečit účet pomocí 2FA
                  </Button>
                </form>
              ) : (
                <div className="bg-surface border border-rule rounded-control p-5 max-w-md">
                  <h5 ref={setupHeading} tabIndex={-1} className="text-sm font-semibold text-ink mb-2">1. Naskenujte QR kód</h5>
                  <p className="text-xs text-muted mb-4">
                    Naskenujte kód v ověřovací aplikaci nebo zadejte klíč ručně. <br />
                    <code className="bg-surface-raised px-1.5 py-0.5 rounded tabular-nums font-semibold text-primary-ink mt-1 inline-block wrap-anywhere">
                      {secret}
                    </code>
                  </p>
                  <div className="bg-surface p-2 border border-rule rounded-control inline-block max-w-full mb-5">
                    <img src={qrCode} alt="QR kód pro nastavení dvoufázového ověření" className="aspect-square h-auto w-48 max-w-full" />
                  </div>

                  <h5 className="text-sm font-semibold text-ink mb-2">2. Zadejte vygenerovaný kód</h5>
                  <p className="text-xs text-muted mb-3">
                    Pro dokončení nastavení zadejte 6místný kód, který se právě zobrazuje ve vaší aplikaci.
                  </p>

                  <form onSubmit={handleEnable} className="space-y-3">
                    <label htmlFor="setup-2fa-code" className="block text-sm font-medium text-ink-secondary">Ověřovací kód</label>
                    <div className="flex flex-wrap gap-2">
                      <input
                        id="setup-2fa-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={code}
                        aria-invalid={Boolean(twoFactorError) || undefined}
                        aria-describedby={twoFactorError ? 'setup-2fa-error' : undefined}
                        onChange={e => { setCode(e.target.value.replace(/\D/g, '')); setTwoFactorError(''); }}
                        placeholder="000000"
                        className="min-w-[6rem] flex-1 px-3 py-1.5 bg-surface border border-rule-strong form-control focus:border-primary tabular-nums text-center text-base"
                      />
                      <Button type="submit" disabled={code.length !== 6} isLoading={isTwoFactorLoading} loadingText="Ověřuji…">
                        Potvrdit
                      </Button>
                    </div>
                    <SecurityFeedback id="setup-2fa-error" error={twoFactorError} />
                  </form>
                </div>
              )}

            </div>
          </div>
        )}
      </div>
    </div>
  );
};
