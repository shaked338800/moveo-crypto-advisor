import { createContext, useContext } from 'react';

// Kept apart from AuthContext.tsx so that file only exports a component (React Fast Refresh).

export interface Preference {
  coins: string[];
  investorType: string;
  contentTypes: string[];
}

export interface User {
  id: number;
  name: string;
  email: string;
  onboardingCompleted: boolean;
  isDemo?: boolean;
  preference: Preference | null;
}

export interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (token: string, user: User) => void;
  logout: () => void;
  setUser: (user: User) => void;
}

export const AuthContext = createContext<AuthContextType | null>(null);

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
