"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import { downloadDepositQueue } from "@/lib/csv-export";
import { toast } from "sonner";
import {
  Users,
  Wallet,
  ArrowLeftRight,
  RefreshCw,
  AlertTriangle,
  TrendingUp,
  Check,
  X,
  Copy,
  UserCheck,
  Search,
  Mail,
  ArrowDownToLine,
  Calendar,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  RotateCcw,
  Eye,
  EyeOff,
  Filter,
  Trash2,
} from "lucide-react";
import { StatusBadge } from "@/components/admin/ui/badge";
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
import {
  DanaLiquidityPanel,
  type DanaLiquidityMetrics,
} from "@/components/admin/transactions/dana-liquidity-panel";
import dynamic from "next/dynamic";
import { adminFetch } from "@/lib/api-client";
import { Button } from "@/components/admin/ui/button";
import type { ChartPoint } from "@/components/admin/ui/demo";

const LineChart9 = dynamic(
  () => import("@/components/admin/ui/demo").then((m) => m.LineChart9),
  {
    ssr: false,
    loading: () => (
      <div className="h-80 w-full rounded-2xl border border-zinc-800/80 bg-zinc-900/40 animate-pulse" />
    ),
  }
);
import { GrowthInsightsPanel } from "@/components/admin/dashboard/growth-insights-panel";
import { UsersTab } from "@/components/admin/dashboard/users-tab";
import {
  isAcceptedDepositStatus,
  isRejectedDepositStatus,
  isDepositPendingQueue,
  isDepositProblematic,
  isDepositLivePending,
  getCheckStatusMeta,
} from "@/lib/mock-data";
import {
  DEPOSIT_REASON_FILTER_OPTIONS,
  getDepositReasonMeta,
  getDepositStatusSortRank,
  matchesDepositReasonFilter,
} from "@/lib/deposit-reason";

