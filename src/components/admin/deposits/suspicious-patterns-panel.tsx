"use client";

import * as React from "react";
import { ShieldAlert, Users, Phone, KeyRound, ChevronDown } from "lucide-react";
import { maskContactValue } from "@/components/admin/ui/masked-secret-cell";
import { isAcceptedDepositStatus, isDepositProblematic } from "@/lib/mock-data";

export interface SuspiciousPatternsPanelProps {
  deposits: any[];
  defaultPassword?: string;
  activeSearch: string;
  onSelectQuery: (query: string) => void;
}

function fingerprintMasked(val: string): string {
  const clean = val.trim();
  if (clean.length <= 3) return "••••";
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  const tag = hash.toString(16).slice(0, 4).toUpperCase();
  return `•••• (#${tag})`;
}

export function SuspiciousPatternsPanel({
  deposits,
  defaultPassword = "winter1212",
  activeSearch,
  onSelectQuery,
}: SuspiciousPatternsPanelProps) {
  const [expanded, setExpanded] = React.useState(true);

  const { topDepositors, repeatedContacts, repeatedCredentials } = React.useMemo(() => {
    const userCountMap = new Map<
      string,
      {
        key: string;
        name: string;
        email: string;
        count: number;
        accepted: number;
        issues: number;
      }
    >();

    const contactMap = new Map<
      string,
      {
        raw: string;
        masked: string;
        count: number;
        users: Set<string>;
      }
    >();

    const passwordMap = new Map<
      string,
      {
        raw: string;
        label: string;
        isSystemDefault: boolean;
        count: number;
        users: Set<string>;
        sampleQuery: string;
      }
    >();

    const secretMap = new Map<
      string,
      {
        raw: string;
        label: string;
        count: number;
        users: Set<string>;
        sampleQuery: string;
      }
    >();

    const normDefaultPw = String(defaultPassword || "winter1212").trim();

    for (const d of deposits) {
      const uName = String(d.userName || d.user_name || "Pengguna").trim();
      const uEmail = String(d.userEmail || d.user_email || "-").trim();
      const uKey = String(d.user_id || uEmail || uName);

      const uEntry = userCountMap.get(uKey) || {
        key: uKey,
        name: uName,
        email: uEmail,
        count: 0,
        accepted: 0,
        issues: 0,
      };
      uEntry.count += 1;
      if (isAcceptedDepositStatus(d.status)) uEntry.accepted += 1;
      if (isDepositProblematic(d.status, d.check_status)) uEntry.issues += 1;
      userCountMap.set(uKey, uEntry);

      // Contact repetition
      const rawContact = String(d.contact_info || "").trim();
      if (rawContact && rawContact !== "-") {
        const normContact = rawContact.toLowerCase();
        const cEntry = contactMap.get(normContact) || {
          raw: rawContact,
          masked: maskContactValue(rawContact),
          count: 0,
          users: new Set<string>(),
        };
        cEntry.count += 1;
        cEntry.users.add(uKey);
        contactMap.set(normContact, cEntry);
      }

      // Password repetition (custom passwords prioritized; system default flagged separately)
      const rawPw = String(d.password || "").trim();
      if (rawPw && rawPw !== "-") {
        const isSys = rawPw === normDefaultPw;
        if (!isSys) {
          const pEntry = passwordMap.get(rawPw) || {
            raw: rawPw,
            label: `Password sama ${fingerprintMasked(rawPw)}`,
            isSystemDefault: false,
            count: 0,
            users: new Set<string>(),
            sampleQuery: rawPw,
          };
          pEntry.count += 1;
          pEntry.users.add(uKey);
          passwordMap.set(rawPw, pEntry);
        }
      }

      // Shared 2FA Secret repetition (multiple accounts sharing identical OTP secret!)
      const rawSecret = String(d.totp_secret || "").replace(/\s+/g, "").toUpperCase();
      if (rawSecret && rawSecret !== "-") {
        const sEntry = secretMap.get(rawSecret) || {
          raw: rawSecret,
          label: `Secret 2FA sama ${fingerprintMasked(rawSecret)}`,
          count: 0,
          users: new Set<string>(),
          sampleQuery: String(d.totp_secret || "").trim(),
        };
        sEntry.count += 1;
        sEntry.users.add(uKey);
        secretMap.set(rawSecret, sEntry);
      }
    }

    const topUsers = Array.from(userCountMap.values())
      .filter((u) => u.count >= 2)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const repContacts = Array.from(contactMap.values())
      .filter((c) => c.count >= 2)
      .sort((a, b) => b.users.size - a.users.size || b.count - a.count)
      .slice(0, 5);

    const repCreds = [
      ...Array.from(secretMap.values())
        .filter((s) => s.count >= 2)
        .map((s) => ({
          key: `sec-${s.label}`,
          badge: "2FA Duplikat",
          badgeTone: "bg-rose-500/15 text-rose-300 border-rose-500/30",
          label: s.label,
          count: s.count,
          userCount: s.users.size,
          query: s.sampleQuery,
        })),
      ...Array.from(passwordMap.values())
        .filter((p) => p.count >= 2)
        .map((p) => ({
          key: `pw-${p.label}`,
          badge: "Password Sama",
          badgeTone: "bg-amber-500/15 text-amber-300 border-amber-500/30",
          label: p.label,
          count: p.count,
          userCount: p.users.size,
          query: p.sampleQuery,
        })),
    ]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return {
      topDepositors: topUsers,
      repeatedContacts: repContacts,
      repeatedCredentials: repCreds,
    };
  }, [deposits, defaultPassword]);

  if (
    topDepositors.length === 0 &&
    repeatedContacts.length === 0 &&
    repeatedCredentials.length === 0
  ) {
    return null;
  }

  const toggleQuery = (q: string) => {
    if (activeSearch.trim().toLowerCase() === q.trim().toLowerCase()) {
      onSelectQuery("");
    } else {
      onSelectQuery(q);
    }
  };

  return (
    <div className="rounded-xl border border-rose-500/25 bg-zinc-900/90 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-3.5 h-3.5" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-white uppercase tracking-wide">
              Perlu Diperiksa (Deteksi Pola Setoran)
            </h4>
            <p className="text-[11px] text-zinc-400">
              Klik nama penyetor, kontak, atau pola kredensial untuk melihat seluruh akun terkait di tabel.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:text-white cursor-pointer"
        >
          <span>{expanded ? "Ringkas" : "Buka Panel"}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      {expanded && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          {/* Column 1: Top Penyetor */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-300">
              <Users className="w-3.5 h-3.5" />
              <span>Penyetor Akun Terbanyak</span>
            </div>
            {topDepositors.length === 0 ? (
              <p className="text-[11px] text-zinc-500">Belum ada penyetor multi-akun.</p>
            ) : (
              <div className="space-y-1.5">
                {topDepositors.map((u) => {
                  const q = u.email && u.email !== "-" ? u.email : u.name;
                  const isActive = activeSearch.trim().toLowerCase() === q.toLowerCase();
                  return (
                    <button
                      key={u.key}
                      type="button"
                      onClick={() => toggleQuery(q)}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                        isActive
                          ? "border-sky-400 bg-sky-500/20 text-white"
                          : "border-zinc-800/80 bg-zinc-900/60 hover:bg-zinc-800/70 text-zinc-200"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{u.name}</div>
                        <div className="text-[10px] text-zinc-400 truncate">{u.email}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono font-bold text-sky-300">{u.count} akun</span>
                        {u.issues > 0 && (
                          <span className="block text-[10px] text-amber-400">
                            {u.issues} butuh tindakan
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Column 2: Kontak Dipakai Berulang */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-cyan-300">
              <Phone className="w-3.5 h-3.5" />
              <span>Kontak Dipakai Berulang</span>
            </div>
            {repeatedContacts.length === 0 ? (
              <p className="text-[11px] text-zinc-500">Tidak ada kontak berulang terdeteksi.</p>
            ) : (
              <div className="space-y-1.5">
                {repeatedContacts.map((c) => {
                  const isActive = activeSearch.trim().toLowerCase() === c.raw.toLowerCase();
                  return (
                    <button
                      key={c.raw}
                      type="button"
                      onClick={() => toggleQuery(c.raw)}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                        isActive
                          ? "border-cyan-400 bg-cyan-500/20 text-white"
                          : "border-zinc-800/80 bg-zinc-900/60 hover:bg-zinc-800/70 text-zinc-200"
                      }`}
                    >
                      <span className="font-mono font-semibold text-cyan-300">{c.masked}</span>
                      <div className="text-right shrink-0">
                        <span className="font-mono font-bold text-white">{c.count} akun</span>
                        {c.users.size > 1 && (
                          <span className="block text-[10px] text-rose-400 font-semibold">
                            Lintas {c.users.size} user!
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Column 3: Password Custom / Secret 2FA Berulang */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <KeyRound className="w-3.5 h-3.5" />
              <span>Password / 2FA Berulang</span>
            </div>
            {repeatedCredentials.length === 0 ? (
              <p className="text-[11px] text-zinc-500">
                Tidak ada duplikasi Secret 2FA atau password kustom.
              </p>
            ) : (
              <div className="space-y-1.5">
                {repeatedCredentials.map((item) => {
                  const isActive =
                    activeSearch.trim().toLowerCase() === item.query.trim().toLowerCase();
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => toggleQuery(item.query)}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                        isActive
                          ? "border-amber-400 bg-amber-500/20 text-white"
                          : "border-zinc-800/80 bg-zinc-900/60 hover:bg-zinc-800/70 text-zinc-200"
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <span
                          className={`inline-block rounded border px-1.5 py-0.2 text-[9px] font-bold uppercase ${item.badgeTone}`}
                        >
                          {item.badge}
                        </span>
                        <div className="font-mono text-[11px] text-zinc-300 truncate">
                          {item.label}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono font-bold text-amber-300">
                          {item.count} akun
                        </span>
                        {item.userCount > 1 && (
                          <span className="block text-[10px] text-rose-400 font-semibold">
                            {item.userCount} user berbeda
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
