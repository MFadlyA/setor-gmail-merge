"use client";

import { TrendingUp, Users, Wallet, Trophy } from "lucide-react";

export interface GrowthInsights {
  newUsersToday: number;
  newUsersSameDayLastWeek: number;
  newUsersLast7d: number;
  newUsersPrev7d: number;
  usersZeroBalance: number;
  usersWithBalance: number;
  usersBalanceNotWithdrawn: number;
  topDepositorsMonth: Array<{
    userId: string;
    name: string;
    email: string;
    acceptedCount: number;
    totalAmount: number;
  }>;
}

function Delta({ current, previous }: { current: number; previous: number }) {
  const diff = current - previous;
  const pct = previous > 0 ? Math.round((diff / previous) * 100) : null;
  const tone = diff > 0 ? "text-emerald-400" : diff < 0 ? "text-rose-400" : "text-zinc-400";
  return (
    <span className={`text-[10px] font-mono font-bold ${tone}`}>
      {diff > 0 ? "▲" : diff < 0 ? "▼" : "•"} {diff > 0 ? "+" : ""}
      {diff}{pct !== null && ` (${pct > 0 ? "+" : ""}${pct}%)`}
    </span>
  );
}

export function GrowthInsightsPanel({
  insights,
  isBalanceHidden = false,
  onSelectUser,
}: {
  insights?: GrowthInsights | null;
  isBalanceHidden?: boolean;
  onSelectUser?: (email: string) => void;
}) {
  if (!insights) return null;
  const totalUsers = insights.usersZeroBalance + insights.usersWithBalance;
  const zeroPct = totalUsers > 0 ? Math.round((insights.usersZeroBalance / totalUsers) * 100) : 0;

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 sm:p-5 space-y-3">
      <div className="flex items-center gap-2">
        <TrendingUp className="w-4 h-4 text-sky-400" />
        <h3 className="text-sm font-bold text-white">Insight Pertumbuhan User &amp; Saldo</h3>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 space-y-2 text-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-sky-300">
            <Users className="w-3.5 h-3.5" /> User Baru
          </div>
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Hari ini</span>
            <span className="flex items-center gap-2">
              <b className="font-mono text-white">{insights.newUsersToday}</b>
              <Delta current={insights.newUsersToday} previous={insights.newUsersSameDayLastWeek} />
            </span>
          </div>
          <p className="text-[10px] text-zinc-500">vs hari yang sama minggu lalu ({insights.newUsersSameDayLastWeek})</p>
          <div className="flex items-center justify-between pt-1 border-t border-zinc-800/70">
            <span className="text-zinc-400">7 hari terakhir</span>
            <span className="flex items-center gap-2">
              <b className="font-mono text-white">{insights.newUsersLast7d}</b>
              <Delta current={insights.newUsersLast7d} previous={insights.newUsersPrev7d} />
            </span>
          </div>
          <p className="text-[10px] text-zinc-500">vs 7 hari sebelumnya ({insights.newUsersPrev7d})</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 space-y-2 text-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-emerald-300">
            <Wallet className="w-3.5 h-3.5" /> Distribusi Saldo
          </div>
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Saldo Rp 0</span>
            <b className="font-mono text-white">{insights.usersZeroBalance} user</b>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Punya saldo</span>
            <b className="font-mono text-emerald-400">{insights.usersWithBalance} user</b>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Punya saldo, belum pernah tarik</span>
            <b className="font-mono text-amber-300">{insights.usersBalanceNotWithdrawn} user</b>
          </div>
          <div className="h-1.5 w-full rounded-full bg-emerald-500/30 overflow-hidden">
            <div className="h-full bg-zinc-600" style={{ width: `${zeroPct}%` }} />
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 space-y-2 text-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-amber-300">
            <Trophy className="w-3.5 h-3.5" /> Top Penyetor Bulan Ini
          </div>
          {insights.topDepositorsMonth.length === 0 ? (
            <p className="text-[11px] text-zinc-500">Belum ada setoran diterima bulan ini.</p>
          ) : (
            insights.topDepositorsMonth.map((u, i) => (
              <button
                key={u.userId}
                type="button"
                onClick={() => onSelectUser?.(u.email)}
                className="w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-zinc-800/60 text-left cursor-pointer"
              >
                <span className="truncate text-zinc-200">
                  {i + 1}. {u.name}
                </span>
                <span className="shrink-0 font-mono text-[11px]">
                  <b className="text-sky-300">{u.acceptedCount}</b>
                  <span className="text-zinc-500"> · </span>
                  <span className="text-emerald-400">
                    {isBalanceHidden ? "Rp ***" : `Rp ${u.totalAmount.toLocaleString("id-ID")}`}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
