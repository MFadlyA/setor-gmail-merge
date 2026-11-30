"use client";

import * as React from "react";
import {
  X,
  Check,
  Copy,
  Eye,
  EyeOff,
  Clock,
  ShieldCheck,
  History,
  RotateCcw,
  CheckCircle2,
  XCircle,
  ExternalLink,
  User,
  KeyRound,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/admin/ui/button";
import { Textarea } from "@/components/admin/ui/input";
import { AdminLiveOtpCell } from "@/components/admin/ui/live-otp-cell";
import {
  logAdminCredentialAction,
  maskContactValue,
  revealDepositCredential,
} from "@/components/admin/ui/masked-secret-cell";
import { adminFetch } from "@/lib/api-client";
import {
  isAcceptedDepositStatus,
  isRejectedDepositStatus,
  isDepositPendingQueue,
  isDepositProblematic,
  getCheckStatusMeta,
} from "@/lib/mock-data";
import { getDepositReasonMeta } from "@/lib/deposit-reason";

export interface NormalizedAdminDeposit {
  id: string;
  gmail: string;
  has_password?: boolean;
  has_totp_secret?: boolean;
  has_totp?: boolean;
  contact_info?: string | null;
  status: string;
  check_status?: string | null;
  last_check?: {
    result?: string | null;
    detail?: string | null;
    source?: string | null;
    checked_at?: string | null;
  } | null;
  category_id?: string | null;
  categoryLabel?: string | null;
  category_label?: string | null;
  amount: number;
  note?: string | null;
  userName?: string | null;
  user_name?: string | null;
  userEmail?: string | null;
  user_email?: string | null;
  userDana?: string | null;
  user_dana?: string | null;
  checked_at?: string | null;
  created_at: string;
}

interface TimelineCheckItem {
  id: string;
  stage: string;
  status: string;
  detail: string | null;
  checkedAt: string | null;
}

interface StatusAuditItem {
  id: string;
  actorEmail: string;
  prevStatus: string | null;
  newStatus: string | null;
  adminNote: string | null;
  createdAt: string;
}

function buildContactHref(contact?: string | null): string | null {
  const raw = String(contact || "").trim();
  if (!raw || raw === "-") return null;
  if (raw.startsWith("@") && raw.length > 2) {
    return `https://t.me/${encodeURIComponent(raw.slice(1))}`;
  }
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 9) {
    const intl = digits.startsWith("0")
      ? `62${digits.slice(1)}`
      : digits.startsWith("8")
        ? `62${digits}`
        : digits;
    return `https://wa.me/${intl}`;
  }
  return null;
}

