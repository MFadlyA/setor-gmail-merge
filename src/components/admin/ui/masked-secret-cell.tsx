"use client";

import * as React from "react";
import { Check, Copy, Eye, EyeOff, Loader2 } from "lucide-react";
import { adminFetch } from "@/lib/api-client";

export type AdminCredentialAuditAction =
  | "REVEAL_PASSWORD"
  | "COPY_PASSWORD"
  | "REVEAL_SECRET"
  | "COPY_SECRET"
  | "REVEAL_OTP"
  | "COPY_OTP"
  | "REVEAL_CONTACT"
  | "COPY_CONTACT";

/**
 * Fires an asynchronous audit log call to `/api/admin/audit-action`.
 * Never blocks UI interaction.
 */
export function logAdminCredentialAction(
  action: AdminCredentialAuditAction,
  targetId: string,
  targetLabel?: string
): void {
  if (!targetId) return;
  adminFetch("/api/admin/audit-action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, targetId, targetLabel }),
  }).catch(() => {});
}

/**
 * Fetches a single deposit credential (`password` or `totp_secret`) on-demand from
 * `POST /api/admin/deposits/[id]/reveal`, which logs `ADMIN_CREDENTIAL_ACCESS` server-side.
 */
export async function revealDepositCredential(
  depositId: string,
  field: "password" | "totp_secret"
): Promise<string | null> {
  if (!depositId) return null;
  const res = await adminFetch(
    `/api/admin/deposits/${encodeURIComponent(depositId)}/reveal`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ field }),
    }
  );
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || "Gagal memuat kredensial");
  }
  return typeof json.value === "string" && json.value.trim() ? json.value.trim() : null;
}

/**
 * Masks Telegram usernames / WhatsApp phone numbers so full contact info is never
 * exposed directly in admin list rows (e.g. `0838••••7041` or `@wi••••re`).
 */
export function maskContactValue(value?: string | null): string {
  const clean = String(value || "").trim();
  if (!clean || clean === "-") return "-";
  if (clean.startsWith("@")) {
    if (clean.length <= 4) return `${clean.slice(0, 2)}••••`;
    return `${clean.slice(0, 3)}••••${clean.slice(-2)}`;
  }
  if (clean.length >= 8) {
    return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
  }
  if (clean.length >= 4) {
    return `${clean.slice(0, 2)}••••${clean.slice(-1)}`;
  }
  return "••••";
}

/**
 * Masked Password cell for admin tables.
 * Never receives or renders plaintext password until admin clicks Reveal or Copy.
 */
export function MaskedPasswordCell({
  password,
  hasPassword,
  depositId,
  toneClass = "text-emerald-300",
}: {
  password?: string | null;
  hasPassword?: boolean;
  depositId: string;
  gmail?: string;
  toneClass?: string;
}) {
  const [revealed, setRevealed] = React.useState(false);
  const [resolvedPassword, setResolvedPassword] = React.useState<string | null>(
    password && password !== "-" ? password : null
  );
  const [loading, setLoading] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    setRevealed(false);
    setResolvedPassword(password && password !== "-" ? password : null);
  }, [depositId, password]);

  const available = Boolean(hasPassword || (password && password !== "-"));
  if (!available) {
    return <span className="text-zinc-500">-</span>;
  }

  const ensurePassword = async (): Promise<string | null> => {
    if (resolvedPassword) return resolvedPassword;
    setLoading(true);
    try {
      const val = await revealDepositCredential(depositId, "password");
      if (val) setResolvedPassword(val);
      return val;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = async () => {
    if (revealed) {
      setRevealed(false);
      return;
    }
    const val = await ensurePassword();
    if (val) {
      setRevealed(true);
    }
  };

  const handleCopy = async () => {
    if (!navigator?.clipboard) return;
    const val = await ensurePassword();
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-0.5">
      <span
        className={`font-mono text-xs font-medium ${
          revealed && resolvedPassword
            ? `${toneClass} select-all`
            : "text-zinc-400 tracking-widest select-none"
        }`}
      >
        {revealed && resolvedPassword ? resolvedPassword : "••••••••"}
      </span>
      <button
        type="button"
        disabled={loading}
        onClick={() => void handleToggle()}
        className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
        title={revealed ? "Sembunyikan Password" : "Lihat Password"}
        aria-label={revealed ? "Sembunyikan Password" : "Lihat Password"}
      >
        {loading ? (
          <Loader2 className="w-3 h-3 animate-spin" />
        ) : revealed ? (
          <EyeOff className="w-3 h-3" />
        ) : (
          <Eye className="w-3 h-3" />
        )}
      </button>
      <button
        type="button"
        disabled={loading}
        onClick={() => void handleCopy()}
        className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
        title="Salin Password"
        aria-label="Salin Password"
      >
        {copied ? (
          <Check className="w-3 h-3 text-emerald-400" />
        ) : (
          <Copy className="w-3 h-3" />
        )}
      </button>
    </div>
  );
}
