/**
 * In-memory client session bridge backed exclusively by HttpOnly cookies (`sb-access-token` / `sb-refresh-token`).
 *
 * Security invariants (H-6):
 * - NEVER stores access_token or refresh_token in localStorage, sessionStorage, or document.cookie.
 * - `refresh_token` NEVER leaves the server HttpOnly cookie.
 * - Scrubs legacy `sb-*-auth-token` and `setorgmail_auth` keys from localStorage on boot & logout.
 */

export interface ClientAuthUser {
  id: string;
  email?: string | null;
  created_at?: string | null;
  user_metadata?: Record<string, any>;
}

export interface ClientSessionState {
  authenticated: boolean;
  user: ClientAuthUser | null;
  accessToken: string | null;
}

type SessionListener = (state: ClientSessionState) => void;

const SESSION_CACHE_TTL_MS = 15_000;

let cachedState: ClientSessionState = {
  authenticated: false,
  user: null,
  accessToken: null,
};
let lastFetchedAt = 0;
let inflight: Promise<ClientSessionState> | null = null;
let hasScrubbedLegacyStorage = false;
const listeners = new Set<SessionListener>();

export function scrubLegacyAuthStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem("setorgmail_auth");
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && /^sb-.*-auth-token/.test(k)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage access restrictions
  }
}

function notifyListeners(next: ClientSessionState): void {
  for (const fn of listeners) {
    try {
      fn(next);
    } catch {
      // isolate subscriber errors
    }
  }
}

export function getInMemoryAccessToken(): string | null {
  return cachedState.accessToken;
}

export function getCachedClientSession(): ClientSessionState {
  return cachedState;
}

export function setClientSessionState(
  user: ClientAuthUser | null,
  accessToken: string | null
): void {
  if (!hasScrubbedLegacyStorage) {
    hasScrubbedLegacyStorage = true;
    scrubLegacyAuthStorage();
  }
  const authenticated = Boolean(user && accessToken);
  cachedState = {
    authenticated,
    user: authenticated ? user : null,
    accessToken: authenticated ? accessToken : null,
  };
  lastFetchedAt = Date.now();
  notifyListeners(cachedState);
}

export function clearClientSessionState(): void {
  scrubLegacyAuthStorage();
  cachedState = {
    authenticated: false,
    user: null,
    accessToken: null,
  };
  lastFetchedAt = Date.now();
  notifyListeners(cachedState);
}

export function subscribeClientSession(listener: SessionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Queries `/api/auth/session` (authenticated via HttpOnly cookies) and caches
 * the result strictly in memory for a short window to coalesce simultaneous mounts.
 */
export async function fetchClientSession(force = false): Promise<ClientSessionState> {
  if (typeof window === "undefined") {
    return { authenticated: false, user: null, accessToken: null };
  }

  if (!hasScrubbedLegacyStorage) {
    hasScrubbedLegacyStorage = true;
    scrubLegacyAuthStorage();
  }

  if (!force && lastFetchedAt > 0 && Date.now() - lastFetchedAt < SESSION_CACHE_TTL_MS) {
    return cachedState;
  }

  if (inflight) {
    return inflight;
  }

  inflight = (async () => {
    try {
      const res = await fetch("/api/auth/session", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json: any = await res.json().catch(() => null);
      const next: ClientSessionState =
        res.ok && json?.authenticated && json?.user?.id
          ? {
              authenticated: true,
              user: {
                id: String(json.user.id),
                email: typeof json.user.email === "string" ? json.user.email : null,
                created_at:
                  typeof json.user.created_at === "string" ? json.user.created_at : null,
                user_metadata:
                  json.user.user_metadata && typeof json.user.user_metadata === "object"
                    ? json.user.user_metadata
                    : {},
              },
              accessToken: typeof json.accessToken === "string" ? json.accessToken : null,
            }
          : {
              authenticated: false,
              user: null,
              accessToken: null,
            };

      const changed =
        cachedState.authenticated !== next.authenticated ||
        cachedState.user?.id !== next.user?.id;
      cachedState = next;
      lastFetchedAt = Date.now();
      if (changed) {
        notifyListeners(cachedState);
      }
      return cachedState;
    } catch {
      return cachedState;
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

/**
 * Checks whether the current HttpOnly cookie session belongs to an Administrator.
 */
export async function checkIsAdminSession(): Promise<{
  isAdmin: boolean;
  profile: Record<string, any> | null;
  email: string | null;
}> {
  try {
    const res = await fetch("/api/auth/admin-check", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
    });
    if (!res.ok) {
      return { isAdmin: false, profile: null, email: null };
    }
    const data: any = await res.json().catch(() => ({}));
    return {
      isAdmin: Boolean(data?.isAdmin),
      profile: data?.profile || null,
      email: typeof data?.email === "string" ? data.email : null,
    };
  } catch {
    return { isAdmin: false, profile: null, email: null };
  }
}
