"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ShieldAlert,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
} from "lucide-react";
import { adminFetch } from "@/lib/api-client";
import { Button } from "@/components/admin/ui/button";

interface AuditLogRow {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  event: string;
  target_id: string | null;
  ip: string | null;
  country: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

const EVENT_OPTIONS = [
  { value: "all", label: "Semua Event" },
  { value: "ADMIN_CREDENTIAL_ACCESS", label: "Akses Kredensial Admin" },
  { value: "DEPOSIT_STATUS_CHANGE", label: "Perubahan Status Setoran" },
  { value: "WITHDRAWAL_STATUS_CHANGE", label: "Perubahan Status Penarikan / DANA" },
  { value: "UPDATE_BALANCE", label: "Perubahan Saldo User" },
  { value: "CMS_CONFIG_UPDATE", label: "Perubahan CMS" },
  { value: "TOGGLE_BLOCK_USER", label: "Blokir / Buka Blokir User" },
  { value: "DELETE_USER", label: "Hapus User" },
  { value: "AUTH_SUCCESS", label: "Login Sukses" },
  { value: "AUTH_FAILED", label: "Login Gagal" },
  { value: "UNAUTHORIZED_ACCESS_ATTEMPT", label: "Percobaan Akses Ilegal" },
  { value: "DANA_WEBHOOK_NOTIFY", label: "Webhook DANA" },
  { value: "SERVER_ERROR_5XX", label: "Error Server 5xx" },
];

function getEventBadgeClass(event: string): string {
  switch (event) {
    case "SERVER_ERROR_5XX":
    case "UNAUTHORIZED_ACCESS_ATTEMPT":
    case "DELETE_USER":
      return "bg-rose-500/15 text-rose-300 border-rose-500/30";
    case "UPDATE_BALANCE":
    case "CMS_CONFIG_UPDATE":
    case "TOGGLE_BLOCK_USER":
      return "bg-amber-500/15 text-amber-300 border-amber-500/30";
    case "WITHDRAWAL_STATUS_CHANGE":
    case "DEPOSIT_STATUS_CHANGE":
    case "AUTH_SUCCESS":
      return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
    case "ADMIN_CREDENTIAL_ACCESS":
      return "bg-sky-500/15 text-sky-300 border-sky-500/30";
    default:
      return "bg-zinc-800 text-zinc-300 border-zinc-700";
  }
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [eventFilter, setEventFilter] = useState("all");
  const [actorSearch, setActorSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (eventFilter !== "all") params.set("event", eventFilter);
      if (actorSearch.trim()) params.set("actor", actorSearch.trim());

      const res = await adminFetch(`/api/admin/audit-logs?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json?.error || "Gagal memuat audit logs");
        setLogs([]);
      } else {
        setTableMissing(Boolean(json.tableMissing));
        setLogs(json.logs || []);
        setTotal(Number(json.total) || 0);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memuat audit logs");
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, eventFilter, actorSearch]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchLogs();
    }, 250);
    return () => clearTimeout(t);
  }, [fetchLogs]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-emerald-400" />
            Audit Log Keamanan &amp; Admin
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Rekam jejak aktivitas admin, perubahan status transaksi, akses kredensial, dan kejadian keamanan sistem.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => fetchLogs()}
          isLoading={isLoading}
          className="flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </Button>
      </div>

      {tableMissing && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-950/35 px-4 py-3 text-xs text-amber-200">
          <span className="font-bold text-amber-300">Tabel `public.audit_logs` belum tersedia:</span>{" "}
          Jalankan migrasi{" "}
          <code className="font-mono text-amber-100">
            supabase/migrations/20261128_audit_logs.sql
          </code>{" "}
          di Supabase SQL Editor untuk mulai merekam &amp; menampilkan riwayat audit log.
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 px-4 py-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
        <div className="flex items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <select
            value={eventFilter}
            onChange={(e) => {
              setEventFilter(e.target.value);
              setPage(1);
            }}
            className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 w-full sm:w-auto"
          >
            {EVENT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="relative flex-1 sm:max-w-sm">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-zinc-400" />
          <input
            type="text"
            placeholder="Filter actor email, actor ID, atau target ID..."
            value={actorSearch}
            onChange={(e) => {
              setActorSearch(e.target.value);
              setPage(1);
            }}
            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-3 py-2 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-950/80 border-b border-zinc-800 text-zinc-400 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4 whitespace-nowrap">Waktu</th>
                <th className="py-3 px-4 whitespace-nowrap">Event</th>
                <th className="py-3 px-4 whitespace-nowrap">Actor</th>
                <th className="py-3 px-4 whitespace-nowrap">Target</th>
                <th className="py-3 px-4 whitespace-nowrap">IP / Negara</th>
                <th className="py-3 px-4">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80 text-zinc-200">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-zinc-500">
                    <div className="flex flex-col items-center gap-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-emerald-400" />
                      <span>Memuat audit log...</span>
                    </div>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-zinc-500">
                    Belum ada catatan audit log yang sesuai filter.
                  </td>
                </tr>
              ) : (
                logs.map((row) => {
                  const isExpanded = expandedId === row.id;
                  const detailText = row.details ? JSON.stringify(row.details) : "-";
                  return (
                    <tr
                      key={row.id}
                      onClick={() => setExpandedId(isExpanded ? null : row.id)}
                      className="hover:bg-zinc-800/35 transition-colors cursor-pointer align-top"
                    >
                      <td className="py-3 px-4 text-zinc-400 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="w-3 h-3 text-zinc-500" />
                          {new Date(row.created_at).toLocaleString("id-ID", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold border font-mono ${getEventBadgeClass(
                            row.event
                          )}`}
                        >
                          {row.event}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-zinc-200">
                          {row.actor_email || row.actor_id || "system"}
                        </div>
                        {row.actor_id && row.actor_email && (
                          <div className="text-[10px] font-mono text-zinc-500 truncate max-w-[160px]">
                            {row.actor_id}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                        {row.target_id || "-"}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                        {row.ip || "-"}
                        {row.country ? ` (${row.country})` : ""}
                      </td>
                      <td className="py-3 px-4 max-w-md">
                        {isExpanded ? (
                          <pre className="text-[10px] font-mono text-emerald-300 bg-zinc-950 border border-zinc-800 rounded-lg p-2 whitespace-pre-wrap break-all">
                            {JSON.stringify(row.details || {}, null, 2)}
                          </pre>
                        ) : (
                          <span className="text-[11px] font-mono text-zinc-400 block truncate max-w-sm">
                            {detailText}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-zinc-800 bg-zinc-950/60 text-xs text-zinc-400">
          <span>
            Total <b className="text-white font-mono">{total.toLocaleString("id-ID")}</b> log ·
            Halaman <b className="text-white font-mono">{page}</b> dari{" "}
            <b className="text-white font-mono">{totalPages}</b>
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1 || isLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 px-2.5 text-xs"
            >
              <ChevronLeft className="w-3.5 h-3.5 mr-1" />
              Prev
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= totalPages || isLoading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 px-2.5 text-xs"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
