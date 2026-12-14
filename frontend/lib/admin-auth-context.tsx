import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiRequest, getAdminToken, setAdminToken, AUTH_CHANGED_EVENT } from '@/lib/api-client';

export type EmployeeJob = 'camera_man' | 'makeup_artist' | 'receptionist' | 'cleaner' | 'stock_manager';

export interface AdminUser {
  id: string;
  username: string;
  /** Display name (e.g. "John Bekele"). */
  name: string;
  email: string;
  phone: string;
  role: 'Studio Owner' | 'Receptionist' | 'Staff' | 'Stock Manager';
  /** Job inside the studio when the login belongs to an employee (decides the employee portal). */
  employeeRole: EmployeeJob | null;
  employeeRoleLabel: string | null;
  employeeCode: string | null;
}

interface AdminAuthContextType {
  user: AdminUser | null;
  isAuthenticated: boolean;
  login: (identifier: string, password: string) => Promise<boolean>;
  logout: () => void;
}

interface ApiAdminUser {
  id: string;
  username: string;
  name?: string;
  email: string;
  phone: string | null;
  roleLabel: AdminUser['role'];
  employeeRole?: EmployeeJob | null;
  employeeRoleLabel?: string | null;
  employeeCode?: string | null;
}

const USER_KEY = 'adminUser';

const AdminAuthContext = createContext<AdminAuthContextType | undefined>(undefined);

function toAdminUser(u: ApiAdminUser): AdminUser {
  return {
    id: u.id,
    username: u.username,
    name: u.name || u.username,
    email: u.email,
    phone: u.phone ?? '',
    role: u.roleLabel,
    employeeRole: u.employeeRole ?? null,
    employeeRoleLabel: u.employeeRoleLabel ?? null,
    employeeCode: u.employeeCode ?? null
  };
}

export function AdminAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  const clearSession = useCallback(() => {
    setUser(null);
    setIsAuthenticated(false);
    localStorage.removeItem(USER_KEY);
  }, []);

  // Restore the session from the stored token, then confirm it with the server.
  useEffect(() => {
    if (!getAdminToken()) {
      localStorage.removeItem(USER_KEY);
      return;
    }
    try {
      const stored = localStorage.getItem(USER_KEY);
      if (stored) {
        setUser(JSON.parse(stored));
        setIsAuthenticated(true);
      }
    } catch {
      localStorage.removeItem(USER_KEY);
    }

    apiRequest<{ user: ApiAdminUser }>('/api/admin/me')
      .then(({ user: fresh }) => {
        const adminUser = toAdminUser(fresh);
        setUser(adminUser);
        setIsAuthenticated(true);
        localStorage.setItem(USER_KEY, JSON.stringify(adminUser));
      })
      .catch(() => {
        // A 401 already cleared the token; other failures (offline) keep the cached session.
        if (!getAdminToken()) clearSession();
      });
  }, [clearSession]);

  // Token cleared elsewhere (expired session, other tab) -> back to the login screen.
  useEffect(() => {
    const onAuthChanged = () => {
      if (!getAdminToken()) clearSession();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'hawi_admin_token' && !e.newValue) clearSession();
    };
    window.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
      window.removeEventListener('storage', onStorage);
    };
  }, [clearSession]);

  /** Username, email or phone plus password. Resolves false for invalid credentials. */
  const login = async (identifier: string, password: string): Promise<boolean> => {
    try {
      const data = await apiRequest<{ token: string; user: ApiAdminUser }>('/api/admin/login', {
        method: 'POST',
        auth: false,
        body: { identifier: identifier.trim(), password },
      });
      const adminUser = toAdminUser(data.user);
      localStorage.setItem(USER_KEY, JSON.stringify(adminUser));
      setAdminToken(data.token);
      setUser(adminUser);
      setIsAuthenticated(true);
      return true;
    } catch (err) {
      console.warn('[Admin Login]', err);
      return false;
    }
  };

  const logout = () => {
    if (getAdminToken()) {
      apiRequest('/api/admin/logout', { method: 'POST' }).catch(() => {
        // Token may already be invalid; the local session is cleared regardless.
      });
    }
    setAdminToken(null);
    clearSession();
  };

  return (
    <AdminAuthContext.Provider value={{ user, isAuthenticated, login, logout }}>
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth() {
  const context = useContext(AdminAuthContext);
  if (!context) {
    throw new Error('useAdminAuth must be used within AdminAuthProvider');
  }
  return context;
}