export default function DashboardOverviewPage() {
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<"users" | "deposits" | "transactions">("users");
  const [timeframe, setTimeframe] = useState<string>("All");
  const [isBalanceHidden, setIsBalanceHidden] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("admin_hide_balance") === "true";
    }
    return false;
  });

  const toggleHideBalance = () => {
    setIsBalanceHidden((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        localStorage.setItem("admin_hide_balance", String(next));
      }
      return next;
    });
  };

  // State untuk Tab List Setor Gmail & Transaksi (Filter Rentang Tanggal, Alasan & Sort)
  const [depositSearch, setDepositSearch] = useState("");
  const [depositCategoryFilter, setDepositCategoryFilter] = useState<"all" | "good" | "bebas">("all");
  const [depositStatusFilter, setDepositStatusFilter] = useState<
    "all" | "live_pending" | "accepted" | "pending" | "problematic" | "rejected"
  >("all");
  const [depositReasonFilter, setDepositReasonFilter] = useState<string>("all");
  const [depositSortField, setDepositSortField] = useState<"created_at" | "status" | "category">("created_at");
  const [showCredentialCols, setShowCredentialCols] = useState<boolean>(false);
  const [selectedChartPoint, setSelectedChartPoint] = useState<ChartPoint | null>(null);
  const [isUpdatingDepositId, setIsUpdatingDepositId] = useState<string | null>(null);
  const [depositDateFrom, setDepositDateFrom] = useState("");
  const [depositDateTo, setDepositDateTo] = useState("");
  const [depositSortOrder, setDepositSortOrder] = useState<"desc" | "asc">("desc");
  const [txDateFrom, setTxDateFrom] = useState("");
  const [txDateTo, setTxDateTo] = useState("");
  const [txSortOrder, setTxSortOrder] = useState<"desc" | "asc">("desc");
  const [copiedGmail, setCopiedGmail] = useState<string | null>(null);
  const [copiedContactId, setCopiedContactId] = useState<string | null>(null);
  const [selectedDeposit, setSelectedDeposit] = useState<NormalizedAdminDeposit | null>(null);

  // Bulk selection & 30s auto-refresh toast state
  const [selectedDepositIds, setSelectedDepositIds] = useState<Set<string>>(() => new Set());
  const [bulkTargetStatus, setBulkTargetStatus] = useState<BulkDepositTargetStatus | null>(null);
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const knownDepositIdsRef = useRef<Set<string> | null>(null);

  // Withdrawal processing & DANA MDA state
  const [isProcessingWd, setIsProcessingWd] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [danaMdaState, setDanaMdaState] = useState<{
    loading: boolean;
    reconciling: boolean;
    env?: string;
    isConfigured?: boolean;
    hasMerchantId?: boolean;
    balanceIdr?: number | null;
    resultMsg?: string;
    error?: string | null;
    pendingReconcileCount?: number;
    liquidity?: DanaLiquidityMetrics | null;
  }>({ loading: false, reconciling: false });

  const fetchDanaMdaInfo = useCallback(async () => {
    setDanaMdaState((prev) => ({ ...prev, loading: true, error: null }));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await adminFetch("/api/admin/dana/reconcile", {
        signal: controller.signal,
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        const mdaOk = json.mda?.ok !== false;
        const mdaErr = !mdaOk
          ? json.mda?.resultCode === "NO_MERCHANT_ID"
            ? "Set DANA_MERCHANT_ID"
            : json.mda?.resultMsg || "Gagal memuat saldo MDA"
          : null;
        setDanaMdaState((prev) => ({
          ...prev,
          loading: false,
          env: json.config?.env,
          isConfigured: json.config?.isConfigured,
          hasMerchantId: json.config?.hasMerchantId,
          balanceIdr: json.mda?.balanceIdr ?? null,
          resultMsg: json.mda?.resultMsg || "",
          error: mdaErr,
          pendingReconcileCount: json.pendingReconcileCount || 0,
          liquidity: json.liquidity || null,
        }));
      } else {
        setDanaMdaState((prev) => ({
          ...prev,
          loading: false,
          error: json?.error || "Gagal memuat saldo MDA",
        }));
      }
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      setDanaMdaState((prev) => ({
        ...prev,
        loading: false,
        error: isAbort ? "Timeout memuat saldo MDA" : "Gagal terhubung ke server",
      }));
    } finally {
      clearTimeout(timer);
    }
  }, []);

  const handleReconcileDana = async () => {
    setDanaMdaState((prev) => ({ ...prev, reconciling: true }));
    try {
      const res = await adminFetch("/api/admin/dana/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      alert(json.message || json.error || "Rekonsiliasi selesai");
      await fetchDanaMdaInfo();
      await fetchStats(false, timeframe);
    } catch (err: any) {
      alert(err?.message || "Gagal menjalankan rekonsiliasi DANA");
    } finally {
      setDanaMdaState((prev) => ({ ...prev, reconciling: false }));
    }
  };

  useEffect(() => {
    if (activeTab === "transactions") {
      fetchDanaMdaInfo();
    }
  }, [activeTab, fetchDanaMdaInfo]);

  const fetchStats = useCallback(
    async (showLoading = true, tf = timeframe, silentPoll = false) => {
      if (showLoading) setIsLoading(true);
      else if (!silentPoll) setIsRefreshing(true);

      try {
        const res = await adminFetch(`/api/admin/stats?timeframe=${tf}`);
        const json = await res.json();
        if (json.success) {
          const incomingDeps: any[] = Array.isArray(json.recentDeposits)
            ? json.recentDeposits
            : [];
          if (knownDepositIdsRef.current === null) {
            knownDepositIdsRef.current = new Set(incomingDeps.map((d) => String(d.id)));
          } else {
            let newCount = 0;
            for (const d of incomingDeps) {
              const idStr = String(d.id);
              if (!knownDepositIdsRef.current.has(idStr)) {
                knownDepositIdsRef.current.add(idStr);
                if (silentPoll) newCount += 1;
              }
            }
            if (silentPoll && newCount > 0) {
              toast.info(`Ada ${newCount} setoran baru`, {
                description: "Dashboard & antrean setoran telah diperbarui otomatis.",
              });
            }
          }
          setData(json);
        }
      } catch (err) {
        console.error("Failed to load dashboard stats:", err);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [timeframe]
  );

  // Auto-refresh every 30 seconds when tab is visible
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchStats(false, timeframe, true);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [fetchStats, timeframe]);

  const handleTimeframeChange = (newTf: string) => {
    setTimeframe(newTf);
    fetchStats(false, newTf);
  };

  const handleFullRefresh = async () => {
    await fetchStats(false, timeframe);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("admin_refresh_all"));
    }
  };

  const handleUserUpdated = useCallback(() => {
    fetchStats(false, timeframe);
  }, [fetchStats, timeframe]);

  useEffect(() => {
    fetchStats(true, "All");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scrollToTabs = () => {
    document.getElementById("dashboard-tabs-section")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleUpdateWithdrawal = async (id: string, newStatus: "success" | "rejected") => {
    setIsProcessingWd(id);
    try {
      const res = await adminFetch("/api/admin/transactions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          sourceTable: "withdrawals",
          newStatus,
          adminNote: newStatus === "success" ? "Disetujui via Dashboard" : "Ditolak via Dashboard",
        }),
      });

      const json = await res.json();
      if (json.success) {
        if (json.message) {
          alert(json.message);
        }
        fetchStats(false);
        fetchDanaMdaInfo();
      } else {
        alert(json.error || "Gagal memperbarui status penarikan");
        fetchStats(false);
      }
    } catch (err: any) {
      alert(err?.message || "Terjadi kesalahan");
    } finally {
      setIsProcessingWd(null);
    }
  };

  const handleUpdateDeposit = async (
    id: string,
    newStatus: "accepted" | "rejected" | "pending",
    customNote?: string
  ) => {
    setIsUpdatingDepositId(id);
    try {
      const res = await adminFetch("/api/admin/deposits", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          newStatus,
          adminNote:
            customNote !== undefined
              ? customNote
              : newStatus === "accepted"
                ? "Disetujui Admin"
                : newStatus === "pending"
                  ? "Direset ke Pending oleh Admin"
                  : "Ditolak Admin",
        }),
      });
      const json = await res.json();
      if (json.success) {
        setSelectedDeposit(null);
        fetchStats(false, timeframe);
      } else {
        alert(json.error || "Gagal memperbarui status setoran Gmail");
      }
    } catch (err: any) {
      alert(err?.message || "Terjadi kesalahan");
    } finally {
      setIsUpdatingDepositId(null);
    }
  };

  const handleDeleteDeposit = async (dep: any) => {
    const isAcc = isAcceptedDepositStatus(dep.status);
    const confirmMsg = isAcc
      ? `Hapus permanen ${dep.gmail} dari database?\n\nCatatan: Setoran ini sudah berstatus Diterima — menghapus data tidak mengubah saldo user secara otomatis.`
      : `Hapus permanen ${dep.gmail} dari database? Data kredensial & hasil cek terkait juga akan dihapus.`;
    if (!window.confirm(confirmMsg)) return;

    setIsUpdatingDepositId(dep.id);
    try {
      const res = await adminFetch("/api/admin/deposits", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: dep.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        toast.success(json.message || `Setoran ${dep.gmail} dihapus dari database.`);
        if (selectedDeposit?.id === dep.id) setSelectedDeposit(null);
        setSelectedDepositIds((prev) => {
          const next = new Set(prev);
          next.delete(dep.id);
          return next;
        });
        await fetchStats(false, timeframe);
      } else {
        toast.error(json.error || "Gagal menghapus setoran Gmail.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Terjadi kesalahan saat menghapus setoran.");
    } finally {
      setIsUpdatingDepositId(null);
    }
  };

  const handleConfirmBulkDeposits = async (note: string) => {
    if (!bulkTargetStatus || selectedDepositIds.size === 0) return;
    setIsBulkProcessing(true);
    try {
      const res = await adminFetch("/api/admin/deposits", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: Array.from(selectedDepositIds),
          newStatus: bulkTargetStatus,
          adminNote: note,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || "Aksi massal berhasil dijalankan");
        setSelectedDepositIds(new Set());
        setBulkTargetStatus(null);
        await fetchStats(false, timeframe);
      } else {
        toast.error(json.error || "Gagal memproses aksi massal");
      }
    } catch (err: any) {
      toast.error(err?.message || "Terjadi kesalahan saat memproses aksi massal");
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const jumpToDepositsFilter = (
    status: "all" | "accepted" | "pending" | "problematic" | "rejected",
    reason = "all"
  ) => {
    setActiveTab("deposits");
    setDepositStatusFilter(status);
    setDepositReasonFilter(reason);
    scrollToTabs();
  };

  const toggleDepositSort = (field: "created_at" | "status" | "category") => {
    if (depositSortField === field) {
      setDepositSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setDepositSortField(field);
      setDepositSortOrder(field === "created_at" ? "desc" : "asc");
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    }
  };

  const copyGmail = (gmail: string, id: string) => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(gmail);
      setCopiedGmail(id);
      setTimeout(() => setCopiedGmail(null), 1500);
    }
  };

  const copyContact = (contact: string, id: string, gmail?: string) => {
    if (navigator?.clipboard && contact && contact !== "-") {
      navigator.clipboard.writeText(contact);
      logAdminCredentialAction("COPY_CONTACT", id, gmail);
      setCopiedContactId(id);
      setTimeout(() => setCopiedContactId(null), 1500);
    }
  };

  const openDepositDetail = (dep: any) => {
    setSelectedDeposit(dep);
  };

  const stats = data?.stats || {
    totalUsers: 0,
    totalAdmins: 0,
    totalMembers: 0,
    activeUsersCount: 0,
    totalBalance: 0,
    usersWithBalance: 0,
    totalWithdrawn: 0,
    usersWithdrawnCount: 0,
    totalWithdrawalTransactions: 0,
    totalGmailCreated: 0,
    allTimeGmailCreated: 0,
    gmailDiterima: 0,
    gmailDicek: 0,
    gmailBermasalah: 0,
    gmailDitolak: 0,
    usersWithGmailSuccess: 0,
    totalEarned: 0,
    pendingWithdrawals: 0,
    pendingWithdrawalsAmount: 0,
    totalTransactionsCount: 0,
    gmailPrice: 4500,
  };

  const toLocalDateStr = (iso?: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  };

  const depositReasonOptions = React.useMemo(() => {
    const known = new Set(DEPOSIT_REASON_FILTER_OPTIONS.map((o) => o.value));
    const extras: Array<{ value: string; label: string }> = [];
    for (const d of data?.recentDeposits || []) {
      const meta = getDepositReasonMeta(d.status, d.check_status);
      if (meta.isIssue && !known.has(meta.key)) {
        known.add(meta.key);
        extras.push({ value: meta.key, label: meta.label });
      }
    }
    return [...DEPOSIT_REASON_FILTER_OPTIONS, ...extras];
  }, [data?.recentDeposits]);

  const chartSelectedDeposits = React.useMemo(() => {
    if (!selectedChartPoint) return [];
    const key = selectedChartPoint.bucketKey || selectedChartPoint.date;
    return (data?.recentDeposits || []).filter((d: any) => {
      if (timeframe === "1D") {
        return d.hourBucket === key;
      }
      const ymd = d.ymd || toLocalDateStr(d.created_at);
      return ymd === key;
    });
  }, [data?.recentDeposits, selectedChartPoint, timeframe]);

  const filteredDepositsList = React.useMemo(() => {
    let list = [...(data?.recentDeposits || [])];
    if (depositCategoryFilter !== "all") {
      list = list.filter((d: any) => (d.category_id || "good") === depositCategoryFilter);
    }
    if (depositStatusFilter !== "all") {
      list = list.filter((d: any) => {
        if (depositStatusFilter === "live_pending") return isDepositLivePending(d.status, d.check_status);
        if (depositStatusFilter === "accepted") return isAcceptedDepositStatus(d.status);
        if (depositStatusFilter === "pending") return isDepositPendingQueue(d.status, d.check_status);
        if (depositStatusFilter === "problematic") return isDepositProblematic(d.status, d.check_status);
        if (depositStatusFilter === "rejected") return isRejectedDepositStatus(d.status);
        return true;
      });
    }
    if (depositReasonFilter !== "all") {
      list = list.filter((d: any) =>
        matchesDepositReasonFilter(d.status, depositReasonFilter, d.check_status)
      );
    }
    if (depositDateFrom || depositDateTo) {
      list = list.filter((d: any) => {
        const ymd = toLocalDateStr(d.created_at);
        if (!ymd) return false;
        if (depositDateFrom && ymd < depositDateFrom) return false;
        if (depositDateTo && ymd > depositDateTo) return false;
        return true;
      });
    }
    if (depositSearch.trim()) {
      const q = depositSearch.toLowerCase();
      list = list.filter(
        (d: any) =>
          (d.gmail || "").toLowerCase().includes(q) ||
          (d.contact_info || "").toLowerCase().includes(q) ||
          (d.userName || "").toLowerCase().includes(q) ||
          (d.userEmail || "").toLowerCase().includes(q)
      );
    }
    list.sort((a: any, b: any) => {
      let cmp = 0;
      if (depositSortField === "created_at") {
        cmp = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      } else if (depositSortField === "status") {
        cmp =
          getDepositStatusSortRank(a.status, a.check_status) -
          getDepositStatusSortRank(b.status, b.check_status);
        if (cmp === 0) cmp = String(a.status || "").localeCompare(String(b.status || ""));
      } else if (depositSortField === "category") {
        cmp = String(a.category_id || "good").localeCompare(String(b.category_id || "good"));
      }
      return depositSortOrder === "asc" ? cmp : -cmp;
    });
    return list;
  }, [
    data?.recentDeposits,
    depositCategoryFilter,
    depositStatusFilter,
    depositReasonFilter,
    depositSearch,
    depositDateFrom,
    depositDateTo,
    depositSortField,
    depositSortOrder,
  ]);

  const actionableDepositIdsInView = React.useMemo(
    () =>
      filteredDepositsList
        .filter((d: any) => !isAcceptedDepositStatus(d.status))
        .map((d: any) => String(d.id)),
    [filteredDepositsList]
  );

  const allActionableDepositsSelected =
    actionableDepositIdsInView.length > 0 &&
    actionableDepositIdsInView.every((id) => selectedDepositIds.has(id));

  const toggleSelectAllDepositsInView = () => {
    if (allActionableDepositsSelected) {
      setSelectedDepositIds((prev) => {
        const next = new Set(prev);
        actionableDepositIdsInView.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelectedDepositIds((prev) => {
        const next = new Set(prev);
        actionableDepositIdsInView.forEach((id) => next.add(id));
        return next;
      });
    }
  };

  const toggleSelectSingleDeposit = (id: string) => {
    setSelectedDepositIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedDepositsRewardRp = React.useMemo(() => {
    let sum = 0;
    for (const d of data?.recentDeposits || []) {
      if (selectedDepositIds.has(String(d.id))) {
        sum += Number(d.amount) || 0;
      }
    }
    return sum;
  }, [data?.recentDeposits, selectedDepositIds]);

  const filteredTransactionsList = React.useMemo(() => {
    let list = [...(data?.recentTransactions || [])];
    if (txDateFrom || txDateTo) {
      list = list.filter((t: any) => {
        const ymd = toLocalDateStr(t.created_at);
        if (!ymd) return false;
        if (txDateFrom && ymd < txDateFrom) return false;
        if (txDateTo && ymd > txDateTo) return false;
        return true;
      });
    }
    list.sort((a: any, b: any) => {
      const ta = new Date(a.created_at).getTime();
      const tb = new Date(b.created_at).getTime();
      return txSortOrder === "asc" ? ta - tb : tb - ta;
    });
    return list;
  }, [data?.recentTransactions, txDateFrom, txDateTo, txSortOrder]);

  return (
    <div className="space-y-4 max-w-7xl w-full min-w-0 mx-auto pb-10">
      {/* Revenue & Balance Flow Line Chart (Real-time Interactive Explorer) */}
      <LineChart9
        onRefresh={handleFullRefresh}
        isRefreshing={isRefreshing}
        timeframe={timeframe}
        onTimeframeChange={(tf) => {
          setSelectedChartPoint(null);
          handleTimeframeChange(tf);
        }}
        gmailDisetor={stats.totalGmailCreated}
        hargaGmail={stats.gmailPrice || 1500}
        isBalanceHidden={isBalanceHidden}
        onToggleHideBalance={toggleHideBalance}
        periodComparison={data?.timeframe === timeframe.toUpperCase() ? data.periodComparison : null}
        chartData={data?.chartSeries}
        totalAmount={stats.chartTotalAmount}
        selectedBucketKey={
          selectedChartPoint
            ? selectedChartPoint.bucketKey || selectedChartPoint.date
            : null
        }
        onSelectPoint={(pt) => setSelectedChartPoint(pt)}
      />

      <GrowthInsightsPanel insights={data?.insights} isBalanceHidden={isBalanceHidden} onSelectUser={(email) => {
        setDepositSearch(email);
        setDepositDateFrom("");
        setDepositDateTo("");
        setDepositCategoryFilter("all");
        handleTimeframeChange("All");
        jumpToDepositsFilter("all");
      }} />

      {/* Daftar Setoran dari Titik Tanggal Grafik yang Diklik */}
      {selectedChartPoint && (
        <div className="rounded-2xl border border-purple-500/35 bg-zinc-900/95 p-3.5 sm:p-4 shadow-lg space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-purple-500/15 border border-purple-500/30 px-2.5 py-1 text-xs font-bold text-purple-300">
                <Calendar className="w-3.5 h-3.5" />
                <span>{selectedChartPoint.fullDate || selectedChartPoint.date}</span>
              </span>
              <span className="text-xs text-zinc-300">
                <b className="font-mono text-emerald-400">{selectedChartPoint.count}</b> Akun •{" "}
                <b className="font-mono text-white">
                  Rp {Number(selectedChartPoint.amount || 0).toLocaleString("id-ID")}
                </b>
              </span>
            </div>

            <div className="flex items-center gap-2">
              {selectedChartPoint.bucketKey && !selectedChartPoint.bucketKey.startsWith("hour-") && (
                <button
                  type="button"
                  onClick={() => {
                    const ymd = selectedChartPoint.bucketKey!;
                    setDepositDateFrom(ymd);
                    setDepositDateTo(ymd);
                    setActiveTab("deposits");
                    scrollToTabs();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-semibold cursor-pointer"
                >
                  Buka di Tabel Setor Gmail
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedChartPoint(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
          </div>

          {chartSelectedDeposits.length === 0 ? (
            <p className="text-xs text-zinc-400 py-3 text-center">
              Tidak ada setoran pada titik waktu ini.
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto divide-y divide-zinc-800/70 rounded-xl border border-zinc-800 bg-zinc-950/60">
              {chartSelectedDeposits.map((dep: any) => {
                const rMeta = getDepositReasonMeta(dep.status, dep.check_status);
                return (
                  <div
                    key={dep.id}
                    onClick={() => openDepositDetail(dep)}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 hover:bg-zinc-800/40 cursor-pointer text-xs transition-colors"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="font-mono font-semibold text-emerald-400 truncate">
                        {dep.gmail}
                      </span>
                      <span className="text-[11px] text-zinc-400 truncate">
                        oleh {dep.userName || "Pengguna"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] px-2 py-0.5 rounded border border-zinc-800 bg-zinc-900 text-zinc-300">
                        {dep.categoryLabel || "Gmail Fresh"} •{" "}
                        <b className="font-mono text-emerald-400">
                          Rp {Number(dep.amount || 0).toLocaleString("id-ID")}
                        </b>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${rMeta.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${rMeta.dotClass}`} />
                        {rMeta.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 1 Kolom Terpadu: Ekosistem & Likuiditas User (3 Section) */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 sm:p-5 shadow-sm space-y-4 max-w-full overflow-hidden">
        {/* Header Insight */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h3 className="text-sm font-bold text-white tracking-tight">
                Ekosistem & Likuiditas User
              </h3>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                Live Insight
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 max-w-full">
            {stats.pendingWithdrawals > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("transactions");
                  scrollToTabs();
                }}
                className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold flex flex-wrap items-center gap-1.5 transition-all cursor-pointer shadow-xs"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 animate-bounce shrink-0" />
                <span>{stats.pendingWithdrawals} Antrean WD Butuh Diproses</span>
                <span className="font-mono text-white bg-amber-500/30 px-1.5 py-0.2 rounded text-[10px]">
                  Rp {isBalanceHidden ? "***" : stats.pendingWithdrawalsAmount.toLocaleString("id-ID")}
                </span>
              </button>
            ) : (
              <div className="px-3 py-1 rounded-xl bg-zinc-950/60 border border-zinc-800 text-[11px] text-zinc-300 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                <span className="font-medium">Semua Penarikan Telah Diproses</span>
              </div>
            )}
          </div>
        </div>

        {/* 3 Section Terpadu: Ekosistem & Likuiditas User (KPI Bisa Diklik) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4 py-1">
          {/* Section 1: Total Pengguna & Aktif */}
          <button
            type="button"
            onClick={() => {
              setActiveTab("users");
              scrollToTabs();
            }}
            className={`bg-zinc-950/60 border rounded-xl p-3.5 sm:p-4 flex flex-col text-left transition-all min-w-0 cursor-pointer hover:border-blue-500/40 ${activeTab === "users" ? "border-blue-500/40 ring-1 ring-blue-500/20" : "border-zinc-800/80"
              }`}
          >
            <div className="min-h-[54px] flex flex-col justify-between gap-2 w-full">
              <div className="flex items-center justify-between text-white">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-white">Total Pengguna</span>
                <Users className="w-4 h-4 text-blue-400 shrink-0" />
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                <div className="text-xl sm:text-2xl font-bold text-white font-mono tracking-tight leading-none">
                  {isLoading ? (
                    <div className="w-20 h-6 bg-zinc-800 animate-pulse rounded" />
                  ) : (
                    `${(stats.totalUsers || 0).toLocaleString("id-ID")} Pengguna`
                  )}
                </div>
                {!isLoading && (
                  <span className="text-[11px] text-zinc-400 font-medium">
                    ({(stats.totalMembers || 0).toLocaleString("id-ID")} User +{" "}
                    {(stats.totalAdmins || 0).toLocaleString("id-ID")} Admin)
                  </span>
                )}
              </div>
            </div>

            <div className="border-t border-zinc-800/80 pt-3 mt-3.5 flex-1 flex flex-col justify-center space-y-2 text-xs w-full">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-zinc-300">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  Aktif ({timeframe === "All" ? "30 Hari" : timeframe}):
                </span>
                <b className="text-emerald-400 font-mono">
                  {isLoading ? (
                    <span className="w-12 h-4 bg-zinc-800 animate-pulse inline-block rounded" />
                  ) : (
                    `${(stats.activeUsersCount || 0).toLocaleString("id-ID")} Pengguna`
                  )}
                </b>
              </div>
            </div>
          </button>

          {/* Section 2: Saldo All User & Saldo Ditarik */}
          <div className="bg-zinc-950/60 border border-zinc-800/80 rounded-xl p-3.5 sm:p-4 flex flex-col hover:border-zinc-700/80 transition-colors min-w-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab("users");
                scrollToTabs();
              }}
              className="min-h-[54px] flex flex-col justify-between gap-2 text-left cursor-pointer hover:opacity-90"
            >
              <div className="flex items-center justify-between text-white w-full">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-white">Saldo All User</span>
                <Wallet className="w-4 h-4 text-emerald-400 shrink-0" />
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 w-full">
                <div className="text-xl sm:text-2xl font-bold text-white font-mono tracking-tight leading-none">
                  {isLoading ? (
                    <div className="w-28 h-6 bg-zinc-800 animate-pulse rounded" />
                  ) : isBalanceHidden ? (
                    "Rp ***"
                  ) : (
                    `Rp ${stats.totalBalance.toLocaleString("id-ID")}`
                  )}
                </div>
                <div className="text-right text-[11px] text-zinc-400 shrink-0">
                  <span className="text-zinc-500">User Punya Saldo: </span>
                  <b className="text-white font-mono">
                    {isLoading ? (
                      <span className="w-10 h-3 bg-zinc-800 animate-pulse inline-block rounded" />
                    ) : isBalanceHidden ? (
                      "*** User"
                    ) : (
                      `${stats.usersWithBalance.toLocaleString("id-ID")} User`
                    )}
                  </b>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab("transactions");
                scrollToTabs();
              }}
              className="border-t border-zinc-800/80 pt-3 mt-3.5 flex-1 flex flex-col justify-center text-left cursor-pointer hover:opacity-90"
            >
              <div className="flex items-center text-white mb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5 text-white">
                  <ArrowDownToLine className="w-3.5 h-3.5 text-white shrink-0" />
                  Saldo Ditarik
                </span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 w-full">
                <div className="text-xl sm:text-2xl font-bold text-white font-mono tracking-tight leading-none">
                  {isLoading ? (
                    <div className="w-24 h-6 bg-zinc-800 animate-pulse rounded" />
                  ) : isBalanceHidden ? (
                    "Rp ***"
                  ) : (
                    `Rp ${stats.totalWithdrawn.toLocaleString("id-ID")}`
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] shrink-0">
                  <span className="text-purple-400 font-mono font-semibold bg-purple-500/10 px-1.5 py-0.5 rounded border border-purple-500/20 text-[10px]">
                    {isBalanceHidden ? "*** Tarik" : `${stats.totalWithdrawalTransactions}x Tarik`}
                  </span>
                  <span className="text-zinc-600">•</span>
                  <b className="text-white font-mono">
                    {isLoading ? (
                      <span className="w-10 h-3 bg-zinc-800 animate-pulse inline-block rounded" />
                    ) : isBalanceHidden ? (
                      "*** User"
                    ) : (
                      `${stats.usersWithdrawnCount.toLocaleString("id-ID")} User`
                    )}
                  </b>
                </div>
              </div>
            </button>
          </div>

          {/* Section 3: Gmail Digenerate & Status KPI Klik Langsung ke Filter Tabel */}
          <div className="bg-zinc-950/60 border border-zinc-800/80 rounded-xl p-3.5 sm:p-4 flex flex-col hover:border-sky-500/35 transition-colors min-w-0">
            <button
              type="button"
              onClick={() => jumpToDepositsFilter("all")}
              className="min-h-[54px] flex flex-col justify-between gap-2 text-left cursor-pointer group"
              title="Klik untuk tampilkan semua setoran Gmail"
            >
              <div className="flex items-center justify-between text-white w-full">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-white group-hover:text-sky-300 transition-colors">
                  Gmail Digenerate (Klik Filter)
                </span>
                <Mail className="w-4 h-4 text-rose-400 shrink-0" />
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 w-full">
                <div className="text-xl sm:text-2xl font-bold text-white font-mono tracking-tight leading-none">
                  {isLoading ? (
                    <div className="w-20 h-6 bg-zinc-800 animate-pulse rounded" />
                  ) : isBalanceHidden ? (
                    "*** Akun Gmail"
                  ) : (
                    `${stats.totalGmailCreated.toLocaleString("id-ID")} Akun Gmail`
                  )}
                </div>
                {timeframe !== "All" && stats.totalGmailCreated === 0 && (stats.allTimeGmailCreated || 0) > 0 && !isBalanceHidden && (
                  <span className="text-[10px] text-zinc-400 font-medium font-mono">
                    ({stats.allTimeGmailCreated} Total)
                  </span>
                )}
              </div>
            </button>

            <div className="border-t border-zinc-800/80 pt-3 mt-3.5 flex-1 grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
              {/* Diterima */}
              <button
                type="button"
                onClick={() => jumpToDepositsFilter("accepted")}
                className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg border transition-all cursor-pointer ${activeTab === "deposits" && depositStatusFilter === "accepted"
                  ? "bg-emerald-500/25 border-emerald-400 ring-1 ring-emerald-400/50"
                  : "bg-emerald-500/10 border-emerald-500/20 hover:bg-emerald-500/20"
                  }`}
                title="Filter tabel ke Diterima"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                <span className="text-zinc-300 truncate">Terima:</span>
                <b className="text-emerald-400 font-mono">{isBalanceHidden ? "***" : (stats.gmailDiterima || 0)}</b>
              </button>

              {/* Dicek */}
              <button
                type="button"
                onClick={() => jumpToDepositsFilter("pending")}
                className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg border transition-all cursor-pointer ${activeTab === "deposits" && depositStatusFilter === "pending"
                  ? "bg-sky-500/25 border-sky-400 ring-1 ring-sky-400/50"
                  : "bg-sky-500/10 border-sky-500/20 hover:bg-sky-500/20"
                  }`}
                title="Filter tabel ke Dicek"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse shrink-0" />
                <span className="text-zinc-300 truncate">Dicek:</span>
                <b className="text-sky-400 font-mono">{isBalanceHidden ? "***" : (stats.gmailDicek || 0)}</b>
              </button>

              {/* Butuh Tindakan */}
              <button
                type="button"
                onClick={() => jumpToDepositsFilter("problematic")}
                className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg border transition-all cursor-pointer ${activeTab === "deposits" && depositStatusFilter === "problematic"
                  ? "bg-amber-500/25 border-amber-400 ring-1 ring-amber-400/50"
                  : "bg-amber-500/10 border-amber-500/20 hover:bg-amber-500/20"
                  }`}
                title="Filter tabel ke Butuh Tindakan"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                <span className="text-zinc-300 truncate">Tindakan:</span>
                <b className="text-amber-400 font-mono">{isBalanceHidden ? "***" : (stats.gmailBermasalah || 0)}</b>
              </button>

              {/* Ditolak */}
              <button
                type="button"
                onClick={() => jumpToDepositsFilter("rejected")}
                className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg border transition-all cursor-pointer ${activeTab === "deposits" && depositStatusFilter === "rejected"
                  ? "bg-rose-500/25 border-rose-400 ring-1 ring-rose-400/50"
                  : "bg-rose-500/10 border-rose-500/20 hover:bg-rose-500/20"
                  }`}
                title="Filter tabel ke Ditolak"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
                <span className="text-zinc-300 truncate">Ditolak:</span>
                <b className="text-rose-400 font-mono">{isBalanceHidden ? "***" : (stats.gmailDitolak || 0)}</b>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Full-Width Section (Unified Dashboard Tabs) */}
      <div id="dashboard-tabs-section" className="space-y-4 min-w-0 max-w-full">
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl overflow-hidden shadow-sm max-w-full">
          {/* Tab Header (3 Tab: Daftar Pengguna, Setor Gmail, Transaksi) */}
          <div className="flex items-center justify-between border-b border-zinc-800 px-2.5 sm:px-3 pt-2 pb-0 bg-zinc-950/40 overflow-x-auto no-scrollbar max-w-full">
            <div className="flex items-center gap-1 whitespace-nowrap">
              {/* Tab 1: Daftar Pengguna (Sebelah Kiri) */}
              <button
                type="button"
                onClick={() => setActiveTab("users")}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors cursor-pointer ${activeTab === "users"
                  ? "border-blue-500 text-blue-400 bg-zinc-900/60"
                  : "border-transparent text-zinc-400 hover:text-zinc-200"
                  }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Daftar Pengguna</span>
                <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-zinc-800 text-zinc-300 font-mono">
                  {stats.totalUsers}
                </span>
              </button>

              {/* Tab 2: Setor Gmail (Sebelah Kiri Transaksi) */}
              <button
                type="button"
                onClick={() => setActiveTab("deposits")}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors cursor-pointer ${activeTab === "deposits"
                  ? "border-sky-500 text-sky-400 bg-zinc-900/60"
                  : "border-transparent text-zinc-400 hover:text-zinc-200"
                  }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Setor Gmail</span>
                <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-zinc-800 text-zinc-300 font-mono">
                  {stats.allTimeGmailCreated || stats.totalGmailCreated || (data?.recentDeposits || []).length}
                </span>
              </button>

              {/* Tab 3: Transaksi */}
              <button
                type="button"
                onClick={() => setActiveTab("transactions")}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors cursor-pointer ${activeTab === "transactions"
                  ? "border-emerald-500 text-emerald-400 bg-zinc-900/60"
                  : "border-transparent text-zinc-400 hover:text-zinc-200"
                  }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>Transaksi</span>
                {stats.pendingWithdrawals > 0 ? (
                  <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-amber-500/20 text-amber-400 font-bold border border-amber-500/30">
                    {stats.pendingWithdrawals} WD Pending
                  </span>
                ) : (
                  <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-zinc-800 text-zinc-300 font-mono">
                    {data?.recentTransactions?.length || 0}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Tab Body */}
          <div className="p-3">
            {/* 1. Tab Transaksi (Gabungan Withdraw, Likuiditas DANA & Mutasi Transaksi) */}
            {activeTab === "transactions" && (
              <div className="space-y-5">
                {/* Panel Likuiditas DANA */}
                <DanaLiquidityPanel
                  loading={danaMdaState.loading}
                  reconciling={danaMdaState.reconciling}
                  env={danaMdaState.env}
                  isConfigured={danaMdaState.isConfigured}
                  balanceIdr={danaMdaState.balanceIdr}
                  error={danaMdaState.error}
                  pendingReconcileCount={danaMdaState.pendingReconcileCount}
                  liquidity={danaMdaState.liquidity}
                  isBalanceHidden={isBalanceHidden}
                  onRefreshMda={() => fetchDanaMdaInfo()}
                  onReconcile={handleReconcileDana}
                />

                {/* Antrean Penarikan Saldo Pending (jika ada request WD) */}
                {data?.pendingWithdrawalsList && data.pendingWithdrawalsList.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Wallet className="w-4 h-4 text-amber-400 shrink-0" />
                        <span className="text-xs font-bold text-amber-300 uppercase tracking-wide">
                          Permintaan Penarikan Saldo (Withdraw)
                        </span>
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-400 border border-amber-500/30">
                          {data.pendingWithdrawalsList.length} Menunggu Proses
                        </span>
                      </div>
                      <span className="text-xs text-amber-400 font-semibold font-mono">
                        Total: Rp {stats.pendingWithdrawalsAmount.toLocaleString("id-ID")}
                      </span>
                    </div>

                    <div className="divide-y divide-zinc-800/80 bg-zinc-950/70 rounded-lg p-2 border border-zinc-800/80">
                      {data.pendingWithdrawalsList.map((w: any) => (
                        <div
                          key={w.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-2 rounded-lg hover:bg-zinc-800/30 transition-colors"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-white">
                                {w.userName}
                              </span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-semibold">
                                {w.dana_partner_reference_no
                                  ? "Pending Cek Status DANA"
                                  : Number(w.amount) > 10000
                                    ? "WD > Rp10rb (Butuh ACC)"
                                    : "Pending WD"}
                              </span>
                              {w.dana_response_code && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
                                  {w.dana_response_code}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2.5 text-xs text-zinc-300">
                              <span className="font-semibold text-sky-400">
                                {w.method?.toUpperCase()}
                              </span>
                              <span>•</span>
                              <span>Pemilik DANA: <b className="text-emerald-300">{w.account_name || "-"}</b></span>
                              <span>•</span>
                              <span className="flex items-center gap-1 font-mono text-zinc-200 bg-zinc-800/80 px-2 py-0.5 rounded border border-zinc-700/60">
                                {w.account_number || "-"}
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(w.account_number || "", w.id)}
                                  className="text-zinc-400 hover:text-white p-0.5"
                                  title="Salin Nomor Akun"
                                >
                                  {copiedId === w.id ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </span>
                            </div>
                            {w.dana_partner_reference_no && (
                              <p className="text-[10px] font-mono text-sky-300/90">
                                Partner Ref: {w.dana_partner_reference_no}
                              </p>
                            )}
                            <p className="text-[10px] text-zinc-500">
                              Diajukan: {new Date(w.created_at).toLocaleDateString("id-ID", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5 self-end sm:self-center shrink-0">
                            <span className="text-sm font-bold font-mono text-amber-400 sm:text-right mr-1">
                              Rp {Number(w.amount).toLocaleString("id-ID")}
                            </span>

                            <Button
                              size="sm"
                              variant="danger"
                              disabled={isProcessingWd === w.id}
                              onClick={() => {
                                if (confirm(`Yakin tolak penarikan Rp ${Number(w.amount).toLocaleString("id-ID")} untuk ${w.userName}? Saldo pengguna akan dikembalikan otomatis.`)) {
                                  handleUpdateWithdrawal(w.id, "rejected");
                                }
                              }}
                              className="h-8 px-2.5 text-xs bg-rose-600/20 hover:bg-rose-600 text-rose-400 hover:text-white border border-rose-500/30"
                            >
                              <X className="w-3.5 h-3.5 mr-1" />
                              Tolak
                            </Button>

                            <Button
                              size="sm"
                              variant="primary"
                              isLoading={isProcessingWd === w.id}
                              onClick={() => {
                                if (confirm(`Setujui & cairkan otomatis Rp ${Number(w.amount).toLocaleString("id-ID")} ke saldo DANA ${w.account_name || "-"} (${w.account_number})?`)) {
                                  handleUpdateWithdrawal(w.id, "success");
                                }
                              }}
                              className="h-8 px-3 text-xs bg-emerald-600 hover:bg-emerald-500 text-white"
                            >
                              <Check className="w-3.5 h-3.5 mr-1" />
                              Setujui &amp; Cairkan
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Bagian Riwayat Mutasi & Transaksi */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                      Riwayat Transaksi &amp; Mutasi Saldo
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 bg-zinc-950/80 border border-zinc-800 rounded-xl px-2.5 py-1 max-w-full">
                        <Calendar className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <input
                          type="date"
                          value={txDateFrom}
                          onChange={(e) => setTxDateFrom(e.target.value)}
                          className="bg-transparent text-[11px] sm:text-xs text-zinc-200 focus:outline-none [color-scheme:dark] cursor-pointer min-w-0"
                          title="Dari tanggal"
                        />
                        <span className="text-[10px] text-zinc-500 font-semibold">s/d</span>
                        <input
                          type="date"
                          value={txDateTo}
                          min={txDateFrom || undefined}
                          onChange={(e) => setTxDateTo(e.target.value)}
                          className="bg-transparent text-[11px] sm:text-xs text-zinc-200 focus:outline-none [color-scheme:dark] cursor-pointer min-w-0"
                          title="Sampai tanggal"
                        />
                        {(txDateFrom || txDateTo) && (
                          <button
                            type="button"
                            onClick={() => {
                              setTxDateFrom("");
                              setTxDateTo("");
                            }}
                            className="p-0.5 rounded text-zinc-400 hover:text-rose-400 cursor-pointer"
                            title="Reset filter tanggal"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setTxSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))}
                        className="inline-flex items-center gap-1.5 bg-zinc-950/80 border border-zinc-800 hover:border-emerald-500/40 rounded-xl px-2.5 py-1 text-xs font-semibold text-zinc-200 transition-colors cursor-pointer"
                        title="Urutkan transaksi berdasarkan tanggal"
                      >
                        {txSortOrder === "asc" ? (
                          <ArrowUp className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                        <span>{txSortOrder === "asc" ? "Terlama" : "Terbaru"}</span>
                      </button>

                      <span className="text-[11px] text-zinc-500">
                        {filteredTransactionsList.length} Transaksi
                      </span>
                    </div>
                  </div>

                  {isLoading ? (
                    <div className="space-y-2 py-2">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-12 bg-zinc-800/40 rounded-lg animate-pulse" />
                      ))}
                    </div>
                  ) : filteredTransactionsList.length === 0 ? (
                    <div className="py-10 text-center space-y-1">
                      <p className="text-xs text-zinc-400 font-medium">Belum ada riwayat transaksi</p>
                      <p className="text-[11px] text-zinc-500">
                        {txDateFrom || txDateTo
                          ? "Tidak ada transaksi pada rentang tanggal yang dipilih."
                          : "Transaksi saldo dan mutasi pengguna akan otomatis tercatat di sini saat dibuat."}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-zinc-800/70">
                      {filteredTransactionsList.map((tx: any) => {
                        const isCredit =
                          tx.type === "deposit" ||
                          tx.type === "manual_credit" ||
                          tx.type === "bonus" ||
                          tx.type === "refund" ||
                          tx.type === "adjustment" ||
                          String(tx.title || "").toLowerCase().includes("pengembalian dana");

                        return (
                          <div
                            key={tx.id}
                            className="py-2.5 flex items-center justify-between gap-3 hover:bg-zinc-800/30 px-2 rounded-lg transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-medium text-zinc-200 truncate">
                                  {tx.title}
                                </span>
                                <StatusBadge status={tx.status} />
                              </div>
                              <p className="text-[10px] text-zinc-500">
                                {tx.userName} ({tx.userEmail}) •{" "}
                                {new Date(tx.created_at).toLocaleDateString("id-ID", {
                                  day: "numeric",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </p>
                            </div>

                            <div className="text-right shrink-0">
                              <span
                                className={`text-xs font-bold font-mono ${isCredit ? "text-emerald-400" : "text-rose-400"
                                  }`}
                              >
                                {isCredit ? "+" : "-"}
                                Rp {Number(tx.amount).toLocaleString("id-ID")}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 2. Tab Daftar Pengguna */}
            {activeTab === "users" && (
              <UsersTab onUserUpdated={handleUserUpdated} />
            )}

            {/* 3. Tab Setor Gmail (List Setor Gmail: Email, Penyetor, Status Diterima/Dicek/Ditolak) */}
            {activeTab === "deposits" && (
              <div className="space-y-4">
                {/* Fallback Banner jika periode pilihan tidak ada setoran tapi database memiliki data */}
                {data?.stats?.isDepositsHistoricalFallback && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-sky-500/10 border border-sky-500/20 text-xs text-sky-300">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
                      <span>
                        Belum ada setoran akun baru dalam rentang <b>{timeframe}</b>. Menampilkan <b>{(data?.recentDeposits || []).length}</b> seluruh riwayat setoran sebelumnya.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleTimeframeChange("All")}
                      className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-[11px] font-semibold transition-colors cursor-pointer shrink-0 self-start sm:self-center"
                    >
                      Pilih Semua Waktu (All)
                    </button>
                  </div>
                )}

                {/* Pengelompokan Antrean Butuh Tindakan per Alasan */}
                <ActionQueueGroups
                  deposits={data?.recentDeposits || []}
                  activeReasonFilter={depositReasonFilter}
                  onSelectReasonFilter={(reasonKey) => {
                    setDepositReasonFilter(reasonKey);
                    if (reasonKey !== "all" && depositStatusFilter !== "problematic") {
                      setDepositStatusFilter("problematic");
                    }
                  }}
                  onSelectGroupIds={(ids, groupLabel) => {
                    setSelectedDepositIds(new Set(ids));
                    toast.info(`${ids.length} akun "${groupLabel}" dipilih untuk aksi massal`);
                  }}
                />

                {/* Panel Pola Mencurigakan ("Perlu Diperiksa") */}
                <SuspiciousPatternsPanel
                  deposits={data?.recentDeposits || []}
                  defaultPassword={stats.defaultPassword || ""}
                  activeSearch={depositSearch}
                  onSelectQuery={(q) => {
                    setDepositSearch(q);
                    setDepositStatusFilter("all");
                    setDepositReasonFilter("all");
                  }}
                />

                {/* Search, Date Filter & Sort Header */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-1">
                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <div className="w-full sm:max-w-xs relative">
                      <Search className="w-4 h-4 absolute left-3 top-2.5 text-zinc-400 pointer-events-none" />
                      <input
                        type="text"
                        placeholder="Cari email Gmail, nama penyetor..."
                        value={depositSearch}
                        onChange={(e) => setDepositSearch(e.target.value)}
                        className="w-full bg-zinc-950/80 border border-zinc-800 rounded-xl pl-9 pr-4 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-sky-500/50"
                      />
                    </div>

                    {/* Filter Rentang Tanggal Setor (Dari - Sampai) */}
                    <div className="flex flex-wrap items-center gap-1.5 bg-zinc-950/80 border border-zinc-800 rounded-xl px-2.5 py-1.5 max-w-full">
                      <Calendar className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <input
                        type="date"
                        value={depositDateFrom}
                        onChange={(e) => setDepositDateFrom(e.target.value)}
                        className="bg-transparent text-[11px] sm:text-xs text-zinc-200 focus:outline-none [color-scheme:dark] cursor-pointer min-w-0"
                        title="Dari tanggal"
                      />
                      <span className="text-[10px] text-zinc-500 font-semibold">s/d</span>
                      <input
                        type="date"
                        value={depositDateTo}
                        min={depositDateFrom || undefined}
                        onChange={(e) => setDepositDateTo(e.target.value)}
                        className="bg-transparent text-[11px] sm:text-xs text-zinc-200 focus:outline-none [color-scheme:dark] cursor-pointer min-w-0"
                        title="Sampai tanggal"
                      />
                      {(depositDateFrom || depositDateTo) && (
                        <button
                          type="button"
                          onClick={() => {
                            setDepositDateFrom("");
                            setDepositDateTo("");
                          }}
                          className="p-0.5 rounded text-zinc-400 hover:text-rose-400 cursor-pointer"
                          title="Reset filter tanggal"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {/* Filter Kategori: Semua / Fresh / Bebas */}
                    <div className="flex items-center gap-1 bg-zinc-950/80 border border-zinc-800 rounded-xl p-1 overflow-x-auto max-w-full no-scrollbar">
                      {[
                        { id: "all" as const, label: "Semua Kategori" },
                        { id: "good" as const, label: "Gmail Fresh" },
                        { id: "bebas" as const, label: "Gmail Bebas" },
                      ].map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setDepositCategoryFilter(cat.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${depositCategoryFilter === cat.id
                            ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                            : "text-zinc-400 hover:text-zinc-200 border border-transparent"
                            }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>

                    {/* Filter Alasan Butuh Tindakan (sourced from deposits.status) */}
                    <CustomSelect
                      ariaLabel="Filter Alasan Butuh Tindakan"
                      value={depositReasonFilter}
                      onChange={(val) => {
                        setDepositReasonFilter(val);
                        if (val !== "all" && depositStatusFilter !== "problematic") {
                          setDepositStatusFilter("problematic");
                        }
                      }}
                      icon={<Filter className="w-3.5 h-3.5 text-amber-400" />}
                      options={depositReasonOptions.map((opt) => ({
                        value: opt.value,
                        label: opt.value === "all" ? "Semua Alasan" : `Alasan: ${opt.label}`,
                      }))}
                      triggerClassName={
                        depositReasonFilter !== "all"
                          ? "bg-amber-950/35 border-amber-500/45 text-amber-200 font-semibold py-1.5 px-3 focus:ring-amber-500/40"
                          : "bg-zinc-950/80 border-zinc-800 text-zinc-200 py-1.5 px-3"
                      }
                    />

                    <button type="button" disabled={isLoading || !filteredDepositsList.length} onClick={() => downloadDepositQueue(filteredDepositsList)}
                      className="rounded-xl border border-zinc-700 px-3 py-2 text-xs text-zinc-200 disabled:opacity-40">
                      Ekspor CSV ({filteredDepositsList.length})
                    </button>
                    {/* Toggle Kolom Kredensial */}
                    <button
                      type="button"
                      onClick={() => setShowCredentialCols((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${showCredentialCols
                        ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                        : "bg-zinc-950/80 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                        }`}
                      title="Sembunyikan/tampilkan kolom Password, Secret, dan OTP di tabel"
                    >
                      {showCredentialCols ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>Kredensial</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { id: "all", label: "Semua", count: (data?.recentDeposits || []).length },
                        { id: "live_pending", label: "Live, Belum ACC", count: stats.gmailLivePending || 0 },
                        { id: "accepted", label: "Diterima", count: stats.gmailDiterima },
                        { id: "pending", label: "Dicek", count: stats.gmailDicek },
                        { id: "problematic", label: "Butuh Tindakan", count: stats.gmailBermasalah || 0 },
                        { id: "rejected", label: "Ditolak", count: stats.gmailDitolak },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          setDepositStatusFilter(f.id);
                          if (f.id !== "problematic" && f.id !== "all") {
                            setDepositReasonFilter("all");
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${depositStatusFilter === f.id
                          ? f.id === "live_pending"
                            ? "bg-teal-500/20 text-teal-300 border border-teal-500/40"
                            : f.id === "accepted"
                              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                              : f.id === "pending"
                                ? "bg-sky-500/20 text-sky-400 border border-sky-500/40"
                                : f.id === "problematic"
                                  ? "bg-amber-500/20 text-amber-400 border border-amber-500/40"
                                  : f.id === "rejected"
                                    ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                                    : "bg-sky-500/20 text-sky-400 border border-sky-500/40"
                          : "bg-zinc-950 text-zinc-400 hover:text-zinc-200 border border-zinc-800"
                          }`}
                      >
                        <span>{f.label}</span>
                        <span className="text-[10px] font-mono bg-zinc-800/80 px-1.5 py-0.2 rounded-full">
                          {f.count}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Bulk Action Toolbar saat ada baris tercentang */}
                {selectedDepositIds.size > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-sky-500/40 bg-sky-950/30 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sky-200">
                        {selectedDepositIds.size} akun dipilih
                      </span>
                      <span className="text-zinc-400">
                        (Total reward:{" "}
                        <b className="font-mono text-emerald-400">
                          Rp {selectedDepositsRewardRp.toLocaleString("id-ID")}
                        </b>
                        )
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedDepositIds(new Set())}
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
                        Reset Pending ({selectedDepositIds.size})
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setBulkTargetStatus("rejected")}
                      >
                        <X className="w-3.5 h-3.5 mr-1" />
                        Tolak Massal ({selectedDepositIds.size})
                      </Button>
                      <Button
                        variant="success"
                        size="sm"
                        onClick={() => setBulkTargetStatus("accepted")}
                      >
                        <Check className="w-3.5 h-3.5 mr-1" />
                        Terima Massal ({selectedDepositIds.size})
                      </Button>
                    </div>
                  </div>
                )}

                {/* Table List Setor Gmail (Sticky Header + Bulk Checkboxes + Drawer Detail di Kanan) */}
                <div className="max-h-[620px] overflow-auto rounded-xl border border-zinc-800 bg-zinc-950/40">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-10 bg-zinc-900/95 backdrop-blur border-b border-zinc-800">
                      <tr className="text-zinc-400 font-semibold uppercase tracking-wider text-[10px]">
                        <th className="py-2.5 px-3 w-8 text-center">
                          <input
                            type="checkbox"
                            checked={allActionableDepositsSelected}
                            disabled={actionableDepositIdsInView.length === 0}
                            onChange={toggleSelectAllDepositsInView}
                            aria-label="Pilih semua akun yang belum diterima"
                            className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 cursor-pointer accent-emerald-500"
                          />
                        </th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Gmail Disetor</th>
                        {showCredentialCols && (
                          <>
                            <th className="py-2.5 px-3 whitespace-nowrap">Password</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Secret 2FA</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">OTP 2FA</th>
                          </>
                        )}
                        <th className="py-2.5 px-3 whitespace-nowrap">Penyetor Akun</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Kontak TG / WA</th>
                        <th
                          onClick={() => toggleDepositSort("category")}
                          className="py-2.5 px-3 cursor-pointer hover:text-zinc-200 select-none transition-colors whitespace-nowrap"
                          title="Klik untuk urutkan kategori"
                        >
                          <span className="inline-flex items-center gap-1">
                            <span>Kategori</span>
                            {depositSortField === "category" ? (
                              depositSortOrder === "asc" ? (
                                <ArrowUp className="w-3 h-3 text-sky-400" />
                              ) : (
                                <ArrowDown className="w-3 h-3 text-sky-400" />
                              )
                            ) : (
                              <ArrowUpDown className="w-3 h-3 text-zinc-600" />
                            )}
                          </span>
                        </th>
                        <th
                          onClick={() => toggleDepositSort("status")}
                          className="py-2.5 px-3 cursor-pointer hover:text-zinc-200 select-none transition-colors whitespace-nowrap"
                          title="Klik untuk urutkan status & alasan"
                        >
                          <span className="inline-flex items-center gap-1">
                            <span>Status &amp; Alasan</span>
                            {depositSortField === "status" ? (
                              depositSortOrder === "asc" ? (
                                <ArrowUp className="w-3 h-3 text-sky-400" />
                              ) : (
                                <ArrowDown className="w-3 h-3 text-sky-400" />
                              )
                            ) : (
                              <ArrowUpDown className="w-3 h-3 text-zinc-600" />
                            )}
                          </span>
                        </th>
                        <th
                          onClick={() => toggleDepositSort("created_at")}
                          className="py-2.5 px-3 cursor-pointer hover:text-zinc-200 select-none transition-colors whitespace-nowrap"
                          title="Klik untuk urutkan waktu setor"
                        >
                          <span className="inline-flex items-center gap-1">
                            <span>Waktu Setor</span>
                            {depositSortField === "created_at" ? (
                              depositSortOrder === "asc" ? (
                                <ArrowUp className="w-3 h-3 text-sky-400" />
                              ) : (
                                <ArrowDown className="w-3 h-3 text-sky-400" />
                              )
                            ) : (
                              <ArrowUpDown className="w-3 h-3 text-zinc-600" />
                            )}
                          </span>
                        </th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {isLoading ? (
                        <tr>
                          <td colSpan={showCredentialCols ? 11 : 8} className="py-8 text-center text-zinc-500">
                            <div className="flex items-center justify-center gap-2">
                              <RefreshCw className="w-4 h-4 animate-spin text-sky-400" />
                              <span>Memuat list setoran Gmail...</span>
                            </div>
                          </td>
                        </tr>
                      ) : filteredDepositsList.length === 0 ? (
                        <tr>
                          <td colSpan={showCredentialCols ? 11 : 8} className="py-8 text-center text-zinc-500">
                            Belum ada setoran Gmail yang sesuai filter pada rentang waktu ini.
                          </td>
                        </tr>
                      ) : (
                        filteredDepositsList.map((d: any) => {
                          const isAcceptedRow = isAcceptedDepositStatus(d.status);
                          const isDicek = isDepositPendingQueue(d.status, d.check_status);
                          const isMasalah = isDepositProblematic(d.status, d.check_status);
                          const statusMeta = getDepositReasonMeta(d.status, d.check_status);
                          const checkMeta = getCheckStatusMeta(d.check_status);
                          const hasPassword = Boolean(d.has_password);
                          const hasTotpSecret = Boolean(d.has_totp_secret);
                          const contactInfo = d.contact_info || "-";
                          const isSelectedRow = selectedDeposit?.id === d.id;
                          const isCheckedRow = selectedDepositIds.has(String(d.id));
                          return (
                            <tr
                              key={d.id}
                              onClick={() => openDepositDetail(d)}
                              className={`transition-colors cursor-pointer ${isSelectedRow
                                ? "bg-sky-500/10"
                                : isCheckedRow
                                  ? "bg-emerald-500/10"
                                  : "hover:bg-zinc-800/30"
                                }`}
                            >
                              <td
                                className="py-2.5 px-3 text-center"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  checked={isCheckedRow}
                                  disabled={isAcceptedRow}
                                  onChange={() => toggleSelectSingleDeposit(String(d.id))}
                                  title={
                                    isAcceptedRow
                                      ? "Setoran sudah diterima (tidak dapat diubah massal)"
                                      : "Pilih untuk aksi massal"
                                  }
                                  className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed accent-emerald-500"
                                />
                              </td>

                              {/* Gmail Disetor */}
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-zinc-100 hover:text-sky-300 font-medium text-xs">
                                    {d.gmail}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      copyGmail(d.gmail, d.id);
                                    }}
                                    className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
                                    title="Salin Email"
                                  >
                                    {copiedGmail === d.id ? (
                                      <Check className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </div>
                              </td>

                              {showCredentialCols && (
                                <>
                                  <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                                    <MaskedPasswordCell
                                      hasPassword={hasPassword}
                                      depositId={d.id}
                                      gmail={d.gmail}
                                    />
                                  </td>
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    {hasTotpSecret ? (
                                      <span className="inline-flex items-center font-mono text-indigo-300/90 text-[11px] bg-zinc-900/80 border border-indigo-500/25 px-2 py-0.5 rounded-md tracking-widest">
                                        ••••••••
                                      </span>
                                    ) : (
                                      <span className="text-zinc-500">-</span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    {hasTotpSecret ? (
                                      <span className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-950/30 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                                        Buka Drawer
                                      </span>
                                    ) : (
                                      <span className="text-zinc-500">-</span>
                                    )}
                                  </td>
                                </>
                              )}

                              {/* Penyetor */}
                              <td className="py-2.5 px-3">
                                <div className="min-w-0">
                                  <span className="text-zinc-200 font-medium block truncate">
                                    {d.userName || "Pengguna"}
                                  </span>
                                  <span className="text-[10px] text-zinc-500 truncate block">
                                    {d.userEmail || "-"}
                                  </span>
                                </div>
                              </td>

                              {/* Kontak TG / WA */}
                              <td className="py-2.5 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                {contactInfo !== "-" ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openDepositDetail(d)}
                                      className="font-mono text-cyan-300 hover:text-cyan-200 font-medium text-[11px] bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded-md cursor-pointer"
                                      title="Klik untuk buka drawer kontak penuh"
                                    >
                                      {maskContactValue(contactInfo)}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => copyContact(contactInfo, d.id, d.gmail)}
                                      className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
                                      title="Salin Kontak Telegram / WA"
                                    >
                                      {copiedContactId === d.id ? (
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

                              {/* Kategori & Nominal */}
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${d.category_id === "bebas"
                                    ? "bg-sky-500/10 border-sky-500/30 text-sky-300"
                                    : "bg-zinc-900 border-zinc-800 text-zinc-300"
                                    }`}
                                >
                                  {d.categoryLabel || "Gmail Fresh"}
                                  <span className="text-emerald-400 font-mono">
                                    • Rp {Number(d.amount || 1500).toLocaleString("id-ID")}
                                  </span>
                                </span>
                              </td>

                              {/* Status & Alasan */}
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <div className="inline-flex flex-col items-start gap-0.5">
                                  <span
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusMeta.badgeClass}`}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                                    {statusMeta.label}
                                  </span>
                                  {d.check_status && d.check_status !== "pending" && (
                                    <span className="text-[10px] text-zinc-400 pl-1">
                                      Bot: <b className="text-zinc-200">{checkMeta.label}</b>
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Waktu Setor */}
                              <td className="py-2.5 px-3 text-zinc-400 text-[11px] whitespace-nowrap">
                                {new Date(d.created_at).toLocaleDateString("id-ID", {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </td>

                              {/* Aksi Verifikasi Admin */}
                              <td className="py-2.5 px-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openDepositDetail(d)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 px-2 py-1 text-[11px] font-semibold text-zinc-200 transition-colors cursor-pointer"
                                  >
                                    Drawer
                                  </button>
                                  {(isDicek || isMasalah) && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isUpdatingDepositId === d.id}
                                        onClick={() => handleUpdateDeposit(d.id, "accepted")}
                                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white transition-colors cursor-pointer disabled:opacity-50"
                                        title="Terima & Cairkan Saldo"
                                      >
                                        <Check className="w-3 h-3" />
                                        <span>Terima</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isUpdatingDepositId === d.id}
                                        onClick={() => openDepositDetail(d)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-600/20 hover:bg-rose-600 px-2 py-1 text-[11px] font-bold text-rose-300 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                                        title="Buka drawer untuk menolak dengan alasan"
                                      >
                                        <X className="w-3 h-3" />
                                        <span>Tolak</span>
                                      </button>
                                      {isMasalah && (
                                        <button
                                          type="button"
                                          disabled={isUpdatingDepositId === d.id}
                                          onClick={() => handleUpdateDeposit(d.id, "pending")}
                                          className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/15 hover:bg-sky-600 px-2 py-1 text-[11px] font-bold text-sky-300 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                                          title="Reset ke Pending"
                                        >
                                          <RotateCcw className="w-3 h-3" />
                                        </button>
                                      )}
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    disabled={isUpdatingDepositId === d.id}
                                    onClick={() => void handleDeleteDeposit(d)}
                                    className="inline-flex items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-600 p-1.5 text-rose-400 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                                    title="Hapus email ini dari database"
                                    aria-label={`Hapus ${d.gmail} dari database`}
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
            )}
          </div>
        </div>
      </div>

      {/* Drawer Detail Akun di Kanan (Timeline Cek deposit_checks, OTP Live, Kontak, Riwayat Terima/Tolak, Catatan Admin) */}
      <DepositDetailDrawer
        deposit={selectedDeposit}
        isOpen={Boolean(selectedDeposit)}
        isUpdating={Boolean(selectedDeposit && isUpdatingDepositId === selectedDeposit.id)}
        onClose={() => setSelectedDeposit(null)}
        onUpdateStatus={(dep, newStatus, note) =>
          handleUpdateDeposit(dep.id, newStatus, note)
        }
      />

      {/* Modal Konfirmasi Aksi Massal */}
      <BulkActionModal
        isOpen={Boolean(bulkTargetStatus)}
        targetStatus={bulkTargetStatus}
        count={selectedDepositIds.size}
        totalRewardRp={selectedDepositsRewardRp}
        isProcessing={isBulkProcessing}
        onClose={() => setBulkTargetStatus(null)}
        onConfirm={handleConfirmBulkDeposits}
      />
    </div>
  );
}
