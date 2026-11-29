"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ShieldAlert,
  Activity,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Calendar,
} from "lucide-react";
import { adminFetch } from "@/lib/api-client";
import { Button } from "@/components/admin/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";

type LogTab = "audit" | "activity";

interface AuditLogRow {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  event: string;
  target_id: string | null;
  target_type?: string | null;
  ip: string | null;
  country: string | null;
  user_agent?: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

const AUDIT_EVENT_OPTIONS = [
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

const ACTIVITY_EVENT_OPTIONS = [
  { value: "all", label: "Semua Aktivitas" },
  { value: "LOGIN_SUCCESS", label: "Login Sukses" },
  { value: "LOGOUT", label: "Logout" },
  { value: "TELEGRAM_LINKED", label: "Telegram Terhubung" },
  { value: "TELEGRAM_UNLINKED", label: "Telegram Diputus" },
  { value: "DEPOSIT_CREATED", label: "Setoran Dibuat (Web)" },
  { value: "MINIAPP_DEPOSIT_CREATED", label: "Setoran Dibuat (Mini App)" },
  { value: "DEPOSIT_DECIDED", label: "Setoran Diputuskan Admin" },
  { value: "WITHDRAWAL_REQUESTED", label: "Penarikan Diajukan" },
  { value: "WITHDRAWAL_DECIDED", label: "Penarikan Diputuskan Admin" },
];

function getEventBadgeClass(event: string): string {
  switch (event) {
    case "SERVER_ERROR_5XX":
    case "UNAUTHORIZED_ACCESS_ATTEMPT":
    case "DELETE_USER":
    case "TELEGRAM_UNLINKED":
      return "bg-rose-500/15 text-rose-300 border-rose-500/30";
    case "UPDATE_BALANCE":
    case "CMS_CONFIG_UPDATE":
    case "TOGGLE_BLOCK_USER":
    case "WITHDRAWAL_REQUESTED":
      return "bg-amber-500/15 text-amber-300 border-amber-500/30";
    case "WITHDRAWAL_STATUS_CHANGE":
    case "DEPOSIT_STATUS_CHANGE":
    case "AUTH_SUCCESS":
    case "LOGIN_SUCCESS":
    case "DEPOSIT_DECIDED":
    case "WITHDRAWAL_DECIDED":
    case "TELEGRAM_LINKED":
      return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
    case "ADMIN_CREDENTIAL_ACCESS":
    case "DEPOSIT_CREATED":
    case "MINIAPP_DEPOSIT_CREATED":
      return "bg-sky-500/15 text-sky-300 border-sky-500/30";
    default:
      return "bg-zinc-800 text-zinc-300 border-zinc-700";
  }
}

export default function AuditLogsPage() {
  const [activeTab, setActiveTab] = useState<LogTab>("audit");
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [eventFilter, setEventFilter] = useState("all");
  const [actorSearch, setActorSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    const actorParam = params.get("actor");
    if (tabParam === "activity") {
      setActiveTab("activity");
    }
    if (actorParam) {
      setActorSearch(actorParam);
    }
  }, []);

  const switchTab = (nextTab: LogTab) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setEventFilter("all");
    setPage(1);
    setExpandedId(null);
  };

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
      if (activeTab === "activity") {
        if (dateFrom) params.set("dateFrom", dateFrom);
        if (dateTo) params.set("dateTo", dateTo);
      }

      const endpoint =
        activeTab === "activity"
          ? `/api/admin/activity-logs?${params.toString()}`
          : `/api/admin/audit-logs?${params.toString()}`;

