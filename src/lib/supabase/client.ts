import { createClient } from "@supabase/supabase-js";
import { getInMemoryAccessToken } from "./session-bridge";

const DEFAULT_SUPABASE_URL = "https://kdjoeeehyahdgwgsfyal.supabase.co";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-key";

/**
 * Browser Supabase client with zero localStorage session persistence (H-6).
 * Authenticated PostgREST requests automatically carry the short-lived in-memory JWT
 * hydrated from the server HttpOnly session endpoint (`/api/auth/session`).
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
  global: {
    fetch: (input, init) => {
      const token = getInMemoryAccessToken();
      if (!token) {
        return fetch(input, init);
      }
      const headers = new Headers(init?.headers || {});
      const existingAuth = headers.get("Authorization") || "";
      if (!existingAuth || existingAuth === `Bearer ${supabaseAnonKey}`) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      return fetch(input, { ...init, headers });
    },
  },
});
