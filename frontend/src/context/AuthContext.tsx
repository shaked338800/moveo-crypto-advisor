import { useState, useEffect } from 'react';
import type { ReactNode } from 'react';
import { getMeApi } from '@/api/auth.api';
import { AuthContext, type User } from '@/context/useAuth';

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(!!localStorage.getItem('token'));

  // On mount, if token exists, fetch current user to rehydrate state
  useEffect(() => {
    if (token) {
      getMeApi()
        .then(setUser)
        .catch(() => {
          // Token is invalid or expired — clear it
          localStorage.removeItem('token');
          setToken(null);
        })
        .finally(() => setIsLoading(false));
    }
    // No token: isLoading already starts false (and logout never sets it), so nothing to do.
  }, [token]);

  const login = (newToken: string, newUser: User) => {
    localStorage.setItem('token', newToken);
    setToken(newToken);
    setUser(newUser);
  };

  const logout = () => {
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, token, isAuthenticated: !!token && !!user, isLoading, login, logout, setUser }}
    >
      {children}
    </AuthContext.Provider>
  );
};