      const res = await adminFetch(endpoint);
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json?.error || "Gagal memuat log");
        setLogs([]);
      } else {
        setTableMissing(Boolean(json.tableMissing));
        setLogs(json.logs || []);
        setTotal(Number(json.total) || 0);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memuat log");
    } finally {
      setIsLoading(false);
    }
  }, [activeTab, page, pageSize, eventFilter, actorSearch, dateFrom, dateTo]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchLogs();
    }, 250);
    return () => clearTimeout(t);
  }, [fetchLogs]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const eventOptions =
    activeTab === "activity" ? ACTIVITY_EVENT_OPTIONS : AUDIT_EVENT_OPTIONS;

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            {activeTab === "activity" ? (
              <Activity className="w-5 h-5 text-sky-400" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-emerald-400" />
            )}
            {activeTab === "activity"
              ? "Aktivitas User (End-to-End)"
              : "Audit Log Keamanan & Admin"}
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            {activeTab === "activity"
              ? "Telusuri jejak perjalanan user dari login, tautkan Telegram, setor Gmail, hingga penarikan & logout (retensi 90 hari)."
              : "Rekam jejak aktivitas admin, perubahan status transaksi, akses kredensial, dan kejadian keamanan sistem."}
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

      {/* Tab Switcher */}
      <div className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1">
        <button
          type="button"
          onClick={() => switchTab("audit")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
            activeTab === "audit"
              ? "bg-emerald-600 text-white shadow-sm"
              : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Audit Keamanan</span>
        </button>
        <button
          type="button"
          onClick={() => switchTab("activity")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
            activeTab === "activity"
              ? "bg-sky-600 text-white shadow-sm"
              : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          <span>Aktivitas User</span>
        </button>
      </div>

      {tableMissing && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-950/35 px-4 py-3 text-xs text-amber-200">
          <span className="font-bold text-amber-300">
            Tabel{" "}
            <code className="font-mono">
              {activeTab === "activity" ? "public.user_activity_logs" : "public.audit_logs"}
            </code>{" "}
            belum tersedia:
          </span>{" "}
          Jalankan migrasi{" "}
          <code className="font-mono text-amber-100">
            {activeTab === "activity"
              ? "supabase/migrations/20261129_user_activity_logs.sql"
              : "supabase/migrations/20261128_audit_logs.sql"}
          </code>{" "}
          di Supabase SQL Editor untuk mulai merekam &amp; menampilkan riwayat log.
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 px-4 py-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <CustomSelect
            ariaLabel="Filter Event"
            value={eventFilter}
            onChange={(val) => {
              setEventFilter(val);
              setPage(1);
            }}
            icon={<Filter className="w-3.5 h-3.5 text-zinc-400" />}
            options={eventOptions}
            className="w-full sm:w-auto"
          />

          {activeTab === "activity" && (
            <>
              <div className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300">
                <Calendar className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span className="text-[11px] text-zinc-500">Dari</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Tanggal mulai"
                  className="bg-transparent text-xs text-zinc-200 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300">
                <Calendar className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span className="text-[11px] text-zinc-500">Sampai</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Tanggal akhir"
                  className="bg-transparent text-xs text-zinc-200 focus:outline-none"
                />
              </div>
              {(eventFilter !== "all" || actorSearch.trim() || dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setEventFilter("all");
                    setActorSearch("");
                    setDateFrom("");
                    setDateTo("");
                    setPage(1);
                  }}
                  className="px-3 py-2 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-rose-400 cursor-pointer"
                >
                  Reset
                </button>
              )}
            </>
          )}
        </div>

        <div className="relative flex-1 lg:max-w-sm">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-zinc-400" />
          <input
            type="text"
            placeholder="Filter email user, actor ID, atau target ID..."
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
                      <span>
                        {activeTab === "activity"
                          ? "Memuat aktivitas user..."
                          : "Memuat audit log..."}
                      </span>
                    </div>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-zinc-500">
                    Belum ada catatan log yang sesuai filter.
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
                        {row.target_type && (
                          <span className="text-[10px] text-zinc-500 mr-1">
                            [{row.target_type}]
                          </span>
                        )}
                        {row.target_id || "-"}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                        {row.ip || "-"}
                        {row.country ? ` (${row.country})` : ""}
                      </td>
                      <td className="py-3 px-4 max-w-md">
                        {isExpanded ? (
                          <div className="space-y-1.5">
                            {row.user_agent && (
                              <div className="text-[10px] font-mono text-zinc-400 bg-zinc-950/70 border border-zinc-800 rounded-lg px-2 py-1 break-all">
                                UA: {row.user_agent}
                              </div>
                            )}
                            <pre className="text-[10px] font-mono text-emerald-300 bg-zinc-950 border border-zinc-800 rounded-lg p-2 whitespace-pre-wrap break-all">
                              {JSON.stringify(row.details || {}, null, 2)}
                            </pre>
                          </div>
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
