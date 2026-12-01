"use client";

import * as React from "react";
import { downloadDepositQueue } from "@/lib/csv-export";
import { toast } from "sonner";
import {
  Mail,
  Search,
  CheckCircle,
  XCircle,
  RefreshCw,
  Wallet,
  Clock,
  Copy,
  Check,
  KeyRound,
  AlertTriangle,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Eye,
  EyeOff,
  Filter,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/admin/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";
import {
  MaskedPasswordCell,
  logAdminCredentialAction,
  maskContactValue,
} from "@/components/admin/ui/masked-secret-cell";
import {
  DepositDetailDrawer,
  type NormalizedAdminDeposit,
} from "@/components/admin/deposits/deposit-detail-drawer";
import { ActionQueueGroups } from "@/components/admin/deposits/action-queue-groups";
import { SuspiciousPatternsPanel } from "@/components/admin/deposits/suspicious-patterns-panel";
import {
  BulkActionModal,
  type BulkDepositTargetStatus,
} from "@/components/admin/deposits/bulk-action-modal";
import { adminFetch } from "@/lib/api-client";
import {
  isAcceptedDepositStatus,
  isDepositPendingQueue,
  isDepositProblematic,
  getCheckStatusMeta,
} from "@/lib/mock-data";
import {
  DEPOSIT_REASON_FILTER_OPTIONS,
  getDepositReasonMeta,
  getDepositStatusSortRank,
} from "@/lib/deposit-reason";

type SortField = "created_at" | "status" | "category";

export default function DepositsPage() {
  const [deposits, setDeposits] = React.useState<any[]>([]);
  const [depositStats, setDepositStats] = React.useState({
    total: 0,
    accepted: 0,
    pending: 0,
    livePending: 0,
    problematic: 0,
    rejected: 0,
    totalAmount: 0,
  });
  const [isLoadingDeposits, setIsLoadingDeposits] = React.useState(true);
  const [depositSearch, setDepositSearch] = React.useState("");
  const [depositCategoryFilter, setDepositCategoryFilter] = React.useState("all");
  const [depositStatusFilter, setDepositStatusFilter] = React.useState("all");
  const [depositReasonFilter, setDepositReasonFilter] = React.useState("all");
  const [sortField, setSortField] = React.useState<SortField>("created_at");
  const [sortOrder, setSortOrder] = React.useState<"asc" | "desc">("desc");
  const [showCredentialCols, setShowCredentialCols] = React.useState(false);

  const [copiedGmailId, setCopiedGmailId] = React.useState<string | null>(null);
  const [copiedContactId, setCopiedContactId] = React.useState<string | null>(null);
  const [categories, setCategories] = React.useState<any[]>([]);

  // Bulk Selection State
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
  const [bulkTargetStatus, setBulkTargetStatus] = React.useState<BulkDepositTargetStatus | null>(null);
  const [isBulkProcessing, setIsBulkProcessing] = React.useState(false);

  // Right-side Detail Drawer
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [selectedDeposit, setSelectedDeposit] = React.useState<NormalizedAdminDeposit | null>(null);
  const [isUpdatingDeposit, setIsUpdatingDeposit] = React.useState(false);

  // Known IDs for 30s live auto-refresh toast
  const knownIdsRef = React.useRef<Set<string> | null>(null);
  const tableSectionRef = React.useRef<HTMLDivElement | null>(null);

  const openDepositDrawer = (dep: any) => {
    setSelectedDeposit(dep);
    setDrawerOpen(true);
  };

  const fetchDeposits = React.useCallback(
    async (silent = false) => {
      if (!silent) setIsLoadingDeposits(true);
      try {
        const params = new URLSearchParams();
        if (depositCategoryFilter !== "all") params.set("category", depositCategoryFilter);
        if (depositStatusFilter !== "all") params.set("status", depositStatusFilter);
        if (depositReasonFilter !== "all") params.set("reason", depositReasonFilter);
        if (depositSearch) params.set("search", depositSearch);

        const res = await adminFetch(`/api/admin/deposits?${params.toString()}`);
        const json = await res.json();
        if (json.success) {
          const incoming: any[] = json.deposits || [];
          if (knownIdsRef.current === null) {
            knownIdsRef.current = new Set(incoming.map((d) => String(d.id)));
          } else {
            let newCount = 0;
            for (const d of incoming) {
              const idStr = String(d.id);
              if (!knownIdsRef.current.has(idStr)) {
                knownIdsRef.current.add(idStr);
                if (silent) newCount += 1;
              }
            }
            if (silent && newCount > 0) {
              toast.info(`Ada ${newCount} setoran baru`, {
                description: "Daftar setoran Gmail telah diperbarui otomatis.",
              });
            }
          }

          setDeposits(incoming);
          if (json.stats) setDepositStats(json.stats);
          if (Array.isArray(json.categories)) setCategories(json.categories);
        }
      } catch (err) {
        console.error("Gagal memuat data setoran Gmail:", err);
      } finally {
        if (!silent) setIsLoadingDeposits(false);
      }
    },
    [depositCategoryFilter, depositStatusFilter, depositReasonFilter, depositSearch]
  );

  React.useEffect(() => {
    const timer = setTimeout(() => {
      fetchDeposits(false);
    }, 250);
    return () => clearTimeout(timer);
  }, [fetchDeposits]);

  // Auto-refresh every 30s when tab is visible
  React.useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchDeposits(true);
      }
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [fetchDeposits]);

  const handleUpdateDepositStatus = async (
    item: NormalizedAdminDeposit,
    newStatus: "accepted" | "rejected" | "pending",
    customNote?: string
  ) => {
    setIsUpdatingDeposit(true);
    try {
      const res = await adminFetch("/api/admin/deposits", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: item.id,
          newStatus,
          adminNote: customNote ?? "",
        }),
      });

      const json = await res.json();
      if (json.success) {
        setDrawerOpen(false);
        setSelectedDeposit(null);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
        await fetchDeposits(false);
      } else {
        alert(json.error || "Gagal mengubah status setoran Gmail");
      }
    } catch (err: any) {
      alert(err?.message || "Terjadi kesalahan");
    } finally {
      setIsUpdatingDeposit(false);
    }
  };

  const handleDeleteDeposit = async (item: NormalizedAdminDeposit) => {
    const isAcc = isAcceptedDepositStatus(item.status);
    const confirmMsg = isAcc
      ? `Hapus permanen ${item.gmail} dari database?\n\nCatatan: Setoran ini sudah berstatus Diterima — menghapus data tidak mengubah saldo user secara otomatis.`
      : `Hapus permanen ${item.gmail} dari database? Data kredensial & hasil cek terkait juga akan dihapus.`;
    if (!window.confirm(confirmMsg)) return;

    setIsUpdatingDeposit(true);
    try {
      const res = await adminFetch("/api/admin/deposits", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        toast.success(json.message || `Setoran ${item.gmail} dihapus dari database.`);
        if (selectedDeposit?.id === item.id) {
          setDrawerOpen(false);
          setSelectedDeposit(null);
        }
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
        await fetchDeposits(false);
      } else {
        toast.error(json.error || "Gagal menghapus setoran Gmail.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Terjadi kesalahan saat menghapus setoran.");
    } finally {
      setIsUpdatingDeposit(false);
    }
  };

  const handleConfirmBulkAction = async (note: string) => {
    if (!bulkTargetStatus || selectedIds.size === 0) return;
    setIsBulkProcessing(true);
    try {
      const res = await adminFetch("/api/admin/deposits", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: Array.from(selectedIds),
          newStatus: bulkTargetStatus,
          adminNote: note,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || "Aksi massal berhasil dijalankan");
        setSelectedIds(new Set());
        setBulkTargetStatus(null);
        await fetchDeposits(false);
      } else {
        toast.error(json.error || "Gagal memproses aksi massal");
      }
    } catch (err: any) {
      toast.error(err?.message || "Terjadi kesalahan saat memproses aksi massal");
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedGmailId(id);
      setTimeout(() => setCopiedGmailId(null), 1800);
    }
  };

  const handleCopyContact = (text: string, id: string, gmail?: string) => {
    if (navigator?.clipboard && text && text !== "-") {
      navigator.clipboard.writeText(text);
      logAdminCredentialAction("COPY_CONTACT", id, gmail);
      setCopiedContactId(id);
      setTimeout(() => setCopiedContactId(null), 1800);
    }
  };

  const handleKpiSelect = (statusValue: string) => {
    setDepositStatusFilter((prev) =>
      prev === statusValue && statusValue !== "all" ? "all" : statusValue
    );
    setDepositReasonFilter("all");
    tableSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const handleReasonChange = (val: string) => {
    setDepositReasonFilter(val);
    if (val !== "all" && depositStatusFilter !== "problematic") {
      setDepositStatusFilter("problematic");
    }
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortOrder(field === "created_at" ? "desc" : "asc");
    }
  };

  const reasonOptions = React.useMemo(() => {
    const known = new Set(DEPOSIT_REASON_FILTER_OPTIONS.map((o) => o.value));
    const extras: Array<{ value: string; label: string }> = [];
    for (const d of deposits) {
      const meta = getDepositReasonMeta(d.status, d.check_status);
      if (meta.isIssue && !known.has(meta.key)) {
        known.add(meta.key);
        extras.push({ value: meta.key, label: meta.label });
      }
    }
    return [...DEPOSIT_REASON_FILTER_OPTIONS, ...extras];
  }, [deposits]);

  const sortedDeposits = React.useMemo(() => {
    const list = [...deposits];
    list.sort((a, b) => {
      let cmp = 0;
      if (sortField === "created_at") {
        cmp = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      } else if (sortField === "status") {
        cmp =
          getDepositStatusSortRank(a.status, a.check_status) -
          getDepositStatusSortRank(b.status, b.check_status);
        if (cmp === 0) {
          cmp = String(a.status || "").localeCompare(String(b.status || ""));
        }
      } else if (sortField === "category") {
        cmp = String(a.category_id || "good").localeCompare(String(b.category_id || "good"));
      }
      return sortOrder === "asc" ? cmp : -cmp;
    });
    return list;
  }, [deposits, sortField, sortOrder]);

  // Actionable rows in current view (non-accepted)
  const actionableIdsInView = React.useMemo(
    () =>
      sortedDeposits
        .filter((d) => !isAcceptedDepositStatus(d.status))
        .map((d) => String(d.id)),
    [sortedDeposits]
  );

  const allActionableSelected =
    actionableIdsInView.length > 0 &&
    actionableIdsInView.every((id) => selectedIds.has(id));

  const toggleSelectAllInView = () => {
    if (allActionableSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        actionableIdsInView.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        actionableIdsInView.forEach((id) => next.add(id));
        return next;
      });
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedTotalRewardRp = React.useMemo(() => {
    let sum = 0;
    for (const d of deposits) {
      if (selectedIds.has(String(d.id))) {
        sum += Number(d.amount) || 0;
      }
    }
    return sum;
  }, [deposits, selectedIds]);

  const freshCatPrice = categories.find((c) => c.id === "good")?.price || 1500;
  const bebasCatPrice = categories.find((c) => c.id === "bebas")?.price || 1000;
  const colSpanCount = showCredentialCols ? 12 : 9;

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="w-3 h-3 text-zinc-600" />;
    return sortOrder === "asc" ? (
      <ArrowUp className="w-3 h-3 text-emerald-400" />
    ) : (
      <ArrowDown className="w-3 h-3 text-emerald-400" />
    );
  };

  return (
    <div className="space-y-5">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
              <Mail className="w-5 h-5 text-emerald-400" />
              Meja Kerja Setoran Gmail
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Auto-refresh 30d
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Klik kartu KPI untuk memfilter status, centang baris untuk aksi massal, atau klik baris untuk membuka drawer timeline cek.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-teal-500/25 bg-teal-500/10 px-3 py-1.5 text-xs">
            <Wallet className="w-3.5 h-3.5 text-teal-400" />
            <span className="text-zinc-300">Total Reward Cair:</span>
            <b className="font-mono text-emerald-400">
              Rp {depositStats.totalAmount.toLocaleString("id-ID")}
            </b>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => fetchDeposits(false)}
            isLoading={isLoadingDeposits}
            className="flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingDeposits ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* 6 Clickable KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {
            id: "all",
            title: "Total Disetor",
            value: depositStats.total,
            sub: "Semua akun masuk",
            icon: Mail,
            iconTone: "bg-blue-500/10 border-blue-500/20 text-blue-400",
            valueTone: "text-white",
            activeBorder: "border-blue-500/70 ring-2 ring-blue-500/25 bg-blue-950/20",
            colSpan: "col-span-2 sm:col-span-1",
          },
          {
            id: "live_pending",
            title: "Live, Belum ACC",
            value: depositStats.livePending || 0,
            sub: "Bot Live • siap terima",
            icon: CheckCircle,
            iconTone: "bg-teal-500/10 border-teal-500/25 text-teal-300",
            valueTone: "text-teal-300",
            activeBorder: "border-teal-500/70 ring-2 ring-teal-500/25 bg-teal-950/20",
            colSpan: "",
          },
          {
            id: "accepted",
            title: "Diterima",
            value: depositStats.accepted,
            sub: `Rp ${depositStats.totalAmount.toLocaleString("id-ID")} cair`,
            icon: CheckCircle,
            iconTone: "bg-emerald-500/10 border-emerald-500/20 text-emerald-400",
            valueTone: "text-emerald-400",
            activeBorder: "border-emerald-500/70 ring-2 ring-emerald-500/25 bg-emerald-950/20",
            colSpan: "",
          },
          {
            id: "pending",
            title: "Dicek",
            value: depositStats.pending,
            sub: "Menunggu verifikasi",
            icon: Clock,
            iconTone: "bg-sky-500/10 border-sky-500/20 text-sky-400",
            valueTone: "text-sky-400",
            activeBorder: "border-sky-500/70 ring-2 ring-sky-500/25 bg-sky-950/20",
            colSpan: "",
          },
          {
            id: "problematic",
            title: "Butuh Tindakan",
            value: depositStats.problematic || 0,
            sub: "2FA / Verif HP / Password",
            icon: AlertTriangle,
            iconTone: "bg-amber-500/10 border-amber-500/25 text-amber-400",
            valueTone: "text-amber-400",
            activeBorder: "border-amber-500/70 ring-2 ring-amber-500/25 bg-amber-950/20",
            colSpan: "",
          },
          {
            id: "rejected",
            title: "Ditolak",
            value: depositStats.rejected,
            sub: "Tidak memenuhi syarat",
            icon: XCircle,
            iconTone: "bg-rose-500/10 border-rose-500/20 text-rose-400",
            valueTone: "text-rose-400",
            activeBorder: "border-rose-500/70 ring-2 ring-rose-500/25 bg-rose-950/20",
            colSpan: "",
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          const isActive = depositStatusFilter === kpi.id;
          return (
            <button
              key={kpi.id}
              type="button"
              onClick={() => handleKpiSelect(kpi.id)}
              aria-pressed={isActive}
              className={`p-4 rounded-2xl border shadow-sm flex flex-col items-center justify-center text-center transition-all cursor-pointer hover:-translate-y-0.5 ${kpi.colSpan} ${
                isActive
                  ? kpi.activeBorder
                  : "bg-zinc-900/80 border-zinc-800 hover:border-zinc-700"
              }`}
            >
              <div className={`w-9 h-9 rounded-xl border flex items-center justify-center mb-2 shadow-sm ${kpi.iconTone}`}>
                <Icon className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                {kpi.title}
              </span>
              <div className={`text-2xl font-black tracking-tight mt-1 font-mono ${kpi.valueTone}`}>
                {kpi.value.toLocaleString("id-ID")}
              </div>
              <p className="text-[11px] text-zinc-500 mt-0.5">{kpi.sub}</p>
            </button>
          );
        })}
      </div>

      {/* Pengelompokan Antrean Butuh Tindakan per Alasan */}
      <ActionQueueGroups
        deposits={deposits}
        activeReasonFilter={depositReasonFilter}
        onSelectReasonFilter={handleReasonChange}
        onSelectGroupIds={(ids, groupLabel) => {
          setSelectedIds(new Set(ids));
          toast.info(`${ids.length} akun "${groupLabel}" dipilih untuk aksi massal`);
        }}
      />

      {/* Panel Pola Mencurigakan ("Perlu Diperiksa") */}
      <SuspiciousPatternsPanel
        deposits={deposits}
        activeSearch={depositSearch}
        onSelectQuery={(q) => {
          setDepositSearch(q);
          setDepositStatusFilter("all");
          setDepositReasonFilter("all");
          tableSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }}
      />

      {/* Filters Toolbar */}
      <div ref={tableSectionRef} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Category Tabs */}
          <div className="flex items-center gap-1.5 p-1 bg-zinc-900 border border-zinc-800 rounded-xl overflow-x-auto no-scrollbar flex-wrap sm:flex-nowrap">
            {[
              { label: "Semua Kategori", value: "all" },
              { label: `Gmail Fresh (Rp ${Number(freshCatPrice).toLocaleString("id-ID")})`, value: "good" },
              { label: `Gmail Lama / Bebas (Rp ${Number(bebasCatPrice).toLocaleString("id-ID")})`, value: "bebas" },
            ].map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setDepositCategoryFilter(tab.value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                  depositCategoryFilter === tab.value
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button type="button" disabled={isLoadingDeposits || !sortedDeposits.length} onClick={() => downloadDepositQueue(sortedDeposits)}
            className="rounded-xl border border-zinc-700 px-3 py-2 text-xs text-zinc-200 disabled:opacity-40">
            Ekspor CSV ({sortedDeposits.length})
          </button>
          <button
            type="button"
            onClick={() => setShowCredentialCols((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              showCredentialCols
                ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {showCredentialCols ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showCredentialCols ? "Sembunyikan Kolom Kredensial" : "Tampilkan Kolom Kredensial"}</span>
          </button>
        </div>

        {/* Search + Status + Reason Filter */}
        <div className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center w-full">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-3 text-zinc-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Cari alamat Gmail, nama penyetor, email, kontak, atau nomor DANA..."
              value={depositSearch}
              onChange={(e) => setDepositSearch(e.target.value)}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 py-2.5 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <CustomSelect
              ariaLabel="Filter Status Setoran"
              value={depositStatusFilter}
              onChange={(val) => {
                setDepositStatusFilter(val);
                if (val !== "problematic" && val !== "all") {
                  setDepositReasonFilter("all");
                }
              }}
              options={[
                { value: "all", label: `Semua Status (${depositStats.total})` },
                { value: "live_pending", label: `Live, Belum Diterima (${depositStats.livePending || 0})` },
                { value: "pending", label: `Dicek (${depositStats.pending})` },
                { value: "problematic", label: `Butuh Tindakan (${depositStats.problematic || 0})` },
                { value: "accepted", label: `Diterima (${depositStats.accepted})` },
                { value: "rejected", label: `Ditolak (${depositStats.rejected})` },
              ]}
              className="w-full sm:w-auto"
              triggerClassName="py-2.5"
            />

            <CustomSelect
              ariaLabel="Filter Alasan Butuh Tindakan"
              value={depositReasonFilter}
              onChange={(val) => handleReasonChange(val)}
              icon={<Filter className="w-3.5 h-3.5 text-amber-400" />}
              options={reasonOptions.map((opt) => ({
                value: opt.value,
                label:
                  opt.value === "all" ? "Alasan Butuh Tindakan: Semua" : `Alasan: ${opt.label}`,
              }))}
              className="w-full sm:w-auto"
              triggerClassName={
                depositReasonFilter !== "all"
                  ? "bg-amber-950/30 border-amber-500/40 text-amber-200 font-semibold py-2.5 focus:ring-amber-500/40"
                  : "py-2.5"
              }
            />

            {(depositStatusFilter !== "all" ||
              depositReasonFilter !== "all" ||
              depositCategoryFilter !== "all" ||
              depositSearch.trim() !== "") && (
              <button
                type="button"
                onClick={() => {
                  setDepositStatusFilter("all");
                  setDepositReasonFilter("all");
                  setDepositCategoryFilter("all");
                  setDepositSearch("");
                }}
                className="px-3 py-2.5 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-rose-400 cursor-pointer whitespace-nowrap"
              >
                Reset Filter
              </button>
            )}
          </div>
        </div>

        {/* Bulk Action Bar (appears when checkboxes are selected) */}
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-sky-500/40 bg-sky-950/30 px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="font-bold text-sky-200">
                {selectedIds.size} akun dipilih
              </span>
              <span className="text-zinc-400">
                (Potensi reward:{" "}
                <b className="font-mono text-emerald-400">
                  Rp {selectedTotalRewardRp.toLocaleString("id-ID")}
                </b>
                )
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-zinc-400 hover:text-white underline cursor-pointer"
              >
                Batal Pilih
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setBulkTargetStatus("pending")}
                className="text-sky-300 border-sky-500/30"
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1" />
                Reset Pending ({selectedIds.size})
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => setBulkTargetStatus("rejected")}
              >
                <XCircle className="w-3.5 h-3.5 mr-1" />
                Tolak Massal ({selectedIds.size})
              </Button>
              <Button
                variant="success"
                size="sm"
                onClick={() => setBulkTargetStatus("accepted")}
              >
                <CheckCircle className="w-3.5 h-3.5 mr-1" />
                Terima Massal ({selectedIds.size})
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Gmails Table with Sticky Header & Bulk Checkboxes */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="max-h-[680px] overflow-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-zinc-950/95 backdrop-blur border-b border-zinc-800">
              <tr className="text-zinc-400 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-3 w-9 text-center">
                  <input
                    type="checkbox"
                    checked={allActionableSelected}
                    disabled={actionableIdsInView.length === 0}
                    onChange={toggleSelectAllInView}
                    aria-label="Pilih semua akun yang belum diterima"
                    className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500/40 cursor-pointer accent-emerald-500"
                  />
                </th>
                <th
                  onClick={() => toggleSort("created_at")}
                  className="py-3 px-4 whitespace-nowrap cursor-pointer hover:text-zinc-200 select-none"
                >
                  <span className="inline-flex items-center gap-1">
                    <span>Tanggal Setor</span>
                    {renderSortIcon("created_at")}
                  </span>
                </th>
                <th className="py-3 px-4 whitespace-nowrap">Akun Gmail Disetor</th>
                {showCredentialCols && (
                  <>
                    <th className="py-3 px-4 whitespace-nowrap">Password</th>
                    <th className="py-3 px-4 whitespace-nowrap">Secret 2FA</th>
                    <th className="py-3 px-4 whitespace-nowrap">OTP 2FA</th>
                  </>
                )}
                <th className="py-3 px-4 whitespace-nowrap">Penyetor (Member)</th>
                <th className="py-3 px-4 whitespace-nowrap">Kontak TG / WA</th>
                <th
                  onClick={() => toggleSort("category")}
                  className="py-3 px-4 whitespace-nowrap cursor-pointer hover:text-zinc-200 select-none"
                >
                  <span className="inline-flex items-center gap-1">
                    <span>Kategori</span>
                    {renderSortIcon("category")}
                  </span>
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Reward</th>
                <th
                  onClick={() => toggleSort("status")}
                  className="py-3 px-4 text-center whitespace-nowrap cursor-pointer hover:text-zinc-200 select-none"
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    <span>Status &amp; Alasan</span>
                    {renderSortIcon("status")}
                  </span>
                </th>
                <th className="py-3 px-4 whitespace-nowrap">Catatan</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80 text-zinc-200">
              {isLoadingDeposits ? (
                <tr>
                  <td colSpan={colSpanCount} className="py-12 text-center text-zinc-500">
                    <div className="flex flex-col items-center gap-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-emerald-400" />
                      <span>Memuat data setoran Gmail...</span>
                    </div>
                  </td>
                </tr>
              ) : sortedDeposits.length === 0 ? (
                <tr>
                  <td colSpan={colSpanCount} className="py-12 text-center text-zinc-500">
                    <div className="flex flex-col items-center gap-2 max-w-sm mx-auto">
                      <Mail className="w-8 h-8 text-zinc-600" />
                      <p className="font-medium text-zinc-400">Tidak ada akun Gmail yang sesuai filter</p>
                      <p className="text-[11px] text-zinc-600">
                        Ubah filter status/alasan di atas atau klik Reset Filter untuk menampilkan seluruh setoran.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                sortedDeposits.map((dep) => {
                  const reasonInfo = getDepositReasonMeta(dep.status, dep.check_status);
                  const checkMeta = getCheckStatusMeta(dep.check_status);
                  const isAccepted = isAcceptedDepositStatus(dep.status);
                  const isPending = isDepositPendingQueue(dep.status, dep.check_status);
                  const isIssue = isDepositProblematic(dep.status, dep.check_status);
                  const isSelectedDrawer = drawerOpen && selectedDeposit?.id === dep.id;
                  const isChecked = selectedIds.has(String(dep.id));

                  return (
                    <tr
                      key={dep.id}
                      onClick={() => openDepositDrawer(dep)}
                      className={`transition-colors cursor-pointer ${
                        isSelectedDrawer
                          ? "bg-emerald-500/10"
                          : isChecked
                            ? "bg-sky-500/10"
                            : "hover:bg-zinc-800/40"
                      }`}
                    >
                      <td
                        className="py-3 px-3 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={isAccepted}
                          onChange={() => toggleSelectRow(String(dep.id))}
                          title={
                            isAccepted
                              ? "Setoran sudah diterima (tidak dapat diubah massal)"
                              : "Pilih untuk aksi massal"
                          }
                          className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 text-emerald-500 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed accent-emerald-500"
                        />
                      </td>

                      <td className="py-3 px-4 text-zinc-400 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-zinc-500" />
                          <span>
                            {new Date(dep.created_at).toLocaleDateString("id-ID", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono font-medium text-zinc-100">
                        <div className="flex items-center gap-2">
                          <span className="text-emerald-400 hover:underline">{dep.gmail}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopy(dep.gmail, dep.id);
                            }}
                            title="Salin Gmail"
                            className="text-zinc-500 hover:text-zinc-200 transition-colors p-1 rounded hover:bg-zinc-800 cursor-pointer"
                          >
                            {copiedGmailId === dep.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>

                      {showCredentialCols && (
                        <>
                          <td className="py-3 px-4 font-mono whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center gap-1.5">
                              <KeyRound className="w-3 h-3 text-sky-400 shrink-0" />
                              <MaskedPasswordCell
                                hasPassword={Boolean(dep.has_password)}
                                depositId={dep.id}
                                gmail={dep.gmail}
                                toneClass="text-sky-300"
                              />
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono whitespace-nowrap">
                            {dep.has_totp_secret ? (
                              <span className="inline-flex items-center rounded-lg border border-indigo-500/25 bg-zinc-950/90 px-2.5 py-1 text-xs text-indigo-300 tracking-widest">
                                ••••••••
                              </span>
                            ) : (
                              <span className="text-zinc-500">-</span>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {dep.has_totp_secret ? (
                              <span className="inline-flex items-center rounded-lg border border-amber-500/30 bg-amber-950/30 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
                                Buka Drawer
                              </span>
                            ) : (
                              <span className="text-zinc-500">-</span>
                            )}
                          </td>
                        </>
                      )}

                      <td className="py-3 px-4">
                        <div className="font-medium text-zinc-200">{dep.user_name}</div>
                        <div className="text-[11px] text-zinc-500">
                          {dep.user_email} • DANA: {dep.user_dana}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {dep.contact_info && dep.contact_info !== "-" ? (
                          <div className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1 text-xs text-cyan-300 font-mono">
                            <button
                              type="button"
                              onClick={() => openDepositDrawer(dep)}
                              className="font-semibold hover:text-cyan-200 cursor-pointer"
                            >
                              {maskContactValue(dep.contact_info)}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyContact(dep.contact_info, dep.id, dep.gmail)}
                              title="Salin Kontak Telegram / WA"
                              className="text-zinc-400 hover:text-white transition-colors p-0.5 rounded hover:bg-zinc-800 cursor-pointer"
                            >
                              {copiedContactId === dep.id ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-zinc-500">-</span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${
                            dep.category_id === "good"
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                              : "bg-blue-500/10 text-blue-400 border-blue-500/20"
                          }`}
                        >
                          {dep.category_label}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                        Rp {Number(dep.amount).toLocaleString("id-ID")}
                      </td>

                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <div className="inline-flex flex-col items-center gap-1">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border uppercase tracking-wider ${reasonInfo.badgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${reasonInfo.dotClass}`} />
                            {reasonInfo.label}
                          </span>
                          {dep.check_status && dep.check_status !== "pending" && (
                            <span className="text-[10px] text-zinc-400">
                              Bot: <b className="text-zinc-200">{checkMeta.label}</b>
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 max-w-[180px] text-zinc-400 truncate">
                        {dep.note || "-"}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openDepositDrawer(dep)}
                            className="px-2.5 py-1 text-[11px] text-zinc-200"
                          >
                            Drawer
                          </Button>
                          {(isPending || isIssue) && (
                            <>
                              <Button
                                variant="success"
                                size="sm"
                                disabled={isUpdatingDeposit}
                                onClick={() =>
                                  handleUpdateDepositStatus(dep, "accepted", "Disetujui Admin")
                                }
                                className="px-2 py-1 text-[11px] flex items-center gap-1"
                              >
                                <CheckCircle className="w-3 h-3" />
                                <span>Terima</span>
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                disabled={isUpdatingDeposit}
                                onClick={() => openDepositDrawer(dep)}
                                className="px-2 py-1 text-[11px] flex items-center gap-1"
                              >
                                <XCircle className="w-3 h-3" />
                                <span>Tolak</span>
                              </Button>
                              {isIssue && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={isUpdatingDeposit}
                                  onClick={() =>
                                    handleUpdateDepositStatus(
                                      dep,
                                      "pending",
                                      "Direset ke Pending oleh Admin"
                                    )
                                  }
                                  title="Kembalikan status ke Pending"
                                  className="px-2 py-1 text-[11px] flex items-center gap-1 text-sky-300 border-sky-500/30 hover:text-white"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </Button>
                              )}
                            </>
                          )}
                          <button
                            type="button"
                            disabled={isUpdatingDeposit}
                            onClick={() => void handleDeleteDeposit(dep)}
                            className="inline-flex items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-600 p-1.5 text-rose-400 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                            title="Hapus email ini dari database"
                            aria-label={`Hapus ${dep.gmail} dari database`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right-Side Slide-Over Detail Drawer */}
      <DepositDetailDrawer
        deposit={selectedDeposit}
        isOpen={drawerOpen}
        isUpdating={isUpdatingDeposit}
        onClose={() => setDrawerOpen(false)}
        onUpdateStatus={handleUpdateDepositStatus}
      />

      {/* Bulk Confirmation Modal */}
      <BulkActionModal
        isOpen={Boolean(bulkTargetStatus)}
        targetStatus={bulkTargetStatus}
        count={selectedIds.size}
        totalRewardRp={selectedTotalRewardRp}
        isProcessing={isBulkProcessing}
        onClose={() => setBulkTargetStatus(null)}
        onConfirm={handleConfirmBulkAction}
      />
    </div>
  );
}
