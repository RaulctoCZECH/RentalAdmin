import React, { useEffect, useRef, useState } from 'react';
import { Shield, CheckCircle2, UserCheck, KeyRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import type { TwoFactorSetupResponse } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';
import { Badge } from '../ui/Badge';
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
  const { user, setUser, reauthenticationRequired } = useAuth();
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isTwoFactorLoading, setIsTwoFactorLoading] = useState(false);
  const [qrCode, setQrCode] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileMessage, setProfileMessage] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordErrorField, setPasswordErrorField] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');
  const [twoFactorError, setTwoFactorError] = useState('');
  const [twoFactorMessage, setTwoFactorMessage] = useState('');
  const [password, setPassword] = useState('');
  const [twoFactorPassword, setTwoFactorPassword] = useState('');
  const [showDisableTwoFactor, setShowDisableTwoFactor] = useState(false);
  const [disableTwoFactorPassword, setDisableTwoFactorPassword] = useState('');
  const [disableTwoFactorCode, setDisableTwoFactorCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const prevFullNameRef = useRef(user?.fullName || '');
  const wasReauthRef = useRef(reauthenticationRequired);
  const prevTwoFactorRef = useRef(Boolean(user?.twoFactorEnabled));

  useSettingsDraftGuard(
    fullName !== (user?.fullName || '')
    || Boolean(password || newPassword || confirmPassword || twoFactorPassword || qrCode || recoveryCodes.length || disableTwoFactorPassword || disableTwoFactorCode),
  );

  useEffect(() => {
    const serverName = user?.fullName || '';
    const wasPristine = fullName === prevFullNameRef.current;
    prevFullNameRef.current = serverName;
    if (wasPristine && fullName !== serverName) {
      setFullName(serverName);
    }
  }, [user?.fullName, fullName]);

  useEffect(() => {
    const enabled = Boolean(user?.twoFactorEnabled);
    if (prevTwoFactorRef.current !== enabled) {
      prevTwoFactorRef.current = enabled;
      setShowDisableTwoFactor(false);
      setDisableTwoFactorPassword('');
      setDisableTwoFactorCode('');
      setTwoFactorError('');
      if (enabled) {
        setQrCode('');
        setSecret('');
        setCode('');
        setTwoFactorPassword('');
      }
    }
  }, [user?.twoFactorEnabled]);

  useEffect(() => {
    if (wasReauthRef.current && !reauthenticationRequired) {
      setProfileError('');
      setPasswordError('');
      setPasswordErrorField('');
      setTwoFactorError('');
      if (qrCode) {
        setQrCode('');
        setSecret('');
        setCode('');
        setTwoFactorMessage('Relace byla obnovena. Pro dokončení zapnutí 2FA spusťte nastavení znovu a naskenujte nový QR kód.');
      }
    }
    wasReauthRef.current = reauthenticationRequired;
  }, [reauthenticationRequired, qrCode]);

  const setupHeading = useRef<HTMLHeadingElement>(null);
  const recoveryHeading = useRef<HTMLParagraphElement>(null);
  const disableHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (qrCode) setupHeading.current?.focus();
  }, [qrCode]);
  useEffect(() => {
    if (recoveryCodes.length > 0) recoveryHeading.current?.focus();
  }, [recoveryCodes]);
  useEffect(() => {
    if (showDisableTwoFactor) disableHeading.current?.focus();
  }, [showDisableTwoFactor]);

  const startSetup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!twoFactorPassword || isTwoFactorLoading) return;
    setIsTwoFactorLoading(true);
    setTwoFactorError('');
    setTwoFactorMessage('');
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
    setTwoFactorMessage('');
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

  const handleDisable = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!disableTwoFactorPassword || disableTwoFactorCode.trim().length < 6 || isTwoFactorLoading) return;
    setIsTwoFactorLoading(true);
    setTwoFactorError('');
    setTwoFactorMessage('');
    try {
      const result = await api.post<{ user: NonNullable<typeof user> }>('/auth/2fa/disable', {
        password: disableTwoFactorPassword,
        code: disableTwoFactorCode.trim(),
      });
      setUser(result.user);
      setShowDisableTwoFactor(false);
      setDisableTwoFactorPassword('');
      setDisableTwoFactorCode('');
      setRecoveryCodes([]);
      setTwoFactorMessage('Dvoufázové ověření (2FA) bylo vypnuto. Ostatní relace byly odhlášeny.');
    } catch (disableError: unknown) {
      setTwoFactorError(getErrorMessage(disableError, 'Nepodařilo se vypnout dvoufázové ověření.'));
    } finally {
      setIsTwoFactorLoading(false);
    }
  };

  const inputClass =
    'w-full px-3 py-1.5 bg-surface border border-field-border form-control focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm';

  return (
    <div id="account-security" className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
      <div className="space-y-4 min-w-0">
      {/* Karta 1: Můj profil */}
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
          <span>Můj profil</span>
        </h3>
        <div className="space-y-1.5">
          <label htmlFor="profile-name" className="block text-sm font-medium text-ink-secondary">
            Jméno na nových dokladech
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
          <span>Změna hesla</span>
        </h3>

        <form
          noValidate
          className="space-y-4"
          onSubmit={async event => {
            event.preventDefault();
            if (isChangingPassword) return;
            setPasswordMessage('');
            if (!password) {
              setPasswordErrorField('current');
              setPasswordError('Zadejte současné heslo.');
              return;
            }
            if (newPassword.length < 12) {
              setPasswordErrorField('new');
              setPasswordError('Heslo musí mít alespoň 12 znaků.');
              return;
            }
            if (newPassword !== confirmPassword) {
              setPasswordErrorField('confirmation');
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
              setPasswordErrorField('current');
              setPasswordError(getErrorMessage(cause));
            } finally {
              setIsChangingPassword(false);
            }
          }}
        >
          <div className="space-y-3">
            <div>
              <label htmlFor="security-password" className="block text-sm font-medium text-ink-secondary mb-1.5">
                Současné heslo
              </label>
              <input
                id="security-password"
                aria-invalid={Boolean(passwordError && passwordErrorField === 'current')}
                aria-describedby={passwordError && passwordErrorField === 'current' ? 'security-password-error' : undefined}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={event => { setPassword(event.target.value); setPasswordError(''); }}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="security-new-password" className="block text-sm font-medium text-ink-secondary mb-1.5">
                Nové heslo (alespoň 12 znaků)
              </label>
              <input
                id="security-new-password"
                aria-invalid={Boolean(passwordError && passwordErrorField === 'new')}
                aria-describedby={passwordError && passwordErrorField === 'new' ? 'security-password-error' : undefined}
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={event => { setNewPassword(event.target.value); setPasswordError(''); }}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="security-confirm-password" className="block text-sm font-medium text-ink-secondary mb-1.5">
                Potvrzení nového hesla
              </label>
              <input
                id="security-confirm-password"
                aria-invalid={Boolean(passwordError && passwordErrorField === 'confirmation')}
                aria-describedby={passwordError && passwordErrorField === 'confirmation' ? 'security-password-error' : undefined}
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={event => { setConfirmPassword(event.target.value); setPasswordError(''); }}
                className={inputClass}
              />
            </div>
          </div>
          <SecurityFeedback id="security-password-error" error={passwordError} message={passwordMessage} />

          <div className="pt-3 border-t border-rule flex justify-end">
            <Button type="submit" isLoading={isChangingPassword}>
              Změnit heslo
            </Button>
          </div>
        </form>
      </div>
      </div>

      {/* Karta 3: Dvoufázové ověření (2FA) */}
      <div className="panel form-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Shield className="w-4 h-4 text-primary-ink" aria-hidden="true" />
            <span>Dvoufázové ověření (2FA)</span>
          </h3>
          {user?.twoFactorEnabled ? (
            <Badge variant="success" className="access-inline-badge">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Aktivní</span>
            </Badge>
          ) : (
            <Badge variant="neutral">Neaktivní</Badge>
          )}
        </div>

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
            <Button type="button" onClick={() => setRecoveryCodes([])}>Kódy mám uložené</Button>
          </div>
        )}

        {twoFactorMessage && !user?.twoFactorEnabled && (
          <SecurityFeedback message={twoFactorMessage} />
        )}

        {user?.twoFactorEnabled ? (
          <div className="space-y-4">
            <p className="text-sm text-ink-secondary">
              Při přihlášení použijte kód z ověřovací aplikace nebo jeden z obnovovacích kódů.
            </p>

            {!showDisableTwoFactor ? (
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setShowDisableTwoFactor(true);
                    setTwoFactorError('');
                    setTwoFactorMessage('');
                  }}
                >
                  Vypnout dvoufázové ověření
                </Button>
              </div>
            ) : (
              <form noValidate onSubmit={handleDisable} className="bg-surface-subtle border border-rule rounded-control p-4 space-y-3 max-w-md">
                <h4 ref={disableHeading} tabIndex={-1} className="text-sm font-semibold text-ink">
                  Vypnutí dvoufázového ověření (2FA)
                </h4>
                <div className="space-y-1.5">
                  <label htmlFor="disable-2fa-password" className="block text-sm font-medium text-ink-secondary">
                    Současné heslo
                  </label>
                  <input
                    id="disable-2fa-password"
                    type="password"
                    autoComplete="current-password"
                    value={disableTwoFactorPassword}
                    aria-invalid={Boolean(twoFactorError) || undefined}
                    aria-describedby={twoFactorError ? 'disable-2fa-error' : undefined}
                    onChange={event => { setDisableTwoFactorPassword(event.target.value); setTwoFactorError(''); }}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="disable-2fa-code" className="block text-sm font-medium text-ink-secondary">
                    Ověřovací nebo obnovovací kód
                  </label>
                  <input
                    id="disable-2fa-code"
                    type="text"
                    autoComplete="one-time-code"
                    maxLength={40}
                    value={disableTwoFactorCode}
                    aria-invalid={Boolean(twoFactorError) || undefined}
                    aria-describedby={twoFactorError ? 'disable-2fa-error' : undefined}
                    onChange={event => { setDisableTwoFactorCode(event.target.value); setTwoFactorError(''); }}
                    placeholder="000000 nebo obnovovací kód"
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
                <SecurityFeedback id="disable-2fa-error" error={twoFactorError} />
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isTwoFactorLoading}
                    onClick={() => {
                      setShowDisableTwoFactor(false);
                      setDisableTwoFactorPassword('');
                      setDisableTwoFactorCode('');
                      setTwoFactorError('');
                    }}
                  >
                    Zrušit
                  </Button>
                  <Button
                    type="submit"
                    variant="danger"
                    disabled={!disableTwoFactorPassword || disableTwoFactorCode.trim().length < 6}
                    isLoading={isTwoFactorLoading}
                    loadingText="Vypínám 2FA…"
                  >
                    Potvrdit vypnutí 2FA
                  </Button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="bg-surface-subtle border border-rule rounded-control p-4 space-y-3">
              <p className="text-sm text-ink-secondary">
                Pro zabezpečení přihlášení použijte ověřovací aplikaci (TOTP), například Google Authenticator nebo 1Password.
              </p>

              {!qrCode ? (
                <form onSubmit={startSetup} className="space-y-3">
                  <div className="space-y-1.5">
                    <label htmlFor="setup-2fa-password" className="block text-sm font-medium text-ink-secondary">Současné heslo pro ověření</label>
                    <input
                      id="setup-2fa-password"
                      aria-invalid={Boolean(twoFactorError)}
                      aria-describedby={twoFactorError ? 'setup-2fa-password-error' : undefined}
                      type="password"
                      autoComplete="current-password"
                      value={twoFactorPassword}
                      onChange={event => { setTwoFactorPassword(event.target.value); setTwoFactorError(''); }}
                      className={inputClass}
                    />
                  </div>
                  <SecurityFeedback id="setup-2fa-password-error" error={twoFactorError} />
                  <Button type="submit" disabled={!twoFactorPassword} isLoading={isTwoFactorLoading} loadingText="Připravuji ověření…">
                    Zabezpečit účet pomocí 2FA
                  </Button>
                </form>
              ) : (
                <div className="bg-surface border border-rule rounded-control p-5 max-w-md">
                  <h4 ref={setupHeading} tabIndex={-1} className="text-sm font-semibold text-ink mb-2">1. Naskenujte QR kód</h4>
                  <p className="text-xs text-muted mb-4">
                    Klíč pro ruční zadání:<br />
                    <code className="bg-surface-raised px-1.5 py-0.5 rounded tabular-nums font-semibold text-primary-ink mt-1 inline-block wrap-anywhere">
                      {secret}
                    </code>
                  </p>
                  <div className="bg-surface p-2 border border-rule rounded-control inline-block max-w-full mb-5">
                    <img src={qrCode} alt="QR kód pro nastavení dvoufázového ověření" className="aspect-square h-auto w-48 max-w-full" />
                  </div>

                  <h4 className="text-sm font-semibold text-ink mb-3">2. Zadejte vygenerovaný kód</h4>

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
                        className="min-w-[6rem] flex-1 px-3 py-1.5 bg-surface border border-field-border form-control focus:border-primary tabular-nums text-center text-base"
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isTwoFactorLoading}
                        onClick={() => {
                          setQrCode('');
                          setSecret('');
                          setCode('');
                          setTwoFactorError('');
                        }}
                      >
                        Zrušit nastavení
                      </Button>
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
