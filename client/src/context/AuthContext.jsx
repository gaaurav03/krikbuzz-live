import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi } from '../services/authApi.js';
import { tokenStore } from '../services/apiClient.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState(tokenStore.get() ? 'checking' : 'anonymous');

  // Re-validate a stored token on load; the server is the source of truth for the role.
  useEffect(() => {
    if (!tokenStore.get()) return;
    authApi
      .me()
      .then(({ user: current }) => {
        setUser(current);
        setStatus('authenticated');
      })
      .catch((error) => {
        if (error.status === 401) tokenStore.clear();
        setStatus(error.status === 401 ? 'anonymous' : 'offline');
      });
  }, []);

  const handleAuth = useCallback(({ token, user: nextUser }) => {
    tokenStore.set(token);
    setUser(nextUser);
    setStatus('authenticated');
    return nextUser;
  }, []);

  const login = useCallback((credentials) => authApi.login(credentials).then(handleAuth), [handleAuth]);
  const signup = useCallback((details) => authApi.signup(details).then(handleAuth), [handleAuth]);
  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    setStatus('anonymous');
  }, []);

  const value = useMemo(
    () => ({ user, status, isAuthenticated: Boolean(user), isAdmin: user?.role === 'admin', login, signup, logout }),
    [user, status, login, signup, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
