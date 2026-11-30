export type UserProfile = {
  name: string;
  email: string;
  uid: string;
  role: "User" | "Admin" | "Reseller";
  avatarUrl?: string;
  whatsappChannelUrl?: string;
  danaNumber?: string;
  joinedAt?: string;
};

export const mockUser: UserProfile = {
  name: "Pengguna",
  email: "-",
  uid: "-",
  role: "User",
  danaNumber: "-",
  joinedAt: "-",
  whatsappChannelUrl: "https://whatsapp.com/channel/0029VbEImqX7j6gFzKU9Qy1Y",
};

export type SetorCategory = {
  id: "good" | "captcha" | "bebas";
  label: string;
  price: number;
  description: string;
  badge?: string;
  disabled?: boolean;
};

export const setorCategories: SetorCategory[] = [
  {
    id: "good",
    label: "Setor Gmail Good",
    price: 4500,
    description: "Untuk Gmail dengan status Good",
    badge: "Rekomendasi",
  },
  {
    id: "bebas",
    label: "Setor Gmail Bebas",
    price: 2500,
    description: "Format bebas, fleksibel untuk semua kebutuhan",
    disabled: false,
  },
];

export const defaultPassword = "winter1212";

export const rulesBannerText = "Cek Rules dulu sebelum setor";

