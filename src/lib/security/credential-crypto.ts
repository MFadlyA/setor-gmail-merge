import crypto from "crypto";
import { readServerEnv } from "@/lib/supabase/admin";

export const CREDENTIAL_ENC_PREFIX = "v1:";
const IV_BYTE_LENGTH = 12;
const KEY_BYTE_LENGTH = 32;
const AUTH_TAG_BYTE_LENGTH = 16;

function assertServerRuntime(): void {
  if (typeof window !== "undefined") {
    throw new Error("credential-crypto is strictly server-only.");
  }
}

function resolveEncryptionKeyBytes(): Buffer {
  assertServerRuntime();
  const raw = readServerEnv("ENCRYPTION_KEY");
  if (!raw || !raw.trim()) {
    throw new Error("ENCRYPTION_KEY tidak terkonfigurasi di environment server.");
  }

  const trimmed = raw.trim();
  const keyBuf = Buffer.from(trimmed, "base64");
  if (keyBuf.length !== KEY_BYTE_LENGTH) {
    throw new Error(
      `ENCRYPTION_KEY tidak valid: panjang hasil decode base64 harus tepat ${KEY_BYTE_LENGTH} byte (AES-256).`
    );
  }
  return keyBuf;
}

export function isCredentialEncryptionConfigured(): boolean {
  try {
    resolveEncryptionKeyBytes();
    return true;
  } catch {
    return false;
  }
}

export function isEncryptedCredential(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(CREDENTIAL_ENC_PREFIX);
}

/**
 * Encrypts a credential string using AES-256-GCM with a random 12-byte IV.
 * Output format: `v1:<iv_base64>:<ciphertext_base64>:<tag_base64>`.
 * Fails closed if `ENCRYPTION_KEY` is missing or invalid.
 */
export function encryptCredential(plaintext: string): string {
  assertServerRuntime();
  if (typeof plaintext !== "string" || plaintext.length === 0) {
    throw new Error("Plaintext kredensial tidak boleh kosong.");
  }
  if (isEncryptedCredential(plaintext)) {
    // Prevent double-encrypting an already encrypted v1 payload
    return plaintext;
  }

  const key = resolveEncryptionKeyBytes();
  const iv = crypto.randomBytes(IV_BYTE_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${CREDENTIAL_ENC_PREFIX}${iv.toString("base64")}:${encrypted.toString(
    "base64"
  )}:${authTag.toString("base64")}`;
}

/**
 * Decrypts a stored credential value.
 * - Backward-compatible: values without the `v1:` prefix are returned as legacy plaintext.
 * - Values with the `v1:` prefix fail closed if `ENCRYPTION_KEY` is missing/invalid or GCM verification fails.
 */
export function decryptCredential(stored: string): string {
  assertServerRuntime();
  if (typeof stored !== "string") {
    throw new Error("Nilai kredensial tidak valid.");
  }

  if (!isEncryptedCredential(stored)) {
    // Legacy plaintext value (pre-H-1 backfill)
    return stored;
  }

  const body = stored.slice(CREDENTIAL_ENC_PREFIX.length);
  const parts = body.split(":");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error("Format ciphertext kredensial (v1) rusak atau tidak lengkap.");
  }

  const key = resolveEncryptionKeyBytes();
  const iv = Buffer.from(parts[0], "base64");
  const ciphertext = Buffer.from(parts[1], "base64");
  const authTag = Buffer.from(parts[2], "base64");

  if (iv.length !== IV_BYTE_LENGTH || authTag.length !== AUTH_TAG_BYTE_LENGTH) {
    throw new Error("Panjang IV atau auth tag kredensial (v1) tidak valid.");
  }

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}
