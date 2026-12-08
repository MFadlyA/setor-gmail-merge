import type { TotpAccount } from "@/lib/totp";
import { SETOR_LATEST_GENERATED_KEY } from "@/lib/generated-storage";

/**
 * Local browser storage helper for Winter 2FA draft secrets and generated
 * Gmail batches on `/setor`.
 *
 * Writes go strictly to `localStorage` so plaintext TOTP secrets are never
 * mirrored into HTTP cookies on `*.setorgmail.com`. Reads still check any
 * legacy cookie once for backward compatibility, and every write/clear
 * expires the legacy `.setorgmail.com` cookie.
 *
 * Sync to the admin-only 2FA vault (`2fa.setorgmail.com`) happens over the
 * authenticated `POST /api/user/totp-vault` endpoint using AES-256-GCM
 * encryption at rest.
 */

export const TOTP_STORAGE_KEY = "setorgmail_totp_accounts_v2";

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
  // Expire any legacy cross-subdomain cookie so user secrets stay out of HTTP cookie headers
  deleteSharedCookie(TOTP_STORAGE_KEY);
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

/** Generated Gmail batch stored in localStorage (with legacy cookie fallback). */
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
  deleteSharedCookie(SETOR_LATEST_GENERATED_KEY);
}

export function clearSharedGeneratedGmails(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(SETOR_LATEST_GENERATED_KEY);
  } catch {}
  deleteSharedCookie(SETOR_LATEST_GENERATED_KEY);
}