function formatDateId(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DepositDetailDrawer({
  deposit,
  isOpen,
  isUpdating = false,
  onClose,
  onUpdateStatus,
}: {
  deposit: NormalizedAdminDeposit | null;
  isOpen: boolean;
  isUpdating?: boolean;
  onClose: () => void;
  onUpdateStatus: (
    deposit: NormalizedAdminDeposit,
    newStatus: "accepted" | "rejected" | "pending",
    adminNote: string
  ) => Promise<void> | void;
}) {
  const [adminNote, setAdminNote] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [showSecret, setShowSecret] = React.useState(false);
  const [showOtp, setShowOtp] = React.useState(false);
  const [revealedPassword, setRevealedPassword] = React.useState<string | null>(null);
  const [revealedSecret, setRevealedSecret] = React.useState<string | null>(null);
  const [loadingField, setLoadingField] = React.useState<"password" | "totp_secret" | null>(null);
  const [showContact, setShowContact] = React.useState(true);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  const [timelineLoading, setTimelineLoading] = React.useState(false);
  const [checks, setChecks] = React.useState<TimelineCheckItem[]>([]);
  const [statusHistory, setStatusHistory] = React.useState<StatusAuditItem[]>([]);

  const loadTimeline = React.useCallback(async (depositId: string) => {
    setTimelineLoading(true);
    try {
      const res = await adminFetch(
        `/api/admin/deposits/timeline?id=${encodeURIComponent(depositId)}`
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setChecks(Array.isArray(json.checks) ? json.checks : []);
        setStatusHistory(Array.isArray(json.statusHistory) ? json.statusHistory : []);
      } else {
        setChecks([]);
        setStatusHistory([]);
      }
    } catch {
      setChecks([]);
      setStatusHistory([]);
    } finally {
      setTimelineLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!isOpen || !deposit) return;
    setShowPassword(false);
    setShowSecret(false);
    setShowOtp(false);
    setRevealedPassword(null);
    setRevealedSecret(null);
    setLoadingField(null);
    setShowContact(true);
    setAdminNote(deposit.note && deposit.note !== "-" ? deposit.note : "");
    logAdminCredentialAction("REVEAL_CONTACT", deposit.id, deposit.gmail);
    void loadTimeline(deposit.id);
  }, [isOpen, deposit, loadTimeline]);

  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !deposit) return null;

  const reasonMeta = getDepositReasonMeta(deposit.status, deposit.check_status);
  const checkMeta = getCheckStatusMeta(deposit.check_status);
  const isPending = isDepositPendingQueue(deposit.status, deposit.check_status);
  const isIssue = isDepositProblematic(deposit.status, deposit.check_status);
  const isAccepted = isAcceptedDepositStatus(deposit.status);
  const isRejected = isRejectedDepositStatus(deposit.status);
  const lastCheckedAt = deposit.last_check?.checked_at || deposit.checked_at || null;

  const memberName = deposit.userName || deposit.user_name || "Pengguna";
  const memberEmail = deposit.userEmail || deposit.user_email || "-";
  const memberDana = deposit.userDana || deposit.user_dana || "-";
  const catLabel =
    deposit.categoryLabel ||
    deposit.category_label ||
    (deposit.category_id === "bebas" ? "Gmail Bebas" : "Gmail Fresh");
  const hasPassword = Boolean(deposit.has_password || revealedPassword);
  const hasTotpSecret = Boolean(
    deposit.has_totp_secret || deposit.has_totp || revealedSecret
  );
  const password = revealedPassword;
  const totpSecret = revealedSecret;
  const contactInfo = deposit.contact_info && deposit.contact_info !== "-" ? deposit.contact_info : null;
  const contactHref = buildContactHref(contactInfo);

  const ensureCredential = async (
    field: "password" | "totp_secret"
  ): Promise<string | null> => {
    if (field === "password" && revealedPassword) return revealedPassword;
    if (field === "totp_secret" && revealedSecret) return revealedSecret;
    setLoadingField(field);
    try {
      const val = await revealDepositCredential(deposit.id, field);
      if (field === "password") setRevealedPassword(val);
      else setRevealedSecret(val);
      return val;
    } catch {
      return null;
    } finally {
      setLoadingField(null);
    }
  };

  const copyWithFeedback = (val: string, key: string, auditAction?: Parameters<typeof logAdminCredentialAction>[0]) => {
    if (!navigator?.clipboard || !val) return;
    navigator.clipboard.writeText(val);
    if (auditAction) {
      logAdminCredentialAction(auditAction, deposit.id, deposit.gmail);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {/* Right Slide-Over Panel */}
      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl">
        {/* Sticky Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800 bg-zinc-900/90 px-4 py-3.5 sm:px-5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${reasonMeta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${reasonMeta.dotClass}`} />
                {reasonMeta.label}
              </span>
              {deposit.check_status && deposit.check_status !== "pending" && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${checkMeta.badgeClass}`}
                >
                  Bot: {checkMeta.label}
                </span>
              )}
              <span className="rounded-md border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold text-zinc-300">
                {catLabel} •{" "}
                <span className="font-mono text-emerald-400">
                  Rp {Number(deposit.amount || 0).toLocaleString("id-ID")}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 pt-0.5">
              <h3 className="truncate font-mono text-sm font-bold text-emerald-400 select-all">
                {deposit.gmail}
              </h3>
              <button
                type="button"
                onClick={() => copyWithFeedback(deposit.gmail, "gmail")}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer"
                title="Salin Alamat Gmail"
              >
                {copiedKey === "gmail" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            <p className="text-[11px] text-zinc-500">
              Disetor {formatDateId(deposit.created_at)}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:border-zinc-700 hover:text-white cursor-pointer"
            title="Tutup Drawer (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4 text-xs">
          {/* Section 1: Kredensial & OTP 2FA Saat Ini */}
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 space-y-3">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-zinc-300">
              <KeyRound className="h-3.5 w-3.5 text-sky-400" />
              <span>Kredensial &amp; OTP 2FA Saat Ini</span>
            </div>

            <div className="space-y-2.5 divide-y divide-zinc-800/70">
              {/* Password */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-zinc-400">Password Gmail:</span>
                {hasPassword ? (
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-mono text-xs font-bold ${
                        showPassword && password ? "text-sky-300 select-all" : "text-zinc-500 tracking-widest"
                      }`}
                    >
                      {showPassword && password ? password : "••••••••••"}
                    </span>
                    <button
                      type="button"
                      disabled={loadingField === "password"}
                      onClick={async () => {
                        if (showPassword) {
                          setShowPassword(false);
                          return;
                        }
                        const val = await ensureCredential("password");
                        if (val) setShowPassword(true);
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer disabled:opacity-50"
                      title={showPassword ? "Sembunyikan Password" : "Lihat Password"}
                    >
                      {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      disabled={loadingField === "password"}
                      onClick={async () => {
                        const val = await ensureCredential("password");
                        if (val) copyWithFeedback(val, "password");
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer disabled:opacity-50"
                      title="Salin Password"
                    >
                      {copiedKey === "password" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                ) : (
                  <span className="text-zinc-500">-</span>
                )}
              </div>

              {/* Secret 2FA */}
              <div className="flex items-center justify-between gap-2 pt-2.5">
                <span className="text-zinc-400">Secret 2FA Google:</span>
                {hasTotpSecret ? (
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-mono text-xs font-bold ${
                        showSecret && totpSecret ? "text-indigo-300 select-all" : "text-zinc-500 tracking-widest"
                      }`}
                    >
                      {showSecret && totpSecret ? totpSecret : "••••••••••••"}
                    </span>
                    <button
                      type="button"
                      disabled={loadingField === "totp_secret"}
                      onClick={async () => {
                        if (showSecret) {
                          setShowSecret(false);
                          return;
                        }
                        const val = await ensureCredential("totp_secret");
                        if (val) setShowSecret(true);
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer disabled:opacity-50"
                      title={showSecret ? "Sembunyikan Secret" : "Lihat Secret"}
                    >
                      {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      disabled={loadingField === "totp_secret"}
                      onClick={async () => {
                        const val = await ensureCredential("totp_secret");
                        if (val) copyWithFeedback(val, "secret");
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer disabled:opacity-50"
                      title="Salin Secret 2FA"
                    >
                      {copiedKey === "secret" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                ) : (
                  <span className="text-zinc-500">Tidak diisi</span>
                )}
              </div>

              {/* OTP Live */}
              <div className="flex items-center justify-between gap-2 pt-2.5">
                <span className="text-zinc-400">OTP 2FA Saat Ini:</span>
                {hasTotpSecret ? (
                  showOtp && totpSecret ? (
                    <AdminLiveOtpCell
                      secret={totpSecret}
                      onCopy={() =>
                        logAdminCredentialAction("COPY_OTP", deposit.id, deposit.gmail)
                      }
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={loadingField === "totp_secret"}
                      onClick={async () => {
                        const val = await ensureCredential("totp_secret");
                        if (val) setShowOtp(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-950/40 hover:bg-amber-950/70 px-2.5 py-1 text-[11px] font-bold text-amber-300 cursor-pointer disabled:opacity-50"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Tampilkan OTP Live</span>
                    </button>
                  )
                ) : (
                  <span className="text-zinc-500">-</span>
                )}
              </div>
            </div>
          </section>

          {/* Section 2: Penyetor & Kontak */}
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 space-y-2.5">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-zinc-300">
              <User className="h-3.5 w-3.5 text-cyan-400" />
              <span>Penyetor &amp; Kontak</span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Member:</span>
                <span className="font-semibold text-zinc-100 text-right">
                  {memberName}{" "}
                  <span className="text-zinc-400 font-normal">({memberEmail})</span>
                </span>
              </div>

              {memberDana && memberDana !== "-" && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Nomor DANA Profil:</span>
                  <span className="font-mono text-zinc-200">{memberDana}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/70">
                <span className="text-zinc-400">Kontak TG / WA:</span>
                {contactInfo ? (
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-cyan-300 select-all">
                      {showContact ? contactInfo : maskContactValue(contactInfo)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowContact((prev) => !prev)}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer"
                      title={showContact ? "Mask Kontak" : "Tampilkan Kontak"}
                    >
                      {showContact ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyWithFeedback(contactInfo, "contact", "COPY_CONTACT")}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer"
                      title="Salin Kontak"
                    >
                      {copiedKey === "contact" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {contactHref && (
                      <a
                        href={contactHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                        title="Hubungi Penyetor"
                      >
                        <span>Hubungi</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </div>
                ) : (
                  <span className="text-zinc-500">Belum diisi penyetor</span>
                )}
              </div>
            </div>
          </section>

          {/* Section 3: Timeline Cek (deposit_checks) */}
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span>Timeline Cek (`deposit_checks`)</span>
              </div>
              <button
                type="button"
                onClick={() => loadTimeline(deposit.id)}
                disabled={timelineLoading}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
                title="Muat ulang timeline"
              >
                <RefreshCw className={`h-3 w-3 ${timelineLoading ? "animate-spin" : ""}`} />
                <span>Muat Ulang</span>
              </button>
            </div>

            {timelineLoading ? (
              <div className="space-y-2 py-1">
                <div className="h-10 rounded-lg bg-zinc-800/50 animate-pulse" />
                <div className="h-10 rounded-lg bg-zinc-800/50 animate-pulse" />
              </div>
            ) : checks.length === 0 ? (
              <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-3 text-[11px] text-zinc-400 space-y-1">
                <div className="flex items-center justify-between">
                  <span>Status Terakhir (`deposits.status`):</span>
                  <span className={`font-semibold px-2 py-0.5 rounded border text-[10px] ${reasonMeta.badgeClass}`}>
                    {reasonMeta.label}
                  </span>
                </div>
                <p className="text-zinc-500">
                  {lastCheckedAt
                    ? `Terakhir diperiksa pada ${formatDateId(lastCheckedAt)}. Belum ada baris log tambahan di deposit_checks.`
                    : "Belum ada rekaman pengecekan otomatis di tabel deposit_checks untuk akun ini."}
                </p>
              </div>
            ) : (
              <ol className="relative ml-2 border-l border-zinc-800 space-y-3 pl-4 py-1">
                {checks.map((chk) => {
                  const chkMeta = getDepositReasonMeta(chk.status);
                  return (
                    <li key={chk.id} className="relative space-y-1">
                      <span
                        className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-zinc-950 ${chkMeta.dotClass}`}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-zinc-200">
                            {chk.stage}
                          </span>
                          <span
                            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold ${chkMeta.badgeClass}`}
                          >
                            {chkMeta.label}
                          </span>
                        </div>
                        <span className="text-[10px] text-zinc-500">
                          {formatDateId(chk.checkedAt)}
                        </span>
                      </div>
                      {chk.detail && (
                        <p className="text-[11px] text-zinc-300 break-words bg-zinc-950/80 border border-zinc-800/80 rounded-lg px-2.5 py-1.5">
                          {chk.detail}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {/* Section 4: Riwayat Terima / Tolak */}
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 space-y-2.5">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-zinc-300">
              <History className="h-3.5 w-3.5 text-purple-400" />
              <span>Riwayat Terima / Tolak</span>
            </div>

            {timelineLoading ? (
              <div className="h-10 rounded-lg bg-zinc-800/50 animate-pulse" />
            ) : statusHistory.length > 0 ? (
              <div className="space-y-2">
                {statusHistory.map((item) => {
                  const targetMeta = getDepositReasonMeta(item.newStatus);
                  const prevMeta = item.prevStatus ? getDepositReasonMeta(item.prevStatus) : null;
                  return (
                    <div
                      key={item.id}
                      className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-2.5 space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 text-[11px]">
                          {prevMeta && (
                            <>
                              <span className="text-zinc-400">{prevMeta.shortLabel}</span>
                              <span className="text-zinc-600">&rarr;</span>
                            </>
                          )}
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${targetMeta.badgeClass}`}
                          >
                            {targetMeta.label}
                          </span>
                        </div>
                        <span className="text-[10px] text-zinc-500">
                          {formatDateId(item.createdAt)}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Oleh: <span className="font-mono text-zinc-200">{item.actorEmail}</span>
                      </div>
                      {item.adminNote && (
                        <p className="text-[11px] text-zinc-300 italic">
                          &ldquo;{item.adminNote}&rdquo;
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : isAccepted || isRejected ? (
              <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-2.5 text-[11px] text-zinc-400">
                <div className="flex items-center justify-between">
                  <span>
                    Status: <b className="text-zinc-200">{reasonMeta.label}</b>
                  </span>
                  <span className="text-[10px] text-zinc-500">
                    {formatDateId(lastCheckedAt || deposit.created_at)}
                  </span>
                </div>
                {deposit.note && deposit.note !== "-" && (
                  <p className="mt-1 text-zinc-300">Catatan: {deposit.note}</p>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-zinc-500" />
                <span>Belum ada keputusan Terima / Tolak pada setoran ini.</span>
              </p>
            )}
          </section>

          {/* Section 5: Kolom Catatan Admin */}
          <section className="space-y-1.5">
            <Textarea
              label="Catatan Admin / Alasan Verifikasi"
              placeholder="Contoh: Email valid & 2FA sesuai / Password salah / Perlu verifikasi ulang..."
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
              disabled={isAccepted || isUpdating}
            />
            {isAccepted && (
              <p className="text-[11px] text-emerald-400/90">
                Setoran ini sudah diterima dan reward telah dicairkan ke saldo pengguna.
              </p>
            )}
          </section>
        </div>

        {/* Sticky Action Footer */}
        <div className="border-t border-zinc-800 bg-zinc-900/95 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={isUpdating}>
              Tutup
            </Button>

            {(isPending || isIssue || isRejected) && (
              <div className="flex flex-wrap items-center gap-2">
                {(isIssue || isRejected) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isUpdating}
                    onClick={() =>
                      onUpdateStatus(
                        deposit,
                        "pending",
                        adminNote.trim() || "Direset ke Pending oleh Admin"
                      )
                    }
                    className="text-sky-300 border-sky-500/30"
                  >
                    <RotateCcw className="h-3.5 w-3.5 mr-1" />
                    Reset Pending
                  </Button>
                )}

                {!isRejected && (
                  <Button
                    variant="danger"
                    size="sm"
                    isLoading={isUpdating}
                    onClick={() =>
                      onUpdateStatus(
                        deposit,
                        "rejected",
                        adminNote.trim() || "Ditolak Admin"
                      )
                    }
                  >
                    <XCircle className="h-3.5 w-3.5 mr-1" />
                    Tolak
                  </Button>
                )}

                <Button
                  variant="success"
                  size="sm"
                  isLoading={isUpdating}
                  onClick={() =>
                    onUpdateStatus(
                      deposit,
                      "accepted",
                      adminNote.trim() || "Disetujui Admin"
                    )
                  }
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                  Terima &amp; Cairkan
                </Button>
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
