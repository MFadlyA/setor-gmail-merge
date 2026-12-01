"use client";

import * as React from "react";
import {
  Mail,
  CircleCheck,
  CircleX,
  ScanSearch,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  Smartphone,
  ShieldAlert,
  HelpCircle,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { StatusSummaryGrid, type StatusCardItem } from "@/components/ui/status-summary-cards";
import { StatusBadge, type Tone } from "@/components/ui/status";
import { PageShell, Reveal, EmptyState } from "@/components/layout/page-shell";
import {
  TransactionHistorySection,
  useUnifiedTransactionsCount,
} from "@/components/user/transaction-history-section";
import {
  type DepositRecord,
  isAcceptedDepositStatus,
  isRejectedDepositStatus,
  isDepositPendingQueue,
  isDepositProblematic,
  isDepositLivePending,
  getCheckStatusMeta,
} from "@/lib/mock-data";
import { cn, formatDateTime, formatIDR } from "@/lib/utils";
import { useUserProfile } from "@/context/user-profile-context";
import { Skeleton } from "@/components/ui/skeleton";

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

type StatusMetaEntry = {
  label: string;
  tone: Tone;
  icon: React.ReactNode;
};

const FALLBACK_STATUS_META: StatusMetaEntry = {
  label: "Tidak Diketahui",
  tone: "neutral",
  icon: <HelpCircle className="size-3" aria-hidden="true" />,
};

const statusMeta: Record<string, StatusMetaEntry> = {
  diterima: {
    label: "Diterima",
    tone: "success",
    icon: <CircleCheck className="size-3" aria-hidden="true" />,
  },
  accepted: {
    label: "Diterima",
    tone: "success",
    icon: <CircleCheck className="size-3" aria-hidden="true" />,
  },
  pending: {
    label: "Di Cek",
    tone: "info",
    icon: <ScanSearch className="size-3" aria-hidden="true" />,
  },
  dicek: {
    label: "Di Cek",
    tone: "info",
    icon: <ScanSearch className="size-3" aria-hidden="true" />,
  },
  ditolak: {
    label: "Ditolak",
    tone: "danger",
    icon: <CircleX className="size-3" aria-hidden="true" />,
  },
  rejected: {
    label: "Ditolak",
    tone: "danger",
    icon: <CircleX className="size-3" aria-hidden="true" />,
  },
  need_2fa: {
    label: "Butuh 2FA",
    tone: "warning",
    icon: <AlertTriangle className="size-3" aria-hidden="true" />,
  },
  need_phone_verify: {
    label: "Butuh Verifikasi HP",
    tone: "warning",
    icon: <Smartphone className="size-3" aria-hidden="true" />,
  },
  captcha_checkpoint: {
    label: "Terkena Captcha",
    tone: "warning",
    icon: <ShieldAlert className="size-3" aria-hidden="true" />,
  },
  unknown: {
    label: "Tidak Diketahui",
    tone: "neutral",
    icon: <HelpCircle className="size-3" aria-hidden="true" />,
  },
};

const PAGE_SIZE = 10;

/* ------------------------------------------------------------------ */
/* Row                                                                 */
/* ------------------------------------------------------------------ */

function DepositRow({ record, index }: { record: DepositRecord; index: number }) {
  const statusKey = String(record.status || "").toLowerCase().trim();
  const checkKey = String(record.checkStatus || "").toLowerCase().trim();
  const isAccepted = isAcceptedDepositStatus(statusKey);
  const isRejected = isRejectedDepositStatus(statusKey);
  const isLivePending = isDepositLivePending(statusKey, checkKey);
  const isIssue = isDepositProblematic(statusKey, checkKey);
  const isPending = isDepositPendingQueue(statusKey, checkKey);

  const checkMeta = getCheckStatusMeta(checkKey);
  const effectiveMetaKey =
    !isAccepted && !isRejected && isIssue
      ? checkMeta.isIssue
        ? checkMeta.key
        : statusKey
      : statusKey;

  const meta: StatusMetaEntry = isAccepted
    ? statusMeta.accepted
    : isRejected
      ? statusMeta.rejected
      : isLivePending
        ? {
            label: "Menunggu Persetujuan",
            tone: "info",
            icon: <ScanSearch className="size-3" aria-hidden="true" />,
          }
        : isIssue
          ? (statusMeta[effectiveMetaKey] ?? FALLBACK_STATUS_META)
          : statusMeta[statusKey] ?? statusMeta.pending;

  const botSubLabel =
    isLivePending
      ? "Hasil cek bot: Live — menunggu admin"
      : isIssue && checkMeta.isIssue
        ? `Hasil cek bot: ${checkMeta.label}`
        : statusKey === "checking" && !checkKey
          ? "Sedang diperiksa bot..."
          : checkKey && checkKey !== "pending"
            ? `Hasil cek bot: ${checkMeta.label}`
            : null;

  const cleanNote =
    record.note && !/^Password:\s*/i.test(record.note.trim()) ? record.note.trim() : "";

  return (
    <div
      className="animate-fade-up group flex items-center gap-3 px-4 py-3.5 transition-colors duration-300 hover:bg-white/5 sm:gap-4 sm:px-5 md:px-6 md:py-4"
      style={{ animationDelay: `${index * 40}ms` }}
    >
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-2xl transition-transform duration-300 group-hover:scale-105 md:size-11",
          isAccepted && "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20",
          isPending && "bg-sky-500/10 text-sky-400 border border-sky-500/20",
          isRejected && "bg-rose-500/10 text-rose-400 border border-rose-500/20",
          isIssue &&
            (effectiveMetaKey === "unknown"
              ? "bg-zinc-500/15 text-zinc-300 border border-zinc-500/25"
              : "bg-amber-500/10 text-amber-400 border border-amber-500/25"),
        )}
      >
        <Mail className="size-4.5" strokeWidth={2.1} aria-hidden="true" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate font-mono text-[0.82rem] font-semibold text-zinc-100">
          {record.gmail}
        </p>
        <p className="mt-0.5 truncate text-[0.7rem] text-zinc-400">
          {formatDateTime(record.createdAt)} · {record.category === "good" ? "Good" : "Bebas"}
        </p>
        {botSubLabel && (
          <p
            className={cn(
              "mt-0.5 truncate text-[0.68rem] font-medium",
              isLivePending
                ? "text-emerald-400"
                : isIssue
                  ? "text-amber-300"
                  : "text-zinc-400",
            )}
          >
            {botSubLabel}
          </p>
        )}
        {(isRejected || isIssue) && cleanNote && (
          <p
            className={cn(
              "mt-1 truncate text-[0.7rem] font-medium",
              isRejected ? "text-rose-400" : "text-amber-400",
            )}
          >
            {cleanNote}
          </p>
        )}
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="text-[0.85rem] font-bold tracking-tight text-white tabular-nums">
          {formatIDR(record.amount)}
        </span>
        <StatusBadge tone={meta.tone} icon={meta.icon} dot pulse={isPending}>
          {meta.label}
        </StatusBadge>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* View                                                                */
/* ------------------------------------------------------------------ */

type RiwayatStatusFilter = "semua" | "diterima" | "dicek" | "bermasalah" | "ditolak";

const STATUS_FILTER_LABELS: Record<RiwayatStatusFilter, string> = {
  semua: "Semua Status",
  diterima: "Diterima",
  dicek: "Di Cek",
  bermasalah: "Butuh Tindakan",
  ditolak: "Ditolak",
};

export function RiwayatSection() {
  const { deposits, isDepositsLoading } = useUserProfile();
  const txCount = useUnifiedTransactionsCount();
  const [activeSectionTab, setActiveSectionTab] = React.useState<"setor" | "transaksi">("setor");
  const [statusFilter, setStatusFilter] = React.useState<RiwayatStatusFilter>("semua");
  const [currentPage, setCurrentPage] = React.useState(0);
  const touchStartX = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = new URLSearchParams(window.location.search).get("status")?.toLowerCase().trim();
    if (
      raw === "semua" ||
      raw === "diterima" ||
      raw === "dicek" ||
      raw === "bermasalah" ||
      raw === "ditolak"
    ) {
      setStatusFilter(raw);
    }
  }, []);

  const filtered = React.useMemo(() => {
    return deposits
      .filter((d) => {
        if (statusFilter === "diterima") return isAcceptedDepositStatus(d.status);
        if (statusFilter === "dicek") return isDepositPendingQueue(d.status, d.checkStatus);
        if (statusFilter === "bermasalah") return isDepositProblematic(d.status, d.checkStatus);
        if (statusFilter === "ditolak") return isRejectedDepositStatus(d.status);
        return true;
      })
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }, [deposits, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages - 1);
  const visibleDeposits = React.useMemo(
    () => filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
    [filtered, safePage],
  );

  const counts = React.useMemo(() => {
    const base: Record<string, number> = {
      semua: 0,
      diterima: 0,
      dicek: 0,
      bermasalah: 0,
      ditolak: 0,
    };
    for (const d of deposits) {
      base.semua += 1;
      if (isDepositPendingQueue(d.status, d.checkStatus)) {
        base.dicek += 1;
      } else if (isAcceptedDepositStatus(d.status)) {
        base.diterima += 1;
      } else if (isRejectedDepositStatus(d.status)) {
        base.ditolak += 1;
      } else if (isDepositProblematic(d.status, d.checkStatus)) {
        base.bermasalah += 1;
      }
    }
    return base;
  }, [deposits]);

  const riwayatStatusItems: StatusCardItem[] = React.useMemo(
    () => [
      {
        id: "semua",
        title: "Total Setoran",
        value: counts.semua,
        bg: "bg-zinc-950",
        svgType: "circles",
      },
      {
        id: "diterima",
        title: "Diterima",
        value: counts.diterima,
        bg: "bg-emerald-600",
        svgType: "blur2",
      },
      {
        id: "dicek",
        title: "Di Cek",
        value: counts.dicek,
        bg: "bg-sky-600",
        svgType: "blur4",
      },
      {
        id: "bermasalah",
        title: "Butuh Tindakan",
        value: counts.bermasalah,
        bg: "bg-amber-600",
        svgType: "blur4",
      },
      {
        id: "ditolak",
        title: "Ditolak",
        value: counts.ditolak,
        bg: "bg-rose-600",
        svgType: "blur3",
      },
    ],
    [counts],
  );

  const handleStatusCardSelect = (id: string) => {
    const nextId = id as RiwayatStatusFilter;
    setStatusFilter((prev) => (prev === nextId && nextId !== "semua" ? "semua" : nextId));
    setCurrentPage(0);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || totalPages <= 1) return;
    const endX = e.changedTouches[0]?.clientX;
    if (typeof endX !== "number") return;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (delta <= -50 && safePage < totalPages - 1) {
      setCurrentPage(safePage + 1);
    } else if (delta >= 50 && safePage > 0) {
      setCurrentPage(safePage - 1);
    }
  };

  return (
    <div id="riwayat-setoran" className="w-full space-y-4">
      {/* Tab Switcher: Setoran & Transaksi */}
      <Reveal delay={140}>
        <div className="flex items-center justify-center sm:justify-start">
          <div
            role="tablist"
            aria-label="Pilih Setoran atau Transaksi"
            className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/50 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSectionTab === "setor"}
              onClick={() => setActiveSectionTab("setor")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[0.74rem] font-bold transition-all cursor-pointer",
                activeSectionTab === "setor"
                  ? "bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 text-white shadow-sm shadow-sky-500/30"
                  : "text-zinc-400 hover:text-white"
              )}
            >
              <span>Setoran</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSectionTab === "transaksi"}
              onClick={() => setActiveSectionTab("transaksi")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[0.74rem] font-bold transition-all cursor-pointer",
                activeSectionTab === "transaksi"
                  ? "bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 text-white shadow-sm shadow-sky-500/30"
                  : "text-zinc-400 hover:text-white"
              )}
            >
              <span>Transaksi</span>
              {txCount > 0 && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[0.62rem] font-extrabold tabular-nums leading-none",
                    activeSectionTab === "transaksi"
                      ? "bg-white/20 text-white"
                      : "bg-white/10 text-zinc-300"
                  )}
                >
                  {txCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {activeSectionTab === "setor" && (
          <div className="mt-3.5">
            <StatusSummaryGrid
              items={riwayatStatusItems}
              isLoading={isDepositsLoading}
              activeId={statusFilter}
              onSelect={handleStatusCardSelect}
            />
          </div>
        )}
      </Reveal>

      {/* Active Tab Content */}
      {activeSectionTab === "transaksi" ? (
        <Reveal delay={160}>
          <TransactionHistorySection />
        </Reveal>
      ) : (
        <Reveal delay={160}>
          {isDepositsLoading ? (
            <Card className="overflow-hidden border border-white/10 bg-[#121217]/85 backdrop-blur-xl shadow-xl">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5 md:px-6 md:py-4">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3.5 w-32" />
              </div>
              <div className="divide-y divide-white/10">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-3.5 sm:gap-4 sm:px-5 md:px-6 md:py-4">
                    <Skeleton className="size-10 md:size-11 rounded-2xl shrink-0" />
                    <div className="flex-1 space-y-1.5 min-w-0">
                      <Skeleton className="h-4 w-44" />
                      <Skeleton className="h-3 w-32" />
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <Skeleton className="h-4 w-16" />
                      <Skeleton className="h-5 w-16 rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : filtered.length > 0 ? (
            <Card className="overflow-hidden border border-white/10 bg-[#121217]/85 backdrop-blur-xl shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5 md:px-6 md:py-4">
                <div className="flex items-center gap-2">
                  <p className="text-[0.8rem] font-semibold text-white">Daftar Setoran</p>
                  {statusFilter !== "semua" && (
                    <button
                      type="button"
                      onClick={() => {
                        setStatusFilter("semua");
                        setCurrentPage(0);
                      }}
                      className="rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-0.5 text-[0.68rem] font-bold text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                    >
                      {STATUS_FILTER_LABELS[statusFilter]} ×
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[0.72rem] text-zinc-400 tabular-nums">
                    {totalPages > 1
                      ? `${safePage * PAGE_SIZE + 1}–${Math.min((safePage + 1) * PAGE_SIZE, filtered.length)} dari ${filtered.length} Gmail`
                      : `${filtered.length} Gmail`}
                  </span>
                  {totalPages > 1 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                        disabled={safePage === 0}
                        aria-label="Halaman sebelumnya"
                        className="inline-flex size-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <ChevronLeft className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages - 1, p + 1))}
                        disabled={safePage >= totalPages - 1}
                        aria-label="Halaman selanjutnya"
                        className="inline-flex size-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <ChevronRight className="size-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div
                key={`deposits-page-${safePage}`}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
                className="divide-y divide-white/10 touch-pan-y"
              >
                {visibleDeposits.map((record, index) => (
                  <DepositRow key={record.id} record={record} index={index} />
                ))}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-black/25 px-4 py-3 sm:px-5 md:px-6">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                    disabled={safePage === 0}
                    className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/10 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <ChevronLeft className="size-3.5" />
                    <span>Sebelumnya</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    {totalPages <= 7 ? (
                      Array.from({ length: totalPages }).map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setCurrentPage(idx)}
                          aria-label={`Halaman ${idx + 1}`}
                          aria-current={idx === safePage ? "page" : undefined}
                          className={cn(
                            "h-2 rounded-full transition-all cursor-pointer",
                            idx === safePage
                              ? "w-6 bg-sky-400"
                              : "w-2 bg-white/20 hover:bg-white/40"
                          )}
                        />
                      ))
                    ) : (
                      <span className="text-xs font-semibold text-zinc-400 tabular-nums">
                        {safePage + 1} / {totalPages}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages - 1, p + 1))}
                    disabled={safePage >= totalPages - 1}
                    className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/10 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <span>Selanjutnya</span>
                    <ChevronRight className="size-3.5" />
                  </button>
                </div>
              )}
            </Card>
          ) : (
            <EmptyState
              icon={<Mail className="size-6 text-sky-400" aria-hidden="true" />}
              title="Tidak ada setoran"
              description={
                statusFilter !== "semua"
                  ? `Tidak ada setoran dengan status "${STATUS_FILTER_LABELS[statusFilter]}".`
                  : "Belum ada setoran Gmail."
              }
              action={
                statusFilter !== "semua" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("semua");
                      setCurrentPage(0);
                    }}
                    className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-bold text-zinc-200 hover:bg-white/10 transition-all cursor-pointer"
                  >
                    Tampilkan Semua Status
                  </button>
                ) : undefined
              }
            />
          )}
        </Reveal>
      )}
    </div>
  );
}

export function RiwayatView() {
  return (
    <PageShell>
      <div className="flex flex-col justify-center min-h-[calc(100dvh-10rem)] py-6 sm:py-10">
        <div className="w-full my-auto">
          <RiwayatSection />
        </div>
      </div>
    </PageShell>
  );
}
