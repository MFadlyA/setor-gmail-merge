"use client";

import * as React from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { adminFetch } from "@/lib/api-client";
import { computeTotpCode, formatOtpCode, parseTotpSecretInput } from "@/lib/totp";
import { isValidStrictGmail } from "@/lib/security";
import { cn, formatDateTime } from "@/lib/utils";
import {
  isAcceptedDepositStatus,
  isDepositPendingQueue,
  isDepositProblematic,
  isRejectedDepositStatus,
} from "@/lib/mock-data";

interface VaultAccount {
  id: string;
  depositId: string | null;
  gmail: string;
  secret: string;
  status: string;
  checkStatus: string | null;
  categoryId: string | null;
  source: "deposit" | "user_setor" | "admin_manual";
  createdAt: string;
}

type StatusFilter = "all" | "draft" | "pending" | "accepted" | "problem" | "rejected";

function getStatusBadge(acc: VaultAccount): { label: string; className: string } {
  if (acc.source === "admin_manual" || acc.status === "manual") {
    return {
      label: "Manual Admin",
      className: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    };
  }
  if (acc.source === "user_setor" || acc.status === "draft") {
    return {
      label: "Baru Diisi User",
      className: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
    };
  }
  if (isAcceptedDepositStatus(acc.status)) {
    return {
      label: "Diterima",
      className: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    };
  }
  if (isRejectedDepositStatus(acc.status)) {
    return {
      label: "Ditolak",
      className: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    };
  }
  if (isDepositProblematic(acc.status, acc.checkStatus || undefined)) {
    return {
      label: "Butuh Tindakan",
      className: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    };
  }
  if (isDepositPendingQueue(acc.status, acc.checkStatus || undefined)) {
    return {
      label: "Di Cek",
      className: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    };
  }
  return {
    label: acc.status || "Pending",
    className: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
  };
}

function LiveOtpCard({
  account,
  onDeleteVault,
}: {
  account: VaultAccount;
  onDeleteVault?: (email: string) => void;
}) {
  const [code, setCode] = React.useState("------");
  const [remaining, setRemaining] = React.useState(30);
  const [copiedOtp, setCopiedOtp] = React.useState(false);
  const [copiedEmail, setCopiedEmail] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    const tick = async () => {
      try {
        const res = await computeTotpCode(account.secret);
        if (active) {
          setCode(res.code);
          setRemaining(res.remaining);
        }
      } catch {
        if (active) setCode("------");
      }
    };
    void tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [account.secret]);

  const handleCopyOtp = async () => {
    if (!code || code === "------") return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedOtp(true);
      toast.success(`OTP ${formatOtpCode(code)} disalin`, {
        description: account.gmail,
      });
      window.setTimeout(() => setCopiedOtp(false), 1600);
    } catch {
      toast.error("Gagal menyalin OTP");
    }
  };

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(account.gmail);
      setCopiedEmail(true);
      toast.success(`Email disalin: ${account.gmail}`);
      window.setTimeout(() => setCopiedEmail(false), 1600);
    } catch {
      toast.error("Gagal menyalin email");
    }
  };

  const progressPercent = (remaining / 30) * 100;
  const isExpiring = remaining <= 5;
  const badge = getStatusBadge(account);
  const canDelete = account.source !== "deposit" && Boolean(onDeleteVault);

  return (
    <div
      className={cn(
        "relative flex flex-col justify-between rounded-2xl border bg-gradient-to-b from-[#151824]/95 to-[#0f111a]/95 p-4 shadow-lg transition-all",
        isExpiring
          ? "border-amber-500/45 shadow-amber-500/10"
          : "border-white/10 hover:border-indigo-400/40"
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={handleCopyEmail}
            title="Klik untuk menyalin alamat Gmail"
            className="group flex items-center gap-1.5 min-w-0 text-left cursor-pointer"
          >
            <span className="font-mono text-xs sm:text-[13px] font-bold text-white truncate group-hover:text-sky-300 transition-colors">
              {account.gmail}
            </span>
            {copiedEmail ? (
              <Check className="size-3 text-emerald-400 shrink-0" />
            ) : (
              <Copy className="size-3 text-zinc-500 group-hover:text-sky-400 shrink-0" />
            )}
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={cn(
                "rounded-full border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap",
                badge.className
              )}
            >
              {badge.label}
            </span>
            {canDelete && (
              <button
                type="button"
                onClick={() => onDeleteVault?.(account.gmail)}
                title="Hapus dari vault"
                className="rounded-lg p-1 text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
              >
                <Trash2 className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        <p className="mt-1 text-[10px] text-zinc-500">
          {formatDateTime(account.createdAt)}
          {account.categoryId
            ? ` · ${account.categoryId === "bebas" ? "Gmail Lama" : "Gmail Fresh"}`
            : ""}
        </p>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <button
            type="button"
            onClick={handleCopyOtp}
            className={cn(
              "font-mono text-2xl sm:text-[1.75rem] font-black tracking-wider leading-none transition-colors cursor-pointer",
              isExpiring ? "text-amber-300" : "text-amber-400 hover:text-amber-300"
            )}
            title="Klik untuk menyalin kode OTP"
          >
            {formatOtpCode(code)}
          </button>
          <span
            className={cn(
              "font-mono text-[11px] font-bold tabular-nums",
              isExpiring ? "text-rose-400" : "text-zinc-400"
            )}
          >
            {remaining}s
          </span>
        </div>

        <button
          type="button"
          onClick={handleCopyOtp}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all active:scale-95 cursor-pointer shrink-0",
            copiedOtp
              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
              : "bg-indigo-500/20 hover:bg-indigo-500 text-indigo-200 hover:text-white border border-indigo-400/35"
          )}
        >
          {copiedOtp ? (
            <>
              <Check className="size-3.5" />
              <span>Tersalin</span>
            </>
          ) : (
            <>
              <Copy className="size-3.5" />
              <span>Salin OTP</span>
            </>
          )}
        </button>
      </div>

      <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-zinc-800/90">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-300",
            isExpiring
              ? "bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.6)]"
              : "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.55)]"
          )}
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </div>
  );
}

