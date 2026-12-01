"use client";

import * as React from "react";
import {
  BanknoteArrowDown,
  BanknoteArrowUp,
  Gift,
  ReceiptText,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/layout/page-shell";
import { useUserProfile } from "@/context/user-profile-context";
import { cn, formatDateTime, formatIDR } from "@/lib/utils";
import { EWALLET_CONFIGS, type EWalletMethod } from "@/components/ui/ewallet-logos";
import { type TransactionRecord, type WithdrawalStatus } from "@/lib/mock-data";

const withdrawalMeta: Record<
  WithdrawalStatus,
  { label: string; tone: "success" | "warning" | "info" | "danger" }
> = {
  pending: { label: "MENUNGGU", tone: "info" },
  processing: { label: "DIPROSES", tone: "info" },
  success: { label: "BERHASIL", tone: "success" },
  rejected: { label: "DITOLAK", tone: "danger" },
  failed: { label: "GAGAL", tone: "danger" },
};

const transactionIcons: Record<TransactionRecord["type"], LucideIcon> = {
  deposit: BanknoteArrowDown,
  withdrawal: BanknoteArrowUp,
  bonus: Gift,
  refund: BanknoteArrowDown,
  adjustment: BanknoteArrowDown,
};

const transactionTones: Record<TransactionRecord["type"], string> = {
  deposit: "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20",
  withdrawal: "bg-rose-500/10 text-rose-400 border border-rose-500/20",
  bonus: "bg-amber-500/10 text-amber-400 border border-amber-500/20",
  refund: "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20",
  adjustment: "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20",
};

type UnifiedTransaction = {
  id: string;
  type: TransactionRecord["type"];
  amount: number;
  title: string;
  description: string;
  createdAt: string;
  status?: WithdrawalStatus;
  method?: string;
  accountNumber?: string;
};

function formatDanaRecipient(accountName?: string | null): string {
  const clean = String(accountName || "").trim();
  if (!clean || clean === "-") return "";
  const withoutPrefix = clean.replace(/^DNID\s+/i, "").trim();
  return withoutPrefix || clean;
}

function TransactionRow({ record, index }: { record: UnifiedTransaction; index: number }) {
  const isWithdrawal = record.type === "withdrawal";
  const isRefund =
    record.type === "refund" ||
    record.title.toLowerCase().includes("pengembalian dana");
  const methodKey = isWithdrawal ? ((record.method || "DANA").toUpperCase() as EWalletMethod) : null;
  const config = methodKey ? (EWALLET_CONFIGS[methodKey] || EWALLET_CONFIGS.DANA) : null;
  const isCredit =
    record.type === "deposit" ||
    record.type === "bonus" ||
    record.type === "adjustment" ||
    isRefund;

  const Icon = isWithdrawal
    ? BanknoteArrowUp
    : isRefund
      ? BanknoteArrowDown
      : transactionIcons[record.type] || ReceiptText;
  const toneClass = isWithdrawal
    ? "bg-rose-500/10 text-rose-400 border border-rose-500/20"
    : isRefund
      ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
      : transactionTones[record.type] || "bg-white/5 text-zinc-300 border border-white/10";

  const displayDescription = isRefund ? "Refund penarikan" : record.description;

  return (
    <div
      className="animate-fade-up flex items-center gap-3 px-4 py-3.5 transition-colors duration-300 hover:bg-white/5 sm:gap-4 sm:px-5 md:px-6 md:py-4"
      style={{ animationDelay: `${index * 40}ms` }}
    >
      {config ? (
        <span
          className="flex size-10 shrink-0 items-center justify-center rounded-xl font-bold text-xs shadow-2xs border"
          style={{
            backgroundColor: `${config.brandColor}15`,
            color: config.brandColor,
            borderColor: `${config.brandColor}30`,
          }}
        >
          {config.name}
        </span>
      ) : (
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl shadow-2xs", toneClass)}>
          <Icon className="size-4" strokeWidth={2.2} aria-hidden="true" />
        </span>
      )}

      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate text-[0.82rem] font-semibold text-white">{record.title}</p>
        <p className="text-[0.72rem] text-zinc-300 break-words leading-snug">
          {displayDescription}
        </p>
        <p className="text-[0.66rem] text-zinc-500">
          {formatDateTime(record.createdAt)}
        </p>
      </div>

      <div className="flex flex-col items-end gap-1 shrink-0">
        <span
          className={cn(
            "text-[0.85rem] font-bold tracking-tight tabular-nums",
            isCredit ? "text-emerald-400" : "text-rose-400"
          )}
        >
          {isCredit ? "+" : "-"}
          {formatIDR(record.amount)}
        </span>
        {record.status && (
          <StatusBadge
            tone={withdrawalMeta[record.status]?.tone || "info"}
            className="text-[0.62rem] py-0 px-2 font-bold"
          >
            {withdrawalMeta[record.status]?.label || record.status.toUpperCase()}
          </StatusBadge>
        )}
      </div>
    </div>
  );
}

export function useUnifiedTransactionsCount(): number {
  const { transactions, withdrawals } = useUserProfile();
  return React.useMemo(() => {
    const nonDupTx = transactions.filter(
      (t) => !(t.type === "withdrawal" && withdrawals.length > 0)
    );
    return nonDupTx.length + withdrawals.length;
  }, [transactions, withdrawals]);
}

export function TransactionHistorySection() {
  const { withdrawals, transactions, isHistoryLoading } = useUserProfile();

  const unifiedTransactions: UnifiedTransaction[] = React.useMemo(() => {
    const list: UnifiedTransaction[] = [];

    for (const t of transactions) {
      if (t.type === "withdrawal" && withdrawals.length > 0) continue;
      list.push({
        id: t.id,
        type: t.type,
        amount: t.amount,
        title: t.title,
        description: t.description,
        createdAt: t.createdAt,
      });
    }

    for (const w of withdrawals) {
      const config =
        EWALLET_CONFIGS[(w.method || "DANA").toUpperCase() as EWalletMethod] ||
        EWALLET_CONFIGS.DANA;
      const recipientName = formatDanaRecipient(w.accountName);
      const ownerPart = recipientName ? ` • Penerima: ${recipientName}` : "";
      list.push({
        id: `wd-${w.id}`,
        type: "withdrawal",
        amount: w.amount,
        title: `Penarikan ${config.name}`,
        description: `${w.accountNumber || "-"}${ownerPart}`,
        createdAt: w.createdAt,
        status: w.status,
        method: w.method,
        accountNumber: w.accountNumber,
      });
    }

    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [transactions, withdrawals]);

  if (isHistoryLoading) {
    return (
      <Card className="overflow-hidden border border-white/10 bg-[#121217]/85 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5 md:px-6 md:py-4">
          <p className="text-[0.8rem] font-semibold text-white">Riwayat Transaksi</p>
          <Skeleton className="h-4 w-14 rounded-full" />
        </div>
        <div className="divide-y divide-white/5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3.5 sm:gap-4 sm:px-5 md:px-6 md:py-4">
              <Skeleton className="size-10 rounded-xl shrink-0" />
              <div className="flex-1 space-y-1.5 min-w-0">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-28" />
              </div>
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </Card>
    );
  }

  if (unifiedTransactions.length === 0) {
    return (
      <EmptyState
        icon={<ReceiptText className="size-7 text-sky-400" strokeWidth={1.8} aria-hidden="true" />}
        title="Belum ada transaksi"
        description="Semua aktivitas saldo akan tercatat di sini."
      />
    );
  }

  return (
    <Card className="overflow-hidden border border-white/10 bg-[#121217]/85 shadow-2xl">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5 md:px-6 md:py-4">
        <p className="text-[0.8rem] font-semibold text-white">Riwayat Transaksi</p>
        <span className="rounded-full bg-white/5 border border-white/10 px-2 py-0.5 text-[0.68rem] font-semibold text-zinc-300 tabular-nums">
          {unifiedTransactions.length} data
        </span>
      </div>
      <div className="divide-y divide-white/5">
        {unifiedTransactions.map((record, index) => (
          <TransactionRow key={record.id} record={record} index={index} />
        ))}
      </div>
    </Card>
  );
}
