import type { TotpAccount } from "@/lib/totp";
import { SETOR_LATEST_GENERATED_KEY } from "@/lib/generated-storage";

/**
 * Cross-subdomain shared storage for Winter 2FA.
 *
 * Problem: Winter 2FA used to live on www.setorgmail.com and stored its
 * accounts in localStorage. localStorage is scoped per origin, so a move to
 * 2fa.setorgmail.com would make those secrets invisible to /setor — and
 * deposits require a totp_secret for every LIVE email.
 *
 * Solution: mirror the same data into a cookie scoped to `.setorgmail.com`
 * (plus localStorage as before, for backwards compatibility and for
 * localhost / *.workers.dev where a parent-domain cookie is not possible).
 * Both origins read the union of the two stores and write to both, so
 * filling 2FA on 2fa.setorgmail.com is visible on www.setorgmail.com/setor
 * after the tab regains focus (see the focus/visibility re-read in
 * SetorView and TwoFaView).
 *
 * Security note: a TOTP secret is already stored in plaintext in
 * localStorage today and is sent to the server as part of a deposit.
 * Mirroring it into a (non-HttpOnly, JS-readable) cookie means the browser
 * also sends it with requests to *.setorgmail.com. That is the trade-off
 * for sharing state between subdomains without a server-side table.
 * The cookie is Secure + SameSite=Lax and expires after 7 days.
 */

export const TOTP_STORAGE_KEY = "setorgmail_totp_accounts_v2";
const SHARED_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 hari

function sharedCookieDomain(): string | null {
  if (typeof window === "undefined") return null;
  const host = window.location.hostname.toLowerCase();
  if (host === "setorgmail.com" || host.endsWith(".setorgmail.com")) {
    return ".setorgmail.com";
  }
  return null;
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  try {
    const prefix = `${name}=`;
    for (const part of document.cookie.split(";")) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
  } catch {}
  return null;
}

function writeCookie(name: string, value: string): void {
  if (typeof document === "undefined") return;
  try {
    const domain = sharedCookieDomain();
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie =
      `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${SHARED_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}` +
      (domain ? `; Domain=${domain}` : "");
  } catch {}
}

export function deleteSharedCookie(name: string): void {
  if (typeof document === "undefined") return;
  try {
    const domain = sharedCookieDomain();
    document.cookie =
      `${name}=; Path=/; Max-Age=0; SameSite=Lax` +
      (domain ? `; Domain=${domain}` : "");
  } catch {}
}

function parseTotpAccounts(raw: string | null): TotpAccount[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TotpAccount =>
        Boolean(
          item &&
            typeof item.email === "string" &&
            typeof item.secret === "string"
        )
    );
  } catch {
    return [];
  }
}

function mergeTotpAccounts(a: TotpAccount[], b: TotpAccount[]): TotpAccount[] {
  const map = new Map<string, TotpAccount>();
  for (const acc of [...a, ...b]) {
    map.set(acc.email.toLowerCase().trim(), acc);
  }
  return Array.from(map.values());
}

export function getSharedTotpAccounts(): TotpAccount[] {
  if (typeof window === "undefined") return [];
  let fromStorage: TotpAccount[] = [];
  try {
    fromStorage = parseTotpAccounts(localStorage.getItem(TOTP_STORAGE_KEY));
  } catch {}
  const fromCookie = parseTotpAccounts(readCookie(TOTP_STORAGE_KEY));
  return mergeTotpAccounts(fromStorage, fromCookie);
}

export function saveSharedTotpAccounts(list: TotpAccount[]): void {
  if (typeof window === "undefined") return;
  const clean = list.filter(
    (item) => item && typeof item.email === "string" && typeof item.secret === "string"
  );
  try {
    localStorage.setItem(TOTP_STORAGE_KEY, JSON.stringify(clean));
  } catch {}
  writeCookie(TOTP_STORAGE_KEY, JSON.stringify(clean));
}

export function clearSharedTotpAccounts(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(TOTP_STORAGE_KEY);
  } catch {}
  deleteSharedCookie(TOTP_STORAGE_KEY);
}

function parseStringList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e) => typeof e === "string" && e.trim().length > 0);
  } catch {
    return [];
  }
}

/** Generated Gmail batch, shared across subdomains like the 2FA accounts. */
export function getSharedGeneratedGmails(): string[] {
  if (typeof window === "undefined") return [];
  let fromStorage: string[] = [];
  try {
    fromStorage = parseStringList(localStorage.getItem(SETOR_LATEST_GENERATED_KEY));
  } catch {}
  const fromCookie = parseStringList(readCookie(SETOR_LATEST_GENERATED_KEY));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const email of [...fromStorage, ...fromCookie]) {
    const lower = email.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      out.push(email);
    }
  }
  return out;
}

export function saveSharedGeneratedGmails(emails: string[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SETOR_LATEST_GENERATED_KEY, JSON.stringify(emails));
  } catch {}
  writeCookie(SETOR_LATEST_GENERATED_KEY, JSON.stringify(emails));
}

export function clearSharedGeneratedGmails(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(SETOR_LATEST_GENERATED_KEY);
  } catch {}
  deleteSharedCookie(SETOR_LATEST_GENERATED_KEY);
}
