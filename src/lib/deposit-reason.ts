import {
  isAcceptedDepositStatus,
  isPendingDepositStatus,
  isRejectedDepositStatus,
  isIssueDepositStatus,
  isIssueCheckStatus,
  isDepositProblematic,
  isDepositPendingQueue,
  isDepositLivePending,
} from "@/lib/mock-data";

export type DepositReasonKey =
  | "wrong_password"
  | "need_2fa"
  | "need_phone_verify"
  | "captcha_checkpoint"
  | "imap_disabled"
  | "unknown"
  | (string & {});

export interface DepositReasonMeta {
  key: DepositReasonKey;
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotClass: string;
  isIssue: boolean;
}

export const DEPOSIT_REASON_FILTER_OPTIONS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: "all", label: "Semua Alasan" },
  { value: "wrong_password", label: "Password salah" },
  { value: "need_2fa", label: "Butuh 2FA" },
  { value: "need_phone_verify", label: "Perlu verif HP" },
  { value: "captcha_checkpoint", label: "Terkena Captcha" },
  { value: "imap_disabled", label: "IMAP mati / Nonaktif" },
  { value: "unknown", label: "Tidak diketahui / Lainnya" },
];

const WRONG_PASSWORD_STATUSES = new Set([
  "wrong_password",
  "invalid_password",
  "bad_password",
  "password_salah",
  "auth_failed",
  "login_failed",
]);

const NEED_2FA_STATUSES = new Set([
  "need_2fa",
  "2fa_required",
  "require_2fa",
  "totp_invalid",
  "invalid_totp",
  "otp_failed",
]);

const PHONE_VERIFY_STATUSES = new Set([
  "need_phone_verify",
  "phone_verify",
  "verify_phone",
  "phone_verification",
]);

const CAPTCHA_STATUSES = new Set([
  "captcha_checkpoint",
  "captcha",
  "checkpoint",
]);

const IMAP_DISABLED_STATUSES = new Set([
  "imap_disabled",
  "imap_dead",
  "imap_error",
  "account_disabled",
  "disabled",
  "suspended",
  "banned",
]);

