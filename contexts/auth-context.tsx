'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { setOfflineReads, supabase } from '@/lib/supabase';
import type { User } from '@supabase/supabase-js';
import { useRouter } from 'next/navigation';
import { USER_ROLES } from '@/types/database';
import type { UserRole } from '@/types/database';
import {
  SESSION_CHECK_TIMEOUT_MS,
  belongsToAnotherUser,
  clearOfflineCopy,
  getDeviceStorage,
  nextDataVersion,
  readOfflineUser,
  resolveSessionCheck,
  saveOfflineUser,
  type SessionCheckOutcome,
} from '@/lib/pwa/offline-session';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  /** Bumps when the app leaves offline mode: screens that load by id read again from the server. */
  dataVersion: number;
  role: UserRole;
  hasRole: (roles: UserRole[]) => boolean;
  isAdmin: boolean;
  signIn: (email: string, password: string) => ReturnType<typeof supabase.auth.signInWithPassword>;
  signUp: (email: string, password: string) => ReturnType<typeof supabase.auth.signUp>;
  signOut: () => ReturnType<typeof supabase.auth.signOut>;
  signInWithGoogle: () => ReturnType<typeof supabase.auth.signInWithOAuth>;
  resetPassword: (email: string) => ReturnType<typeof supabase.auth.resetPasswordForEmail>;
  updatePassword: (newPassword: string) => ReturnType<typeof supabase.auth.updateUser>;
}

const AuthContext = createContext<AuthContextType | null>(null);

function getRoleFromUser(userData: User | null): UserRole {
  if (!userData) return USER_ROLES.FREE;
  const userRole = userData.app_metadata?.role;
  const validRoles = Object.values(USER_ROLES) as string[];
  if (typeof userRole === 'string' && validRoles.includes(userRole)) {
    return userRole as UserRole;
  }
  return USER_ROLES.FREE;
}

interface AuthProviderProps {
  children: React.ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole>(USER_ROLES.FREE);
  const [loading, setLoading] = useState(true);
  const [dataVersion, setDataVersion] = useState(0);
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;

  useEffect(() => {
    let mounted = true;
    let initialCheckDone = false;
    let offlineMode = false;

    const showUser = (nextUser: User | null) => {
      setUser(nextUser);
      setRole(getRoleFromUser(nextUser));
      setLoading(false);
    };

    const applyOutcome = (outcome: SessionCheckOutcome) => {
      if (!mounted) return;
      const wasOffline = offlineMode;
      offlineMode = outcome.kind === 'offline';
      setOfflineReads(offlineMode);
      setDataVersion((version) => nextDataVersion(version, wasOffline, outcome));
      switch (outcome.kind) {
        case 'signed-in': {
          const storage = getDeviceStorage();
          if (belongsToAnotherUser(readOfflineUser(storage), outcome.user)) void clearOfflineCopy();
          saveOfflineUser(storage, outcome.user);
          showUser(outcome.user);
          break;
        }
        case 'offline':
          showUser(outcome.user);
          break;
        case 'signed-out':
          // The offline copy must not outlive the session, wherever it ended.
          void clearOfflineCopy();
          showUser(null);
          break;
        case 'unknown':
          showUser(null);
          break;
      }
    };

    const checkSession = async (): Promise<SessionCheckOutcome> => {
      const savedUser = readOfflineUser(getDeviceStorage());
      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();
        return resolveSessionCheck({ sessionUser: session?.user ?? null, failed: error !== null, savedUser });
      } catch {
        return resolveSessionCheck({ sessionUser: null, failed: true, savedUser });
      }
    };

    const getInitialSession = async () => {
      const savedUser = readOfflineUser(getDeviceStorage());
      // Offline, renewing an expired token retries for about 25 s: open with the saved user meanwhile.
      const timer = savedUser
        ? window.setTimeout(
            () => {
              if (!initialCheckDone) applyOutcome({ kind: 'offline', user: savedUser });
            },
            navigator.onLine ? SESSION_CHECK_TIMEOUT_MS : 0
          )
        : undefined;
      const outcome = await checkSession();
      initialCheckDone = true;
      window.clearTimeout(timer);
      applyOutcome(outcome);
    };

    void getInitialSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (session) {
        applyOutcome({ kind: 'signed-in', user: session.user });
      } else if (event === 'SIGNED_OUT') {
        // Also covers a sign out from another tab.
        applyOutcome({ kind: 'signed-out' });
      } else if (initialCheckDone && !offlineMode) {
        showUser(null);
      }
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        routerRef.current.refresh();
      }
    });

    // Back online: renew the session and leave offline mode, which reloads fresh data.
    const handleOnline = () => {
      if (!offlineMode) return;
      void checkSession().then((outcome) => {
        if (outcome.kind === 'signed-in' || outcome.kind === 'signed-out') applyOutcome(outcome);
      });
    };
    window.addEventListener('online', handleOnline);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const isAdmin = useMemo(() => role === USER_ROLES.ADMIN, [role]);

  const hasRole = useCallback(
    (roles: UserRole[]): boolean => {
      if (role === USER_ROLES.ADMIN) return true;
      return roles.includes(role);
    },
    [role]
  );

  const signIn = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    return { data, error };
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({ email, password });
    return { data, error };
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (!error) {
      // The offline copy of the user's data must not outlive the session.
      await clearOfflineCopy();
    }
    return { error };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    return { data, error };
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/reset-password`,
    });
    return { data, error };
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    const { data, error } = await supabase.auth.updateUser({
      password: newPassword,
    });
    return { data, error };
  }, []);

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      loading,
      dataVersion,
      role,
      hasRole,
      isAdmin,
      signIn,
      signUp,
      signOut,
      signInWithGoogle,
      resetPassword,
      updatePassword,
    }),
    [user, loading, dataVersion, role, hasRole, isAdmin, signIn, signUp, signOut, signInWithGoogle, resetPassword, updatePassword]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
