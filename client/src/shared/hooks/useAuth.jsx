import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../api/client.js';

const AuthContext = createContext(null);

const OFFLINE_SESSION_KEY = 'pearl_offline_pass_session_v1';
const PASSES_CACHE_KEY = 'pearl_offline_passes_v1';
const GUEST_INVITE_PREFIX = 'pearl_guest_invite_';

function saveOfflinePassSession(user) {
  if (!user || !['attendee', 'club'].includes(user.role)) return;
  try {
    // Minimal safe snapshot ONLY for viewing cached passes offline (zero tokens/balances/contacts)
    localStorage.setItem(
      OFFLINE_SESSION_KEY,
      JSON.stringify({ id: user.id, name: user.name, role: user.role })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function readOfflinePassSession() {
  try {
    const raw = JSON.parse(localStorage.getItem(OFFLINE_SESSION_KEY) || 'null');
    if (raw && raw.id && ['attendee', 'club'].includes(raw.role)) {
      return raw;
    }
  } catch {
    // Ignore corrupted cache
  }
  return null;
}

export function clearOfflinePassCaches() {
  try {
    localStorage.removeItem(OFFLINE_SESSION_KEY);
    localStorage.removeItem(PASSES_CACHE_KEY);
    const toDelete = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(GUEST_INVITE_PREFIX)) toDelete.push(key);
    }
    toDelete.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [offlineSession, setOfflineSession] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await apiFetch('/auth/me');
      setUser(data.user);
      setOfflineSession(false);
      saveOfflinePassSession(data.user);
    } catch (err) {
      // Only fall back to safe cached pass-only session on a network error (never on 401/403!)
      const isAuthRejection = err?.status === 401 || err?.status === 403;
      if (!isAuthRejection) {
        const cached = readOfflinePassSession();
        if (cached) {
          setUser(cached);
          setOfflineSession(true);
          setLoading(false);
          return;
        }
      }
      if (isAuthRejection) {
        clearOfflinePassCaches();
      }
      setUser(null);
      setOfflineSession(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = useCallback(async (email, password) => {
    const data = await apiFetch('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    setUser(data.user);
    setOfflineSession(false);
    saveOfflinePassSession(data.user);
    return data.user;
  }, []);

  const signup = useCallback(async (payload) => {
    const data = await apiFetch('/auth/register', {
      method: 'POST',
      body: payload,
    });
    setUser(data.user);
    setOfflineSession(false);
    saveOfflinePassSession(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      clearOfflinePassCaches();
      setUser(null);
      setOfflineSession(false);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, offlineSession, loading, login, signup, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>.');
  return ctx;
}

export function homePathForRole(role) {
  switch (role) {
    case 'admin':
      return '/admin';
    case 'club':
      return '/club';
    case 'vendor':
      return '/vendor';
    default:
      return '/attendee';
  }
}
