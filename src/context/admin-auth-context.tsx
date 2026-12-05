"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import {
  type ClientAuthUser,
  checkIsAdminSession,
  clearClientSessionState,
  fetchClientSession,
  subscribeClientSession,
} from "@/lib/supabase/session-bridge";
import { clearSharedTotpAccounts } from "@/lib/totp-shared";

export interface AdminProfile {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  avatar_url: string | null;
  dana_number?: string | null;
  created_at?: string;
}

interface AdminAuthContextType {
  user: ClientAuthUser | null;
  profile: AdminProfile | null;
  isAdmin: boolean;
  isLoading: boolean;
  signInWithGoogle: (customRedirectTo?: string) => Promise<{ error: Error | null }>;
  signInWithPassword: (
    email: string,
    pass: string
  ) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshAdminStatus: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextType | undefined>(
  undefined
);

export function AdminAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<ClientAuthUser | null>(null);
  const [profile, setProfile] = useState<AdminProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const checkAdminPrivileges = async (currentUser: ClientAuthUser) => {
    try {
      const data = await checkIsAdminSession();
      setIsAdmin(data.isAdmin);
      const resolvedAvatar =
        (data.profile?.avatar_url as string | undefined) ||
        (currentUser.user_metadata?.avatar_url as string | undefined) ||
        (currentUser.user_metadata?.picture as string | undefined) ||
        null;

      if (data.profile) {
        setProfile({
          ...(data.profile as AdminProfile),
          avatar_url: resolvedAvatar,
        });
      } else {
        setProfile({
          id: currentUser.id,
          name:
            (currentUser.user_metadata?.full_name as string | undefined) ||
            (currentUser.user_metadata?.name as string | undefined) ||
            currentUser.email?.split("@")[0] ||
            "Administrator",
          email: currentUser.email || null,
          role: data.isAdmin ? "Admin" : "User",
          avatar_url: resolvedAvatar,
        });
      }
    } catch (err) {
      console.error("Failed to verify admin status:", err);
      setIsAdmin(false);
    }
  };

  const initAuth = async () => {
    try {
      setIsLoading(true);
      const session = await fetchClientSession(true);

      if (session.authenticated && session.user) {
        setUser(session.user);
        await checkAdminPrivileges(session.user);
      } else {
        setUser(null);
        setProfile(null);
        setIsAdmin(false);
      }
    } catch (err) {
      console.error("Init auth error:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    initAuth();

    const unsubscribe = subscribeClientSession(async (session) => {
      if (session.authenticated && session.user) {
        setUser(session.user);
        await checkAdminPrivileges(session.user);
      } else {
        setUser(null);
        setProfile(null);
        setIsAdmin(false);
      }
      setIsLoading(false);
    });

    return () => {
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signInWithGoogle = async (_customRedirectTo?: string) => {
    try {
      if (typeof window !== "undefined") {
        window.location.href = "/api/auth/google";
      }
      return { error: null };
    } catch (err: any) {
      return { error: err };
    }
  };

  const signInWithPassword = async (_email: string, _pass: string) => {
    return {
      error: new Error("Akun administrator wajib masuk melalui Google."),
    };
  };

  const signOut = async () => {
    try {
      setIsLoading(true);
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-Requested-With": "XMLHttpRequest" },
      }).catch(() => {});
      clearClientSessionState();
      setUser(null);
      setProfile(null);
      setIsAdmin(false);
      if (typeof window !== "undefined") {
        try {
          clearSharedTotpAccounts();
        } catch {}
        window.location.href = "/login";
      }
    } catch (err) {
      console.error("Signout error:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const refreshAdminStatus = async () => {
    if (user) {
      await checkAdminPrivileges(user);
    }
  };

  return (
    <AdminAuthContext.Provider
      value={{
        user,
        profile,
        isAdmin,
        isLoading,
        signInWithGoogle,
        signInWithPassword,
        signOut,
        refreshAdminStatus,
      }}
    >
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth() {
  const context = useContext(AdminAuthContext);
  if (!context) {
    throw new Error("useAdminAuth must be used within an AdminAuthProvider");
  }
  return context;
}