export function TwoFaView() {
  const [accounts, setAccounts] = React.useState<VaultAccount[]>([]);
  const [adminEmail, setAdminEmail] = React.useState<string | null>(null);
  const [authMode, setAuthMode] = React.useState<"admin" | "vault" | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all");

  // Vault password unlock state (when unauthenticated)
  const [showVaultInput, setShowVaultInput] = React.useState(false);
  const [vaultPassword, setVaultPassword] = React.useState("");
  const [isUnlockingVault, setIsUnlockingVault] = React.useState(false);
  const [vaultUnlockError, setVaultUnlockError] = React.useState<string | null>(null);

  // Optional admin manual add form
  const [showManualForm, setShowManualForm] = React.useState(false);
  const [manualEmail, setManualEmail] = React.useState("");
  const [manualSecret, setManualSecret] = React.useState("");
  const [isAddingManual, setIsAddingManual] = React.useState(false);

  const loadVault = React.useCallback(async (silent = false) => {
    if (!silent) setIsRefreshing(true);
    try {
      const res = await adminFetch("/api/admin/totp-accounts", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setAuthError("Halaman ini khusus Admin (komangabiw@gmail.com).");
        setAuthMode(null);
        setAccounts([]);
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        if (!silent) {
          toast.error(data?.error || "Gagal memuat data 2FA Vault.");
        }
        return;
      }
      setAuthError(null);
      setAuthMode(data.authMode === "vault" ? "vault" : "admin");
      setAdminEmail(data.adminEmail || null);
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
    } catch {
      if (!silent) {
        toast.error("Gagal menghubungi server 2FA Vault.");
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const handleUnlockVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultPassword || isUnlockingVault) return;
    setIsUnlockingVault(true);
    setVaultUnlockError(null);
    try {
      const res = await fetch("/api/2fa/vault-unlock", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({ password: vaultPassword }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setVaultUnlockError(data?.error || "Password vault salah.");
        setVaultPassword("");
        return;
      }
      setVaultPassword("");
      setShowVaultInput(false);
      toast.success("Vault berhasil dibuka.");
      await loadVault(false);
    } catch {
      setVaultUnlockError("Gagal menghubungi server. Coba lagi.");
    } finally {
      setIsUnlockingVault(false);
    }
  };

  const handleLockVault = async () => {
    try {
      await fetch("/api/2fa/vault-unlock", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "X-Requested-With": "XMLHttpRequest" },
      });
    } catch {}
    setAuthMode(null);
    setAccounts([]);
    setAuthError("Vault dikunci. Masuk sebagai Admin atau buka ulang Vault.");
    toast.info("Vault dikunci.");
  };

  React.useEffect(() => {
    void loadVault(false);
  }, [loadVault]);

  React.useEffect(() => {
    if (authError) return;
    const interval = window.setInterval(() => {
      void loadVault(true);
    }, 20_000);
    return () => window.clearInterval(interval);
  }, [loadVault, authError]);

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = manualEmail.trim().toLowerCase();
    if (!isValidStrictGmail(cleanEmail)) {
      toast.error("Format Gmail tidak valid.");
      return;
    }
    const parsedSecret = parseTotpSecretInput(manualSecret);
    if (!parsedSecret) {
      toast.error("Secret Key Base32 tidak valid.");
      return;
    }

    setIsAddingManual(true);
    try {
      const res = await adminFetch("/api/admin/totp-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, secret: parsedSecret }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Gagal menambah 2FA manual.");
        return;
      }
      setManualEmail("");
      setManualSecret("");
      setShowManualForm(false);
      toast.success(`2FA untuk ${cleanEmail} ditambahkan.`);
      void loadVault(true);
    } finally {
      setIsAddingManual(false);
    }
  };

  const handleDeleteVault = async (email: string) => {
    try {
      const res = await adminFetch("/api/admin/totp-accounts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Gagal menghapus entri 2FA.");
        return;
      }
      setAccounts((prev) => prev.filter((a) => a.gmail.toLowerCase() !== email.toLowerCase()));
      toast.info(`Entri 2FA ${email} dihapus.`);
    } catch {
      toast.error("Gagal menghapus entri 2FA.");
    }
  };

  const filteredAccounts = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (q && !acc.gmail.toLowerCase().includes(q)) return false;
      if (statusFilter === "all") return true;
      if (statusFilter === "draft") {
        return acc.source === "user_setor" || acc.source === "admin_manual";
      }
      if (statusFilter === "accepted") return isAcceptedDepositStatus(acc.status);
      if (statusFilter === "rejected") return isRejectedDepositStatus(acc.status);
      if (statusFilter === "problem") {
        return isDepositProblematic(acc.status, acc.checkStatus || undefined);
      }
      if (statusFilter === "pending") {
        return (
          acc.source === "deposit" &&
          isDepositPendingQueue(acc.status, acc.checkStatus || undefined)
        );
      }
      return true;
    });
  }, [accounts, searchQuery, statusFilter]);

  if (authError) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-white/12 bg-gradient-to-b from-[#151824] via-[#11131c] to-[#0c0d14] p-6 text-center shadow-2xl space-y-4">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-indigo-500/15 border border-indigo-400/30 text-indigo-400 shadow-lg shadow-indigo-500/15">
            <ShieldAlert className="size-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-white tracking-tight">
              Winter 2FA Vault
            </h1>
            <p className="mt-1 text-xs text-zinc-400 leading-relaxed">{authError}</p>
          </div>

          {!showVaultInput ? (
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowVaultInput(true);
                  setVaultUnlockError(null);
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition-all active:scale-[0.99] cursor-pointer"
              >
                <Lock className="size-4" />
                <span>Vault</span>
              </button>
              <a
                href="https://www.setorgmail.com/login"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 px-4 py-2.5 text-sm font-semibold text-zinc-200 transition-all"
              >
                Masuk sebagai Admin
              </a>
            </div>
          ) : (
            <form onSubmit={handleUnlockVault} className="space-y-3 pt-1 text-left">
              <div className="relative">
                <KeyRound className="size-4 text-indigo-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="password"
                  value={vaultPassword}
                  onChange={(e) => {
                    setVaultPassword(e.target.value);
                    if (vaultUnlockError) setVaultUnlockError(null);
                  }}
                  placeholder="Masukkan password vault..."
                  autoComplete="off"
                  autoFocus
                  required
                  className="w-full rounded-xl border border-white/15 bg-black/55 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-indigo-400/70 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                />
              </div>

              {vaultUnlockError && (
                <p className="text-xs font-semibold text-rose-400 text-center">
                  {vaultUnlockError}
                </p>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowVaultInput(false);
                    setVaultPassword("");
                    setVaultUnlockError(null);
                  }}
                  className="flex-1 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 py-2.5 text-xs font-semibold text-zinc-300 transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!vaultPassword || isUnlockingVault}
                  className="flex-[2] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 disabled:opacity-50 py-2.5 text-xs sm:text-sm font-bold text-white shadow-md shadow-indigo-500/25 transition-all cursor-pointer"
                >
                  <Lock className="size-3.5" />
                  <span>{isUnlockingVault ? "Memverifikasi..." : "Buka Vault"}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-zinc-950 text-white">
      {/* Admin Top Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/30">
              <Shield className="size-4.5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-white truncate">
                  Winter 2FA Vault
                </h1>
                <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                  Admin Only
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 truncate">
                2fa.setorgmail.com{adminEmail ? ` · ${adminEmail}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowManualForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/35 bg-indigo-500/15 px-3 py-1.5 text-xs font-bold text-indigo-200 hover:bg-indigo-500/25 hover:text-white transition-all cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>Tambah Manual</span>
            </button>

            <button
              type="button"
              onClick={() => void loadVault(false)}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 hover:text-white transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={cn("size-3.5", isRefreshing && "animate-spin")} />
              <span>Segarkan</span>
            </button>

            {authMode === "vault" && (
              <button
                type="button"
                onClick={() => void handleLockVault()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 transition-all cursor-pointer"
              >
                <Lock className="size-3.5" />
                <span>Kunci Vault</span>
              </button>
            )}

            <a
              href="https://www.setorgmail.com/admin"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200 transition-all"
            >
              <ArrowLeft className="size-3.5" />
              <span>Dashboard Admin</span>
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-5 sm:px-6 sm:py-6">
        {/* Optional Manual Add Form */}
        {showManualForm && (
          <form
            onSubmit={handleAddManual}
            className="rounded-2xl border border-indigo-500/30 bg-[#121420] p-4 shadow-xl"
          >
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-5 relative">
                <Mail className="size-3.5 text-indigo-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  value={manualEmail}
                  onChange={(e) => setManualEmail(e.target.value)}
                  placeholder="contoh@gmail.com"
                  required
                  className="w-full rounded-xl border border-white/10 bg-black/50 pl-9 pr-3 py-2 text-xs sm:text-sm font-mono text-white placeholder:text-zinc-500 focus:border-indigo-400/70 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-5 relative">
                <KeyRound className="size-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={manualSecret}
                  onChange={(e) => setManualSecret(e.target.value)}
                  placeholder="Secret Key Base32..."
                  required
                  className="w-full rounded-xl border border-white/10 bg-black/50 pl-9 pr-3 py-2 text-xs sm:text-sm font-mono text-white placeholder:text-zinc-500 focus:border-indigo-400/70 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={isAddingManual}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-md disabled:opacity-50 cursor-pointer"
              >
                <Plus className="size-4" />
                <span>{isAddingManual ? "Menyimpan..." : "Simpan"}</span>
              </button>
            </div>
          </form>
        )}

        {/* Search & Filter Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#11131c]/90 p-3.5">
          <div className="relative flex-1 min-w-0">
            <Search className="size-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari alamat Gmail..."
              className="w-full rounded-xl border border-white/10 bg-black/50 pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:border-sky-500/60 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "Semua" },
                { id: "draft", label: "Baru / Manual" },
                { id: "pending", label: "Di Cek" },
                { id: "accepted", label: "Diterima" },
                { id: "problem", label: "Butuh Tindakan" },
                { id: "rejected", label: "Ditolak" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={cn(
                  "rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition-all cursor-pointer border",
                  statusFilter === f.id
                    ? "bg-sky-500/20 border-sky-400/50 text-sky-300"
                    : "bg-black/40 border-white/10 text-zinc-400 hover:text-white hover:bg-white/5"
                )}
              >
                {f.label}
              </button>
            ))}

            <span className="ml-1 rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-bold text-indigo-300 tabular-nums">
              {filteredAccounts.length} akun
            </span>
          </div>
        </div>

        {/* Live OTP Grid */}
        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="h-32 animate-pulse rounded-2xl border border-white/10 bg-zinc-900/70"
              />
            ))}
          </div>
        ) : filteredAccounts.length === 0 ? (
          <div className="rounded-3xl border border-white/10 bg-[#11131c]/80 p-10 text-center">
            <Shield className="mx-auto size-8 text-zinc-600" />
            <p className="mt-3 text-sm font-bold text-zinc-200">
              {accounts.length === 0
                ? "Belum ada kode 2FA yang tersimpan"
                : "Tidak ada akun yang cocok dengan filter"}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Setiap kode 2FA yang dimasukkan user di halaman Setor akan otomatis muncul di sini dengan OTP live.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredAccounts.map((acc) => (
              <LiveOtpCard
                key={acc.id}
                account={acc}
                onDeleteVault={acc.source !== "deposit" ? handleDeleteVault : undefined}
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
