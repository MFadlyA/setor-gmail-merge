"use client";

import {
  Wallet,
  Clock,
  Zap,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/admin/ui/button";

export interface DanaLiquidityMetrics {
  pendingManualAccCount: number;
  pendingManualAccAmount: number;
  autoTodayCount: number;
  autoTodayAmount: number;
  avgWithdrawalAmount: number;
}

export interface DanaLiquidityPanelProps {
  loading: boolean;
  reconciling: boolean;
  env?: string;
  isConfigured?: boolean;
  balanceIdr?: number | null;
  error?: string | null;
  pendingReconcileCount?: number;
  liquidity?: DanaLiquidityMetrics | null;
  isBalanceHidden?: boolean;
  onRefreshMda: () => void;
  onReconcile: () => void;
  onFilterPendingWd?: () => void;
}

export function DanaLiquidityPanel({
  loading,
  reconciling,
  env,
  isConfigured,
  balanceIdr,
  error,
  pendingReconcileCount = 0,
  liquidity,
  isBalanceHidden = false,
  onRefreshMda,
  onReconcile,
  onFilterPendingWd,
}: DanaLiquidityPanelProps) {
  const manualCount = liquidity?.pendingManualAccCount ?? 0;
  const manualAmount = liquidity?.pendingManualAccAmount ?? 0;
  const autoCount = liquidity?.autoTodayCount ?? 0;
  const autoAmount = liquidity?.autoTodayAmount ?? 0;
  const avgWd = Math.max(5000, liquidity?.avgWithdrawalAmount ?? 10000);

  const hasMdaNumber = typeof balanceIdr === "number";
  const netAfterPending = hasMdaNumber ? balanceIdr - manualAmount : null;
  const estimatedRemainingCount =
    netAfterPending !== null ? Math.max(0, Math.floor(netAfterPending / avgWd)) : null;

  // Warning threshold: Critical if MDA < pending manual ACC or < Rp25.000; Warning if remaining < 5 withdrawals or < Rp50.000 buffer
  const adequacyLevel: "critical" | "warning" | "healthy" | "unknown" = !hasMdaNumber
    ? "unknown"
    : balanceIdr < manualAmount || balanceIdr < 25_000
      ? "critical"
      : netAfterPending !== null && (netAfterPending < 50_000 || (estimatedRemainingCount ?? 0) < 5)
        ? "warning"
        : "healthy";

  const formatRp = (val: number) =>
    isBalanceHidden ? "Rp ***" : `Rp ${val.toLocaleString("id-ID")}`;

  return (
    <div className="rounded-2xl border border-sky-500/25 bg-zinc-900/90 p-3.5 sm:p-4 space-y-3.5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-zinc-800">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Wallet className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="font-bold text-white tracking-tight">
            Panel Likuiditas DANA Disbursement
          </span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
              env === "production"
                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                : "bg-amber-500/15 text-amber-300 border-amber-500/30"
            }`}
          >
            {env || "sandbox"}
          </span>
          <span className="text-[11px] text-zinc-400">
            • Otomatis cair &le; Rp10.000 | &gt; Rp10.000 butuh ACC Admin
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={loading}
            onClick={onRefreshMda}
            className="h-8 px-2.5 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />
            {error ? "Coba Lagi" : "Cek Saldo MDA"}
          </Button>
          <Button
            size="sm"
            variant="primary"
            isLoading={reconciling}
            onClick={onReconcile}
            className="h-8 px-3 text-xs bg-sky-600 hover:bg-sky-500 text-white"
          >
            Rekonsiliasi DANA
            {pendingReconcileCount > 0 ? ` (${pendingReconcileCount})` : ""}
          </Button>
        </div>
      </div>

      {/* 4 Liquidity Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Saldo MDA Saat Ini */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/75 p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-zinc-400 font-semibold">
            <span>Saldo MDA Saat Ini</span>
            <Wallet className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-lg font-black font-mono text-white tracking-tight">
            {loading ? (
              <span className="inline-block h-6 w-28 rounded bg-zinc-800 animate-pulse" />
            ) : hasMdaNumber ? (
              formatRp(balanceIdr)
            ) : error ? (
              <button
                type="button"
                onClick={onRefreshMda}
                className="text-xs font-sans font-bold text-rose-400 hover:text-rose-300 underline cursor-pointer text-left"
              >
                {error} (Klik Retry)
              </button>
            ) : isConfigured === false ? (
              <span className="text-xs font-sans text-zinc-400">Belum Dikonfigurasi</span>
            ) : (
              "-"
            )}
          </div>
          <p className="text-[10px] text-zinc-500">Saldo aktif rekening merchant DANA</p>
        </div>

        {/* 2. Menunggu ACC Admin (> Rp10.000) */}
        <div
          onClick={onFilterPendingWd}
          className={`rounded-xl border p-3 space-y-1 transition-colors ${
            manualCount > 0
              ? "border-amber-500/35 bg-amber-950/20"
              : "border-zinc-800 bg-zinc-950/75"
          } ${onFilterPendingWd ? "cursor-pointer hover:border-amber-400/60" : ""}`}
        >
          <div className="flex items-center justify-between text-[11px] text-zinc-400 font-semibold">
            <span>Menunggu ACC (&gt; Rp10rb)</span>
            <Clock className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-lg font-black font-mono text-amber-400">
              {manualCount} WD
            </span>
            <span className="text-xs font-mono font-bold text-zinc-200">
              {formatRp(manualAmount)}
            </span>
          </div>
          <p className="text-[10px] text-zinc-500">
            {manualCount > 0 ? "Butuh persetujuan manual Admin" : "Tidak ada antrean ACC"}
          </p>
        </div>

        {/* 3. Penarikan Otomatis Hari Ini (<= Rp10.000) */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/75 p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-zinc-400 font-semibold">
            <span>WD Otomatis Hari Ini (&le; Rp10rb)</span>
            <Zap className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-lg font-black font-mono text-emerald-400">
              {autoCount}x
            </span>
            <span className="text-xs font-mono font-bold text-zinc-200">
              {formatRp(autoAmount)}
            </span>
          </div>
          <p className="text-[10px] text-zinc-500">Cair otomatis hari ini (WIB)</p>
        </div>

        {/* 4. Perkiraan Kecukupan Saldo MDA */}
        <div
          className={`rounded-xl border p-3 space-y-1 ${
            adequacyLevel === "critical"
              ? "border-rose-500/50 bg-rose-950/30"
              : adequacyLevel === "warning"
                ? "border-amber-500/45 bg-amber-950/25"
                : adequacyLevel === "healthy"
                  ? "border-emerald-500/30 bg-emerald-950/15"
                  : "border-zinc-800 bg-zinc-950/75"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] text-zinc-300 font-semibold">
            <span>Kecukupan Saldo MDA</span>
            {adequacyLevel === "critical" || adequacyLevel === "warning" ? (
              <AlertTriangle
                className={`w-3.5 h-3.5 ${
                  adequacyLevel === "critical" ? "text-rose-400" : "text-amber-400"
                }`}
              />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            )}
          </div>

          {hasMdaNumber && estimatedRemainingCount !== null ? (
            <>
              <div
                className={`text-lg font-black font-mono ${
                  adequacyLevel === "critical"
                    ? "text-rose-400"
                    : adequacyLevel === "warning"
                      ? "text-amber-300"
                      : "text-emerald-400"
                }`}
              >
                {isBalanceHidden ? "***" : `~${estimatedRemainingCount}x WD lagi`}
              </div>
              <p className="text-[10px] text-zinc-400">
                Rata-rata {formatRp(avgWd)}/WD setelah antrean ACC
              </p>
            </>
          ) : (
            <>
              <div className="text-sm font-bold text-zinc-400">Belum tersedia</div>
              <p className="text-[10px] text-zinc-500">Muat saldo MDA untuk estimasi</p>
            </>
          )}
        </div>
      </div>

      {/* Warning Banner when MDA balance is below safe threshold */}
      {(adequacyLevel === "critical" || adequacyLevel === "warning") && hasMdaNumber && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
            adequacyLevel === "critical"
              ? "border-rose-500/45 bg-rose-950/40 text-rose-200"
              : "border-amber-500/40 bg-amber-950/35 text-amber-200"
          }`}
        >
          <AlertTriangle
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              adequacyLevel === "critical" ? "text-rose-400" : "text-amber-400"
            }`}
          />
          <div>
            <span className="font-bold">
              {adequacyLevel === "critical"
                ? "Peringatan Kritis Saldo MDA:"
                : "Perhatian Saldo MDA Menipis:"}
            </span>{" "}
            {balanceIdr < manualAmount
              ? `Saldo MDA (${formatRp(balanceIdr)}) kurang dari total antrean ACC manual (${formatRp(manualAmount)}). Segera top-up saldo MDA sebelum menyetujui penarikan.`
              : `Sisa buffer saldo MDA setelah dikurangi antrean ACC adalah ${formatRp(Math.max(0, netAfterPending || 0))} (~${estimatedRemainingCount}x penarikan). Disarankan segera isi ulang MDA.`}
          </div>
        </div>
      )}
    </div>
  );
}
