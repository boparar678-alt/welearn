import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, getSessionToken, setSessionToken } from '../lib/apiClient';
import {
  AVATAR_OPTIONS,
  isAllowedAspiraEmail,
  isSoleAdminEmail,
  type UserPrivate,
} from '../lib/types';

const DOMAIN_ERROR_MSG =
  'Sign-in blocked: Please use the official email provided by Aspira Diagnostics (@aspiradiagnostics.com) only.';

interface AuthResponse {
  user: UserPrivate | null;
  token: string | null;
  hasUsers?: boolean;
  storage?: 'postgres' | 'file';
}

interface AuthContextValue {
  user: UserPrivate | null;
  profile: UserPrivate | null;
  loading: boolean;
  authError: string | null;
  hasUsers: boolean | null;
  storageMode: 'postgres' | 'file' | null;
  isAdmin: boolean;
  isHost: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (params: {
    email: string;
    password: string;
    displayName: string;
    department: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  updateMyProfile: (updates: { displayName: string; avatar: string; department: string }) => Promise<void>;
  changeMyPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function syncLocalIdentity(u: UserPrivate | null) {
  if (!u) return;
  try {
    localStorage.setItem('welearn_player_name', u.displayName);
    localStorage.setItem('welearn_player_avatar', u.avatar);
    localStorage.setItem('welearn_last_email', u.email);
  } catch {
    // ignore storage errors
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserPrivate | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [hasUsers, setHasUsers] = useState<boolean | null>(null);
  const [storageMode, setStorageMode] = useState<'postgres' | 'file' | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<AuthResponse>('/api/auth/me')
      .then((res) => {
        if (!active) return;
        if (typeof res.hasUsers === 'boolean') setHasUsers(res.hasUsers);
        if (res.storage) setStorageMode(res.storage);
        if (res.user && res.token && isAllowedAspiraEmail(res.user.email)) {
          setSessionToken(res.token);
          setUser(res.user);
          syncLocalIdentity(res.user);
        } else {
          setSessionToken(null);
          setUser(null);
        }
      })
      .catch(() => {
        if (active) {
          setSessionToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function signInWithEmail(email: string, password: string) {
    setAuthError(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!isAllowedAspiraEmail(cleanEmail)) {
      setAuthError(DOMAIN_ERROR_MSG);
      throw new Error(DOMAIN_ERROR_MSG);
    }
    try {
      const res = await apiFetch<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      if (!res.user || !res.token) {
        throw new Error('Could not establish session.');
      }
      setSessionToken(res.token);
      setUser(res.user);
      syncLocalIdentity(res.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign in failed.';
      setAuthError(msg);
      throw err;
    }
  }

  async function registerWithEmail(params: {
    email: string;
    password: string;
    displayName: string;
    department: string;
  }) {
    setAuthError(null);
    const cleanEmail = params.email.trim().toLowerCase();
    if (!isAllowedAspiraEmail(cleanEmail)) {
      setAuthError(DOMAIN_ERROR_MSG);
      throw new Error(DOMAIN_ERROR_MSG);
    }
    try {
      const res = await apiFetch<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          password: params.password,
          displayName: params.displayName.trim(),
          department: params.department.trim(),
        }),
      });
      if (!res.user || !res.token) {
        throw new Error('Could not create account.');
      }
      setSessionToken(res.token);
      setUser(res.user);
      setHasUsers(true);
      syncLocalIdentity(res.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      setAuthError(msg);
      throw err;
    }
  }

  async function logout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setSessionToken(null);
    setUser(null);
    setAuthError(null);
  }

  async function updateMyProfile(updates: {
    displayName: string;
    avatar: string;
    department: string;
  }) {
    if (!user) return;
    const cleanName = updates.displayName.trim().slice(0, 80);
    if (!cleanName) throw new Error('Display name cannot be empty.');
    const cleanAvatar = AVATAR_OPTIONS.includes(updates.avatar)
      ? updates.avatar
      : user.avatar;
    const cleanDept = updates.department.trim().slice(0, 80);

    const res = await apiFetch<{ user: UserPrivate }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        displayName: cleanName,
        avatar: cleanAvatar,
        department: cleanDept,
      }),
    });
    if (res.user) {
      setUser(res.user);
      syncLocalIdentity(res.user);
    }
  }

  async function changeMyPassword(currentPassword: string, newPassword: string) {
    await apiFetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  }

  async function getIdToken(): Promise<string | null> {
    return getSessionToken();
  }

  const isAdmin = Boolean(
    user && user.role === 'admin' && !user.disabled && isSoleAdminEmail(user.email)
  );
  const isHost = Boolean(
    user &&
      (isAdmin || user.role === 'host') &&
      !user.disabled
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile: user,
        loading,
        authError,
        hasUsers,
        storageMode,
        isAdmin,
        isHost,
        signInWithEmail,
        registerWithEmail,
        logout,
        updateMyProfile,
        changeMyPassword,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
