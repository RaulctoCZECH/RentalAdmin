import type { Permission } from '../../server/src/shared/access';
import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { api, clearPendingIdempotencyKeys } from '../api/client';
import { clearAllDirtyForms } from '../hooks/dirtyRegistry';
import type { AuthMeResponse } from '../api/client';
import type { UserRole } from '../types';

export interface AuthUser {
  id: string;
  email: string;
  fullName?: string;
  role: UserRole;
  roleId?: string;
  roleName?: string;
  permissions?: readonly Permission[];
  twoFactorEnabled: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  reauthenticationRequired: boolean;
  login: (user: AuthUser) => void;
  logout: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<AuthUser | null>>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [reauthenticationRequired, setReauthenticationRequired] = useState(false);
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    const expired = () => { if (userRef.current) setReauthenticationRequired(true); else setUser(null); };
    window.addEventListener('rental:unauthorized', expired);
    // Check session on load
    api.get<AuthMeResponse>('/auth/me')
      .then(res => {
        if (res.user) {
          setUser(res.user);
        }
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => {
        setLoading(false);
      });
    return () => window.removeEventListener('rental:unauthorized', expired);
  }, []);

  const login = (newUser: AuthUser) => {
    const switchedUser = Boolean(userRef.current && userRef.current.id !== newUser.id);
    if (switchedUser) {
      clearAllDirtyForms();
    }
    setUser(newUser);
    setReauthenticationRequired(false);
    if (switchedUser) {
      window.dispatchEvent(new CustomEvent('rental:user-switched'));
    }
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* Relace již mohla vypršet nebo klient je offline. */
    } finally {
      clearAllDirtyForms();
      clearPendingIdempotencyKeys();
      window.dispatchEvent(new Event('rental:logout'));
      setUser(null);
      setReauthenticationRequired(false);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, reauthenticationRequired, login, logout, setUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};

export function useCan() {
  const { user } = useAuth();
  return (permission: Permission) => user?.role === 'admin' || Boolean(user?.permissions?.includes(permission));
}