export const statusConfig = {
  diterima: { label: "Diterima", className: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" },
  pending: { label: "Di Cek", className: "bg-sky-500/10 text-sky-400 border-sky-500/20" },
  dicek: { label: "Di Cek", className: "bg-sky-500/10 text-sky-400 border-sky-500/20" },
  ditolak: { label: "Ditolak", className: "bg-rose-500/10 text-rose-400 border-rose-500/20" },
  need_2fa: { label: "Butuh 2FA", className: "bg-amber-500/10 text-amber-400 border-amber-500/25" },
  need_phone_verify: {
    label: "Butuh Verifikasi HP",
    className: "bg-amber-500/10 text-amber-400 border-amber-500/25",
  },
  captcha_checkpoint: {
    label: "Terkena Captcha",
    className: "bg-amber-500/10 text-amber-400 border-amber-500/25",
  },
  unknown: { label: "Tidak Diketahui", className: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30" },
  semua: { label: "Semua", className: "" },
} as const;

export type DepositStatus = keyof typeof statusConfig;

export const ACCEPTED_DEPOSIT_STATUSES = ["diterima", "accepted", "sukses", "approved"] as const;
export const PENDING_DEPOSIT_STATUSES = ["pending", "checking", "dicek", "proses", "menunggu"] as const;
export const REJECTED_DEPOSIT_STATUSES = ["ditolak", "rejected", "batal"] as const;
export const ISSUE_DEPOSIT_STATUSES = [
  "need_2fa",
  "need_phone_verify",
  "captcha_checkpoint",
  "unknown",
] as const;
export const ISSUE_CHECK_STATUSES = [
  "need_2fa",
  "need_phone_verify",
  "captcha_checkpoint",
  "unknown",
] as const;

export function isAcceptedDepositStatus(status?: string | null): boolean {
  const s = (status || "").toLowerCase().trim();
  return (ACCEPTED_DEPOSIT_STATUSES as readonly string[]).includes(s);
}

export function isPendingDepositStatus(status?: string | null): boolean {
  const s = (status || "").toLowerCase().trim();
  return (PENDING_DEPOSIT_STATUSES as readonly string[]).includes(s);
}

export function isRejectedDepositStatus(status?: string | null): boolean {
  const s = (status || "").toLowerCase().trim();
  return (REJECTED_DEPOSIT_STATUSES as readonly string[]).includes(s);
}

/**
 * Matches the 4 checker issue statuses AND acts as a safe catch-all bucket for any
 * unrecognized status string so total === diterima + pending + bermasalah + ditolak.
 */
export function isIssueDepositStatus(status?: string | null): boolean {
  const s = (status || "").toLowerCase().trim();
  if ((ISSUE_DEPOSIT_STATUSES as readonly string[]).includes(s)) return true;
  if (!s) return true;
  return (
    !isAcceptedDepositStatus(s) &&
    !isPendingDepositStatus(s) &&
    !isRejectedDepositStatus(s)
  );
}

export function isIssueCheckStatus(checkStatus?: string | null): boolean {
  const cs = (checkStatus || "").toLowerCase().trim();
  return (ISSUE_CHECK_STATUSES as readonly string[]).includes(cs);
}

export function isDepositProblematic(
  status?: string | null,
  checkStatus?: string | null
): boolean {
  return (
    isIssueDepositStatus(status) ||
    (isPendingDepositStatus(status) && isIssueCheckStatus(checkStatus))
  );
}

export function isDepositPendingQueue(
  status?: string | null,
  checkStatus?: string | null
): boolean {
  return isPendingDepositStatus(status) && !isIssueCheckStatus(checkStatus);
}

export function isDepositLivePending(
  status?: string | null,
  checkStatus?: string | null
): boolean {
  return (
    isPendingDepositStatus(status) &&
    (checkStatus || "").toLowerCase().trim() === "live"
  );
}

export function getCheckStatusMeta(checkStatus?: string | null): {
  key: string;
  label: string;
  badgeClass: string;
  dotClass: string;
  isIssue: boolean;
} {
  const cs = (checkStatus || "").toLowerCase().trim();
  if (cs === "live") {
    return {
      key: "live",
      label: "Live",
      badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
      dotClass: "bg-emerald-400",
      isIssue: false,
    };
  }
  if (cs === "dead") {
    return {
      key: "dead",
      label: "Mati / Nonaktif",
      badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/30",
      dotClass: "bg-rose-400",
      isIssue: false,
    };
  }
  if (cs === "need_2fa") {
    return {
      key: "need_2fa",
      label: "Butuh 2FA",
      badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
      dotClass: "bg-amber-400",
      isIssue: true,
    };
  }
  if (cs === "need_phone_verify") {
    return {
      key: "need_phone_verify",
      label: "Butuh Verifikasi HP",
      badgeClass: "bg-orange-500/15 text-orange-300 border-orange-500/30",
      dotClass: "bg-orange-400",
      isIssue: true,
    };
  }
  if (cs === "captcha_checkpoint") {
    return {
      key: "captcha_checkpoint",
      label: "Terkena Captcha",
      badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
      dotClass: "bg-amber-400",
      isIssue: true,
    };
  }
  if (cs === "unknown") {
    return {
      key: "unknown",
      label: "Tidak Diketahui",
      badgeClass: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
      dotClass: "bg-zinc-400",
      isIssue: true,
    };
  }
  return {
    key: "pending",
    label: "Belum Dicek",
    badgeClass: "bg-sky-500/10 text-sky-400 border-sky-500/20",
    dotClass: "bg-sky-400",
    isIssue: false,
  };
}

export function getDepositStatusAdminMeta(
  status?: string | null,
  checkStatus?: string | null
): {
  label: string;
  badgeClass: string;
  dotClass: string;
} {
  const s = (status || "").toLowerCase().trim();
  const cs = (checkStatus || "").toLowerCase().trim();
  if (isAcceptedDepositStatus(s)) {
    return {
      label: "Diterima",
      badgeClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
      dotClass: "bg-emerald-400",
    };
  }
  if (isPendingDepositStatus(s)) {
    if (isIssueCheckStatus(cs)) {
      const checkMeta = getCheckStatusMeta(cs);
      return {
        label: checkMeta.label,
        badgeClass: checkMeta.badgeClass,
        dotClass: checkMeta.dotClass,
      };
    }
    if (s === "checking") {
      return {
        label: "Sedang Dicek",
        badgeClass: "bg-sky-500/10 text-sky-400 border-sky-500/20",
        dotClass: "bg-sky-400 animate-pulse",
      };
    }
    return {
      label: "Menunggu Cek",
      badgeClass: "bg-sky-500/10 text-sky-400 border-sky-500/20",
      dotClass: "bg-sky-400 animate-pulse",
    };
  }
  if (isRejectedDepositStatus(s)) {
    return {
      label: "Ditolak",
      badgeClass: "bg-rose-500/10 text-rose-400 border-rose-500/20",
      dotClass: "bg-rose-400",
    };
  }
  if (s === "live") {
    return getCheckStatusMeta("live");
  }
  if (s === "dead") {
    return getCheckStatusMeta("dead");
  }
  if (s === "wrong_password" || s === "invalid_password" || s === "bad_password" || s === "password_salah" || s === "auth_failed") {
    return {
      label: "Password Salah",
      badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/30",
      dotClass: "bg-rose-400",
    };
  }
  if (s === "need_2fa" || s === "2fa_required" || s === "totp_invalid") {
    return {
      label: "Butuh 2FA",
      badgeClass: "bg-amber-500/10 text-amber-400 border-amber-500/25",
      dotClass: "bg-amber-400",
    };
  }
  if (s === "need_phone_verify" || s === "phone_verify" || s === "verify_phone") {
    return {
      label: "Perlu Verif HP",
      badgeClass: "bg-orange-500/15 text-orange-300 border-orange-500/30",
      dotClass: "bg-orange-400",
    };
  }
  if (s === "captcha_checkpoint" || s === "captcha") {
    return {
      label: "Terkena Captcha",
      badgeClass: "bg-amber-500/10 text-amber-400 border-amber-500/25",
      dotClass: "bg-amber-400",
    };
  }
  if (s === "imap_disabled" || s === "imap_dead" || s === "imap_error" || s === "account_disabled" || s === "disabled") {
    return {
      label: "IMAP Mati / Nonaktif",
      badgeClass: "bg-purple-500/15 text-purple-300 border-purple-500/30",
      dotClass: "bg-purple-400",
    };
  }
  if (s === "unknown") {
    return {
      label: "Tidak Diketahui",
      badgeClass: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
      dotClass: "bg-zinc-400",
    };
  }
  return {
    label: "Tidak Diketahui",
    badgeClass: "bg-amber-500/10 text-amber-300 border-amber-500/25",
    dotClass: "bg-amber-400",
  };
}

export type DepositRecord = {
  id: string;
  gmail: string;
  status: Exclude<DepositStatus, "semua"> | (string & {});
  checkStatus?: string | null;
  lastCheckDetail?: string | null;
  amount: number;
  category: SetorCategory["id"];
  createdAt: string;
  updatedAt?: string;
  note?: string;
};

export const mockDeposits: DepositRecord[] = [];

export type WithdrawalStatus = "diproses" | "berhasil" | "ditolak";

export type WithdrawalRecord = {
  id: string;
  amount: number;
  status: WithdrawalStatus;
  method: "DANA" | "OVO" | "GOPAY" | "SHOPEEPAY" | string;
  accountNumber: string;
  accountName?: string;
  createdAt: string;
  updatedAt?: string;
};

export type TransactionRecord = {
  id: string;
  type: "deposit" | "withdrawal" | "bonus" | "refund" | "adjustment";
  amount: number;
  title: string;
  description: string;
  createdAt: string;
  status: "success" | "pending" | "failed";
};

export const mockWallet = {
  balance: 0,
  minimumWithdrawal: 5000,
  danaNumber: "",
};

export const mockWithdrawals: WithdrawalRecord[] = [];

export const mockTransactions: TransactionRecord[] = [];

export type QuickMenuIconName =
  | "send"
  | "scale"
  | "shield-check"
  | "file-text";

/** Either a link to a route, or an in-page action such as opening the rules. */
export type QuickMenuItem = {
  key: string;
  label: string;
  iconName: QuickMenuIconName;
} & ({ href: string; action?: undefined } | { action: "rules"; href?: undefined });

export const quickMenuItems: QuickMenuItem[] = [
  { key: "setor", label: "Setor", href: "/setor", iconName: "send" },
  { key: "checker", label: "Checker", href: "/checker", iconName: "shield-check" },
  { key: "laporan", label: "Laporan", href: "/laporan", iconName: "file-text" },
];

/* ------------------------------------------------------------------ */
/* Support reports (/laporan)                                          */
/* ------------------------------------------------------------------ */

/** First entry is the default selection in the "Buat Laporan" modal. */
export const reportCategories = [
  "Setoran Gmail",
  "Penarikan Saldo",
  "Bug / Error",
  "Saran & Masukan",
] as const;

export type ReportCategory = (typeof reportCategories)[number];

export type ReportStatus = "baru" | "diproses" | "selesai";

export type ReportReply = {
  id: string;
  from: "user" | "admin";
  body: string;
  createdAt: string;
};

export type ReportTicket = {
  id: string;
  code: string;
  subject: string;
  category: ReportCategory;
  description: string;
  status: ReportStatus;
  createdAt: string;
  attachmentName?: string;
  replies: ReportReply[];
};

/** Empty by design so the "Belum ada laporan" empty state shows on first load. */
export const mockReports: ReportTicket[] = [];

export const timeRanges = [
  { value: "today", label: "Hari ini" },
  { value: "7d", label: "7 Hari" },
  { value: "30d", label: "30 Hari" },
  { value: "all", label: "Semua" },
] as const;

export type TimeRange = (typeof timeRanges)[number]["value"];

export const summaryStats = {
  diterima: 0,
  pending: 0,
  ditolak: 0,
  harga: 4500,
};
