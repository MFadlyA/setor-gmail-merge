"use client";

import * as React from "react";
import { AlertTriangle, CheckSquare, Filter } from "lucide-react";
import { isDepositProblematic } from "@/lib/mock-data";
import { getDepositReasonMeta } from "@/lib/deposit-reason";

const REASON_RECOMMENDED_ACTION: Record<string, string> = {
  wrong_password: "Tolak atau minta password baru ke penyetor",
  need_2fa: "Buka drawer untuk kode 2FA atau minta secret valid",
  need_phone_verify: "Hubungi penyetor agar lepas verifikasi HP",
  captcha_checkpoint: "Tunggu cooldown atau cek manual via drawer",
  imap_disabled: "Tolak atau minta aktifkan akses IMAP",
  unknown: "Periksa manual di drawer akun",
};

export interface ActionQueueGroupsProps {
  deposits: any[];
  activeReasonFilter: string;
  onSelectReasonFilter: (reasonKey: string) => void;
  onSelectGroupIds?: (ids: string[], groupLabel: string) => void;
}

export function ActionQueueGroups({
  deposits,
  activeReasonFilter,
  onSelectReasonFilter,
  onSelectGroupIds,
}: ActionQueueGroupsProps) {
  const groups = React.useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        badgeClass: string;
        dotClass: string;
        ids: string[];
      }
    >();

    for (const d of deposits) {
      if (!isDepositProblematic(d.status, d.check_status)) continue;
      const meta = getDepositReasonMeta(d.status, d.check_status);
      const cur = map.get(meta.key);
      if (cur) {
        cur.ids.push(String(d.id));
      } else {
        map.set(meta.key, {
          key: meta.key,
          label: meta.label,
          badgeClass: meta.badgeClass,
          dotClass: meta.dotClass,
          ids: [String(d.id)],
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.ids.length - a.ids.length);
  }, [deposits]);

  const totalIssueCount = React.useMemo(
    () => groups.reduce((acc, g) => acc + g.ids.length, 0),
    [groups]
  );

  if (totalIssueCount === 0) return null;

  return (
    <div className="rounded-xl border border-amber-500/25 bg-amber-950/15 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-xs font-bold text-amber-200 uppercase tracking-wide">
            Antrean Butuh Tindakan per Alasan ({totalIssueCount} Akun)
          </span>
        </div>
        {activeReasonFilter !== "all" && (
          <button
            type="button"
            onClick={() => onSelectReasonFilter("all")}
            className="text-[11px] font-semibold text-amber-300 hover:text-white underline cursor-pointer"
          >
            Tampilkan Semua Alasan
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {groups.map((g) => {
          const isActive = activeReasonFilter === g.key;
          const suggestion =
            REASON_RECOMMENDED_ACTION[g.key] || "Periksa detail akun di drawer kanan";

          return (
            <div
              key={g.key}
              className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-all ${
                isActive
                  ? "border-amber-400/70 bg-amber-950/35 ring-1 ring-amber-400/30"
                  : "border-zinc-800 bg-zinc-950/80 hover:border-zinc-700"
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${g.badgeClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${g.dotClass}`} />
                    {g.label}
                  </span>
                  <span className="font-mono text-sm font-black text-white">
                    {g.ids.length} <span className="text-[11px] font-semibold text-zinc-400">akun</span>
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-snug">
                  Saran aksi: {suggestion}
                </p>
              </div>

              <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => onSelectReasonFilter(isActive ? "all" : g.key)}
                  className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? "bg-amber-500 text-zinc-950 font-bold"
                      : "bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800"
                  }`}
                >
                  <Filter className="w-3 h-3" />
                  <span>{isActive ? "Filter Aktif" : "Filter"}</span>
                </button>

                {onSelectGroupIds && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectReasonFilter(g.key);
                      onSelectGroupIds(g.ids, g.label);
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold text-sky-300 transition-colors cursor-pointer"
                    title="Centang semua akun di kelompok ini untuk Terima/Tolak massal"
                  >
                    <CheckSquare className="w-3 h-3" />
                    <span>Pilih ({g.ids.length})</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
