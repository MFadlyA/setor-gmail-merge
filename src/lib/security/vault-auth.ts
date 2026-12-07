import type { NextResponse } from "next/server";

export const VAULT_SESSION_COOKIE = "winter-vault-session";
const VAULT_SESSION_TTL_SECONDS = 60 * 60 * 6; // 6 hours
const MAX_PBKDF2_ITERATIONS = 100_000;

function readEnv(key: string): string {
  const val = process.env[key];
  return typeof val === "string" ? val.trim() : "";
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const buf = new ArrayBuffer(hex.length / 2);
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function isVaultPasswordConfigured(): boolean {
  const stored = readEnv("VAULT_PASS_HASH");
  return stored.startsWith("pbkdf2_sha256$");
}

/**
 * Verifies a candidate password against `process.env.VAULT_PASS_HASH`
 * formatted as `pbkdf2_sha256$<iterations>$<salt_hex>$<derived_hex>`.
 * Never logs or exposes any secret material. Fails closed if misconfigured.
 */
export async function verifyVaultPassword(candidate: string): Promise<boolean> {
  if (typeof candidate !== "string" || candidate.length === 0 || candidate.length > 256) {
    return false;
  }
  const stored = readEnv("VAULT_PASS_HASH");
  if (!stored) return false;

  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > MAX_PBKDF2_ITERATIONS) {
    return false;
  }

  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!salt || !expected || salt.length < 16 || expected.length !== 32) {
    return false;
  }

  try {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      encoder.encode(candidate),
      { name: "PBKDF2" },
      false,
      ["deriveBits"]
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt,
        iterations,
      },
      keyMaterial,
      expected.length * 8
    );
    const derived = new Uint8Array(derivedBits);
    return timingSafeEqualBytes(derived, expected);
  } catch {
    return false;
  }
}

async function getVaultHmacKey(): Promise<CryptoKey | null> {
  const passHash = readEnv("VAULT_PASS_HASH");
  const encKey = readEnv("ENCRYPTION_KEY");
  if (!passHash) return null;

  const encoder = new TextEncoder();
  const seed = encoder.encode(`winter-2fa-vault-hmac-v1:${passHash}:${encKey}`);
  const digest = await crypto.subtle.digest("SHA-256", seed);
  return crypto.subtle.importKey(
    "raw",
    digest,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

/**
 * Generates a signed stateless token bound to `VAULT_PASS_HASH` + `ENCRYPTION_KEY`.
 */
export async function createVaultSessionToken(): Promise<string | null> {
  const hmacKey = await getVaultHmacKey();
  if (!hmacKey) return null;

  const expiresAt = Math.floor(Date.now() / 1000) + VAULT_SESSION_TTL_SECONDS;
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonceHex = bytesToHex(nonceBytes);
  const payload = `v1.${expiresAt}.${nonceHex}`;

  const sigBuffer = await crypto.subtle.sign(
    "HMAC",
    hmacKey,
    new TextEncoder().encode(payload)
  );
  const sigHex = bytesToHex(new Uint8Array(sigBuffer));
  return `${payload}.${sigHex}`;
}

export async function verifyVaultSessionToken(
  token: string | null | undefined
): Promise<boolean> {
  if (!token || typeof token !== "string") return false;
  const parts = token.trim().split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;

  const expiresAt = Number(parts[1]);
  const nonceHex = parts[2];
  const providedSig = hexToBytes(parts[3]);
  if (
    !Number.isFinite(expiresAt) ||
    expiresAt <= Math.floor(Date.now() / 1000) ||
    !/^[0-9a-f]{32}$/i.test(nonceHex) ||
    !providedSig ||
    providedSig.length !== 32
  ) {
    return false;
  }

  const hmacKey = await getVaultHmacKey();
  if (!hmacKey) return false;

  try {
    const payload = `v1.${expiresAt}.${nonceHex}`;
    const expectedSigBuf = await crypto.subtle.sign(
      "HMAC",
      hmacKey,
      new TextEncoder().encode(payload)
    );
    return timingSafeEqualBytes(new Uint8Array(expectedSigBuf), providedSig);
  } catch {
    return false;
  }
}

/**
 * Sets a host-only, HttpOnly, Secure, SameSite=Strict cookie scoped exclusively
 * to the 2FA vault host (never shared with www.setorgmail.com or /admin).
 */
export function setVaultSessionCookie(
  response: NextResponse,
  token: string,
  isHttps: boolean
): void {
  response.cookies.set(VAULT_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "strict",
    path: "/",
    maxAge: VAULT_SESSION_TTL_SECONDS,
  });
}

export function clearVaultSessionCookie(
  response: NextResponse,
  isHttps: boolean
): void {
  response.cookies.set(VAULT_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: isHttps,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}