function humanizeStatusSlug(raw: string): string {
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

/**
 * Maps `deposits.status` (and optional `deposits.check_status`)
 * into a structured status/reason descriptor for badges and filters.
 */
export function getDepositReasonMeta(
  status?: string | null,
  checkStatus?: string | null
): DepositReasonMeta {
  const s = String(status || "").toLowerCase().trim();
  const cs = String(checkStatus || "").toLowerCase().trim();

  if (isAcceptedDepositStatus(s)) {
    return {
      key: "accepted",
      label: "Diterima",
      shortLabel: "Diterima",
      badgeClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25",
      dotClass: "bg-emerald-400",
      isIssue: false,
    };
  }

  if (isPendingDepositStatus(s)) {
    if (isIssueCheckStatus(cs)) {
      return getDepositReasonMeta(cs);
    }
    if (cs === "live") {
      return {
        key: "live_pending",
        label: "Live — Menunggu ACC",
        shortLabel: "Live (Pending)",
        badgeClass: "bg-teal-500/15 text-teal-300 border-teal-500/30",
        dotClass: "bg-teal-400 animate-pulse",
        isIssue: false,
      };
    }
    return {
      key: s === "checking" ? "checking" : "pending",
      label: s === "checking" ? "Sedang Dicek" : "Menunggu Cek",
      shortLabel: s === "checking" ? "Sedang Dicek" : "Dicek",
      badgeClass: "bg-sky-500/10 text-sky-400 border-sky-500/25",
      dotClass: "bg-sky-400 animate-pulse",
      isIssue: false,
    };
  }

  if (isRejectedDepositStatus(s)) {
    return {
      key: "rejected",
      label: "Ditolak",
      shortLabel: "Ditolak",
      badgeClass: "bg-rose-500/10 text-rose-400 border-rose-500/25",
      dotClass: "bg-rose-400",
      isIssue: false,
    };
  }

  if (s === "live") {
    return {
      key: "live",
      label: "Live",
      shortLabel: "Live",
      badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
      dotClass: "bg-emerald-400",
      isIssue: false,
    };
  }

  if (s === "dead") {
    return {
      key: "dead",
      label: "Mati / Nonaktif",
      shortLabel: "Mati",
      badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/30",
      dotClass: "bg-rose-400",
      isIssue: false,
    };
  }

  if (WRONG_PASSWORD_STATUSES.has(s)) {
    return {
      key: "wrong_password",
      label: "Password Salah",
      shortLabel: "Password salah",
      badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/30",
      dotClass: "bg-rose-400",
      isIssue: true,
    };
  }

  if (NEED_2FA_STATUSES.has(s)) {
    return {
      key: "need_2fa",
      label: "Butuh 2FA",
      shortLabel: "Butuh 2FA",
      badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
      dotClass: "bg-amber-400",
      isIssue: true,
    };
  }

  if (PHONE_VERIFY_STATUSES.has(s)) {
    return {
      key: "need_phone_verify",
      label: "Perlu Verif HP",
      shortLabel: "Perlu verif HP",
      badgeClass: "bg-orange-500/15 text-orange-300 border-orange-500/30",
      dotClass: "bg-orange-400",
      isIssue: true,
    };
  }

  if (CAPTCHA_STATUSES.has(s)) {
    return {
      key: "captcha_checkpoint",
      label: "Terkena Captcha",
      shortLabel: "Terkena Captcha",
      badgeClass: "bg-yellow-500/15 text-yellow-300 border-yellow-500/30",
      dotClass: "bg-yellow-400",
      isIssue: true,
    };
  }

  if (IMAP_DISABLED_STATUSES.has(s)) {
    return {
      key: "imap_disabled",
      label: "IMAP Mati / Nonaktif",
      shortLabel: "IMAP mati",
      badgeClass: "bg-purple-500/15 text-purple-300 border-purple-500/30",
      dotClass: "bg-purple-400",
      isIssue: true,
    };
  }

  if (!s || s === "unknown") {
    return {
      key: "unknown",
      label: "Tidak Diketahui",
      shortLabel: "Tidak diketahui",
      badgeClass: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
      dotClass: "bg-zinc-400",
      isIssue: true,
    };
  }

  // Dynamic fallback for any custom checker status stored in `deposits.status`
  return {
    key: s,
    label: humanizeStatusSlug(s),
    shortLabel: humanizeStatusSlug(s),
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    dotClass: "bg-amber-400",
    isIssue: isIssueDepositStatus(s),
  };
}

export function matchesDepositReasonFilter(
  status: string | null | undefined,
  reasonFilter: string,
  checkStatus?: string | null
): boolean {
  if (!reasonFilter || reasonFilter === "all") return true;
  const meta = getDepositReasonMeta(status, checkStatus);
  if (!meta.isIssue) return false;
  if (reasonFilter === "unknown") {
    const standardKeys = new Set([
      "wrong_password",
      "need_2fa",
      "need_phone_verify",
      "captcha_checkpoint",
      "imap_disabled",
    ]);
    return meta.key === "unknown" || !standardKeys.has(meta.key);
  }
  const effectiveRaw = isPendingDepositStatus(status) && checkStatus ? checkStatus : status;
  return (
    meta.key === reasonFilter ||
    String(effectiveRaw || "").toLowerCase().trim() === reasonFilter
  );
}

/**
 * Numeric rank used when sorting the Setor Gmail table by Status column.
 * Orders actionable items first: Live (Pending ACC) -> Butuh Tindakan -> Menunggu Cek -> Diterima -> Ditolak.
 */
export function getDepositStatusSortRank(
  status?: string | null,
  checkStatus?: string | null
): number {
  if (isDepositLivePending(status, checkStatus)) return 0;
  if (isDepositProblematic(status, checkStatus)) return 1;
  if (isDepositPendingQueue(status, checkStatus)) return 2;
  if (isAcceptedDepositStatus(status)) return 3;
  if (isRejectedDepositStatus(status)) return 4;
  return 5;
}
