import { buildDepositChart } from "@/lib/admin-deposit-chart";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin, fetchAllRows, readServerEnv } from "@/lib/supabase/admin";
import { getAdminEmails } from "@/lib/auth-helpers";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import {
  isAcceptedDepositStatus,
  isRejectedDepositStatus,
  isDepositProblematic,
  isDepositPendingQueue,
  isDepositLivePending,
} from "@/lib/mock-data";

export async function GET(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  const startTime = Date.now();
  try {
    const searchParams = req.nextUrl.searchParams;
    const timeframe = (searchParams.get("timeframe") || "7D").toUpperCase();

    // Hitung tanggal batas (cutoff) berdasarkan filter hari
    let cutoffDate: Date | null = null;
    const now = new Date();
    if (timeframe === "1D") {
      cutoffDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    } else if (timeframe === "3D") {
      cutoffDate = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
    } else if (timeframe === "7D") {
      cutoffDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (timeframe === "14D") {
      cutoffDate = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
    } else if (timeframe === "30D") {
      cutoffDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    } else if (timeframe === "ALL") {
      cutoffDate = null;
    } else {
      cutoffDate = null;
    }

    // Parallel fetch: profiles, wallets, transactions, withdrawals, deposits, categories
    // Note: support_tickets diisolasi secara aman agar ketiadaan tabel tidak membuat stats crash (500)
    const [
      { data: profiles, error: pErr },
      { data: wallets, error: wErr },
      { data: transactions },
      { data: withdrawals },
      { data: deposits, error: depositsError },
      { data: categories },
      { data: siteConfigRow },
    ] = await Promise.all([
      fetchAllRows((from, to) =>
        supabaseAdmin
          .from("profiles")
          .select("id, name, email, role, avatar_url, dana_number, created_at")
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to)
      ),
      fetchAllRows((from, to) =>
        supabaseAdmin
          .from("wallets")
          .select("user_id, balance, total_withdrawn, total_earned")
          .order("user_id", { ascending: true })
          .range(from, to)
      ),
      supabaseAdmin
        .from("transactions")
        .select("id, user_id, type, amount, title, description, status, created_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .limit(200),
      fetchAllRows((from, to) =>
        supabaseAdmin
          .from("withdrawals")
          .select("*")
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to)
      ),
      fetchAllRows((from, to) =>
        supabaseAdmin
          .from("deposits")
          .select(
            "id, user_id, gmail, normalized_gmail, category_id, status, check_status, amount, contact_info, note, created_at, updated_at"
          )
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to)
      ),
      supabaseAdmin
        .from("deposit_categories")
        .select("*"),
      supabaseAdmin
        .from("app_settings")
        .select("value")
        .eq("key", "site_config")
        .maybeSingle(),
    ]);

    let defaultPassword = "winter1212";
    let cfgPricePerGmail: number | null = null;
    try {
      if (siteConfigRow?.value) {
        const parsedCfg =
          typeof siteConfigRow.value === "string"
            ? JSON.parse(siteConfigRow.value)
            : siteConfigRow.value;
        if (parsedCfg?.default_password) defaultPassword = String(parsedCfg.default_password);
        if (Number(parsedCfg?.price_per_gmail) > 0) cfgPricePerGmail = Number(parsedCfg.price_per_gmail);
      }
    } catch {
      // keep defaults
    }

    if (depositsError) throw depositsError;
    if (pErr) throw pErr;
    if (wErr) throw wErr;

    const totalUsers = profiles?.length || 0;
    const totalAdmins =
      profiles?.filter((p) => (p.role || "").toLowerCase() === "admin").length || 0;
    const totalMembers = totalUsers - totalAdmins;

    const walletMap: Record<string, { balance: number; total_withdrawn: number; total_earned: number }> = {};
    let totalBalance = 0;
    let totalWithdrawnFromWallets = 0;
    let totalEarned = 0;
    let usersWithBalance = 0;
    let usersWithdrawnFromWallets = 0;

    (wallets || []).forEach((w) => {
      const b = Number(w.balance) || 0;
      const tw = Number(w.total_withdrawn) || 0;
      const te = Number(w.total_earned) || 0;
      walletMap[w.user_id] = { balance: b, total_withdrawn: tw, total_earned: te };
      totalBalance += b;
      totalWithdrawnFromWallets += tw;
      totalEarned += te;
      if (b > 0) usersWithBalance++;
      if (tw > 0) usersWithdrawnFromWallets++;
    });

    // Build user map for fast name/email resolution
    const userMap: Record<string, { name: string; email: string; dana: string; avatar_url?: string }> = {};
    (profiles || []).forEach((p) => {
      userMap[p.id] = {
        name: p.name || p.email?.split("@")[0] || "User",
        email: p.email || "-",
        dana: p.dana_number || "-",
        avatar_url: p.avatar_url,
      };
    });

    // Filter raw data sesuai timeframe yang dipilih (1D, 3D, 7D, 14D, 30D, All)
    const allDepositsRaw = deposits || [];
    const allWithdrawalsRaw = withdrawals || [];
    const allTransactionsRaw = transactions || [];

    const filteredDeposits = cutoffDate
      ? allDepositsRaw.filter((d) => new Date(d.created_at) >= cutoffDate && new Date(d.created_at) <= now)
      : allDepositsRaw;

    const filteredWithdrawals = cutoffDate
      ? allWithdrawalsRaw.filter((w) => new Date(w.created_at) >= cutoffDate)
      : allWithdrawalsRaw;

    const filteredTransactions = cutoffDate
      ? allTransactionsRaw.filter((t) => new Date(t.created_at) >= cutoffDate)
      : allTransactionsRaw;

    // Withdrawal metrics sesuai timeframe
    const successWithdrawals = filteredWithdrawals.filter((w) =>
      ["success", "berhasil"].includes((w.status || "").toLowerCase())
    );
    let totalWithdrawnInPeriod = 0;
    successWithdrawals.forEach((w) => {
      totalWithdrawnInPeriod += Number(w.amount) || 0;
    });
    const successWithdrawalUsers = new Set(successWithdrawals.map((w) => w.user_id));
    const totalWithdrawalTransactions = successWithdrawals.length;

    const totalWithdrawn = !cutoffDate
      ? Math.max(totalWithdrawnInPeriod, totalWithdrawnFromWallets)
      : totalWithdrawnInPeriod;

    const usersWithdrawnCount = !cutoffDate
      ? Math.max(successWithdrawalUsers.size, usersWithdrawnFromWallets)
      : successWithdrawalUsers.size;

    // Deposits (Gmail disetor) metrics sesuai timeframe (total === diterima + dicek + bermasalah + ditolak)
    const allTimeGmailCreated = allDepositsRaw.length;
    const allTimeGmailDiterima = allDepositsRaw.filter((d) =>
      isAcceptedDepositStatus(d.status)
    ).length;
    const allTimeGmailDicek = allDepositsRaw.filter((d) =>
      isDepositPendingQueue(d.status, d.check_status)
    ).length;
    const allTimeGmailLivePending = allDepositsRaw.filter((d) =>
      isDepositLivePending(d.status, d.check_status)
    ).length;
    const allTimeGmailBermasalah = allDepositsRaw.filter((d) =>
      isDepositProblematic(d.status, d.check_status)
    ).length;
    const allTimeGmailDitolak = allDepositsRaw.filter((d) =>
      isRejectedDepositStatus(d.status)
    ).length;

    // Period deposit counts
    const periodGmailCreated = filteredDeposits.length;
    const periodGmailDiterima = filteredDeposits.filter((d) =>
      isAcceptedDepositStatus(d.status)
    ).length;
    const periodGmailDicek = filteredDeposits.filter((d) =>
      isDepositPendingQueue(d.status, d.check_status)
    ).length;
    const periodGmailLivePending = filteredDeposits.filter((d) =>
      isDepositLivePending(d.status, d.check_status)
    ).length;
    const periodGmailBermasalah = filteredDeposits.filter((d) =>
      isDepositProblematic(d.status, d.check_status)
    ).length;
    const periodGmailDitolak = filteredDeposits.filter((d) =>
      isRejectedDepositStatus(d.status)
    ).length;

    // Cek apakah mode ALL atau periode tertentu
    const isAllTime = !cutoffDate || timeframe === "ALL";
    const hasPeriodDeposits = periodGmailCreated > 0;
    const isDepositsHistoricalFallback = !isAllTime && !hasPeriodDeposits && allTimeGmailCreated > 0;

    const totalGmailCreated = isAllTime ? allTimeGmailCreated : periodGmailCreated;
    const gmailDiterima = isAllTime ? allTimeGmailDiterima : periodGmailDiterima;
    const gmailDicek = isAllTime ? allTimeGmailDicek : periodGmailDicek;
    const gmailLivePending = isAllTime ? allTimeGmailLivePending : periodGmailLivePending;
    const gmailBermasalah = isAllTime ? allTimeGmailBermasalah : periodGmailBermasalah;
    const gmailDitolak = isAllTime ? allTimeGmailDitolak : periodGmailDitolak;

    const acceptedDeposits = (isAllTime || hasPeriodDeposits ? filteredDeposits : allDepositsRaw).filter((d) =>
      isAcceptedDepositStatus(d.status)
    );
    const usersWithGmailSuccess = new Set(
      acceptedDeposits.map((d) => d.user_id)
    ).size;

    // Hitung Jumlah User Aktif (subset dari total pengguna: aktif pada periode terpilih, atau 30 hari terakhir untuk mode All)
    const activeCutoff = cutoffDate ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const activeUserIds = new Set<string>();
    allDepositsRaw.forEach((d) => {
      if (d.user_id && new Date(d.created_at) >= activeCutoff) {
        activeUserIds.add(d.user_id);
      }
    });
    allWithdrawalsRaw.forEach((w) => {
      if (w.user_id && new Date(w.created_at) >= activeCutoff) {
        activeUserIds.add(w.user_id);
      }
    });
    allTransactionsRaw.forEach((t) => {
      if (t.user_id && new Date(t.created_at) >= activeCutoff) {
        activeUserIds.add(t.user_id);
      }
    });
    (profiles || []).forEach((p) => {
      if (p.id && new Date(p.created_at) >= activeCutoff) {
        activeUserIds.add(p.id);
      }
    });
    const activeUsersCount = Math.min(activeUserIds.size, totalUsers);

    let pendingWithdrawals = 0;
    let pendingWithdrawalsAmount = 0;
    (withdrawals || []).forEach((w) => {
      if (["pending", "diproses"].includes((w.status || "").toLowerCase())) {
        pendingWithdrawals++;
        pendingWithdrawalsAmount += Number(w.amount) || 0;
      }
    });

    // Build REAL-TIME chart series from actual DB deposits (with Fresh vs Bebas breakdown & exact bucket keys)
    const chart = buildDepositChart(allDepositsRaw, now.getTime(), cutoffDate?.getTime(), timeframe === "1D");
    const chartTotalAmount = filteredDeposits.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);

    // P3: Perbandingan periode ini vs periode sebelumnya (durasi sama)
    let periodComparison: {
      currentAmount: number;
      currentCount: number;
      previousAmount: number;
      previousCount: number;
      label: string;
    } | null = null;
    if (cutoffDate) {
      const spanMs = now.getTime() - cutoffDate.getTime();
      const prevStart = new Date(cutoffDate.getTime() - spanMs);
      let prevAmount = 0;
      let prevCount = 0;
      allDepositsRaw.forEach((d) => {
        const t = new Date(d.created_at);
        if (t >= prevStart && t < cutoffDate!) {
          prevAmount += Number(d.amount) || 0;
          prevCount += 1;
        }
      });
      periodComparison = {
        currentAmount: chartTotalAmount,
        currentCount: filteredDeposits.length,
        previousAmount: prevAmount,
        previousCount: prevCount,
        label: `${timeframe} sebelumnya`,
      };
    }

    // P3: Insight pertumbuhan user, distribusi saldo, top penyetor bulan ini (WIB)
    const WIB_MS = 7 * 60 * 60 * 1000;
    const wibNow = new Date(now.getTime() + WIB_MS);
    const startTodayWib =
      Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(), wibNow.getUTCDate()) - WIB_MS;
    const dayMs = 24 * 60 * 60 * 1000;
    const startMonthWib = Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(), 1) - WIB_MS;
    let newUsersToday = 0;
    let newUsersSameDayLastWeek = 0;
    let newUsersLast7d = 0;
    let newUsersPrev7d = 0;
    (profiles || []).forEach((p) => {
      const t = new Date(p.created_at).getTime();
      if (t >= startTodayWib) newUsersToday++;
      if (t >= startTodayWib - 7 * dayMs && t < startTodayWib - 6 * dayMs) newUsersSameDayLastWeek++;
      if (t >= now.getTime() - 7 * dayMs) newUsersLast7d++;
      else if (t >= now.getTime() - 14 * dayMs) newUsersPrev7d++;
    });
    let usersBalanceNotWithdrawn = 0;
    (wallets || []).forEach((w) => {
      if ((Number(w.balance) || 0) > 0 && (Number(w.total_withdrawn) || 0) === 0) {
        usersBalanceNotWithdrawn++;
      }
    });
    const topMap = new Map<string, { count: number; amount: number }>();
    allDepositsRaw.forEach((d) => {
      if (!isAcceptedDepositStatus(d.status)) return;
      if (new Date(d.created_at).getTime() < startMonthWib) return;
      const cur = topMap.get(d.user_id) || { count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += Number(d.amount) || 0;
      topMap.set(d.user_id, cur);
    });
    const topDepositorsMonth = Array.from(topMap.entries())
      .sort((a, b) => b[1].count - a[1].count || b[1].amount - a[1].amount)
      .slice(0, 5)
      .map(([uid, v]) => ({
        userId: uid,
        name: userMap[uid]?.name || "Pengguna",
        email: userMap[uid]?.email || "-",
        acceptedCount: v.count,
        totalAmount: v.amount,
      }));
    const insights = {
      newUsersToday,
      newUsersSameDayLastWeek,
      newUsersLast7d,
      newUsersPrev7d,
      usersZeroBalance: Math.max(0, totalUsers - usersWithBalance),
      usersWithBalance,
      usersBalanceNotWithdrawn,
      topDepositorsMonth,
    };

    // Recent transactions with populated user info (filtered by timeframe)
    const recentTransactionsWithUser = filteredTransactions.slice(0, 200).map((t) => ({
      ...t,
      userName: userMap[t.user_id]?.name || "Pengguna",
      userEmail: userMap[t.user_id]?.email || "-",
    }));

    // List Setoran: Tampilkan setoran periode jika ada, atau fallback ke seluruh riwayat jika periode kosong
    const depositsListSource = (hasPeriodDeposits || isAllTime ? filteredDeposits : allDepositsRaw).slice(0, 500);
    const listIds = depositsListSource.map((d: any) => String(d.id)).filter(Boolean);
    const credPresenceMap = new Map<string, { hasPassword: boolean; hasTotp: boolean }>();
    const lastCheckMap = new Map<
      string,
      { result: string | null; detail: string | null; source: string | null; checked_at: string | null }
    >();

    if (listIds.length > 0) {
      const idChunks: string[][] = [];
      for (let i = 0; i < listIds.length; i += 200) {
        idChunks.push(listIds.slice(i, i + 200));
      }
      const [credChunkResults, checkChunkResults] = await Promise.all([
        Promise.all(
          idChunks.map((chunk) =>
            supabaseAdmin
              .from("deposit_credentials")
              .select("deposit_id, password, totp_secret")
              .in("deposit_id", chunk)
          )
        ),
        Promise.all(
          idChunks.map((chunk) =>
            supabaseAdmin
              .from("deposit_checks")
              .select("deposit_id, result, detail, source, checked_at")
              .in("deposit_id", chunk)
              .order("checked_at", { ascending: false })
          )
        ),
      ]);

      for (const res of credChunkResults) {
        for (const c of res.data || []) {
          if (!c?.deposit_id) continue;
          credPresenceMap.set(String(c.deposit_id), {
            hasPassword: Boolean(typeof c.password === "string" && c.password.trim() && c.password.trim() !== "-"),
            hasTotp: Boolean(typeof c.totp_secret === "string" && c.totp_secret.trim() && c.totp_secret.trim() !== "-"),
          });
        }
      }

      for (const res of checkChunkResults) {
        for (const chk of res.data || []) {
          if (!chk?.deposit_id) continue;
          const key = String(chk.deposit_id);
          if (!lastCheckMap.has(key)) {
            lastCheckMap.set(key, {
              result: chk.result ?? null,
              detail: chk.detail ?? null,
              source: chk.source ?? null,
              checked_at: chk.checked_at ?? null,
            });
          }
        }
      }
    }

    const recentDepositsWithUser = depositsListSource.map((d: any) => {
      const rawNote = String(d.note || "").trim();
      const contactMatch = rawNote.match(/Kontak:\s*([^|]+)/i);
      const resolvedContact =
        (typeof d.contact_info === "string" && d.contact_info.trim()) ||
        (contactMatch ? contactMatch[1].trim() : "") ||
        "-";
      const cleanedNote = rawNote
        .replace(/\|?\s*Password:\s*[^|]+/gi, "")
        .replace(/\|?\s*2FA:\s*[A-Za-z2-7\s-]+/gi, "")
        .replace(/\|?\s*Kontak:\s*[^|]+/gi, "")
        .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
        .trim();

      const credPresence = credPresenceMap.get(String(d.id));
      const lastCheck = lastCheckMap.get(String(d.id)) || null;
      const hasPassword = Boolean(credPresence?.hasPassword || (d.category_id || "good") === "good");
      const hasTotp = Boolean(credPresence?.hasTotp);

      const createdDate = new Date(d.created_at);
      return {
        id: d.id,
        user_id: d.user_id,
        userName: userMap[d.user_id]?.name || "Pengguna",
        userEmail: userMap[d.user_id]?.email || "-",
        userDana: userMap[d.user_id]?.dana || "-",
        gmail: d.gmail || d.normalized_gmail || "-",
        has_password: hasPassword,
        has_totp_secret: hasTotp,
        has_totp: hasTotp,
        contact_info: resolvedContact,
        status: d.status || "pending",
        check_status: d.check_status || "pending",
        last_check: lastCheck,
        category_id: d.category_id || "good",
        categoryLabel: d.category_id === "good" ? "Gmail Fresh" : "Gmail Bebas",
        amount: Number(d.amount) || (d.category_id === "good" ? (cfgPricePerGmail || 1500) : 1000),
        note: cleanedNote || "-",
        checked_at: lastCheck?.checked_at || null,
        created_at: d.created_at,
        ymd: chart.wibDate(createdDate.getTime()),
        hourBucket: chart.hourBucket(createdDate.getTime()),
      };
    });

    // Recent withdrawals needing review (expanded to 25 so all pending manual ACC items show cleanly)
    const pendingWithdrawalsList = (withdrawals || [])
      .filter((w) => ["pending", "diproses"].includes((w.status || "").toLowerCase()))
      .slice(0, 25)
      .map((w) => ({
        ...w,
        userName: userMap[w.user_id]?.name || "Pengguna",
        userEmail: userMap[w.user_id]?.email || "-",
      }));

    // Recent users with their REAL live wallet balances
    const recentUsersWithWallet = (profiles || []).slice(0, 6).map((p) => ({
      id: p.id,
      name: p.name || p.email?.split("@")[0] || "Pengguna",
      email: p.email || "-",
      role: p.role || "User",
      avatar_url: p.avatar_url,
      created_at: p.created_at,
      balance: walletMap[p.id]?.balance || 0,
      total_withdrawn: walletMap[p.id]?.total_withdrawn || 0,
    }));

    const latencyMs = Date.now() - startTime;

    return NextResponse.json({
      success: true,
      timeframe,
      stats: {
        totalUsers,
        totalAdmins,
        totalMembers,
        activeUsersCount,
        totalBalance,
        usersWithBalance,
        totalWithdrawn,
        usersWithdrawnCount,
        totalWithdrawalTransactions,
        totalGmailCreated,
        gmailDiterima,
        gmailDicek,
        gmailLivePending,
        gmailBermasalah,
        gmailDitolak,
        allTimeGmailCreated,
        allTimeGmailDiterima,
        allTimeGmailDicek,
        allTimeGmailLivePending,
        allTimeGmailBermasalah,
        allTimeGmailDitolak,
        isDepositsHistoricalFallback,
        usersWithGmailSuccess,
        totalEarned,
        pendingWithdrawals,
        pendingWithdrawalsAmount,
        totalTransactionsCount: filteredTransactions.length,
        totalWithdrawalsCount: filteredWithdrawals.length,
        gmailPrice:
          cfgPricePerGmail ||
          categories?.find((c: any) => c.id === "good")?.price ||
          categories?.[0]?.price ||
          1500,
        defaultPassword,
        chartTotalAmount,
      },
      chartSeries: chart.series,
      periodComparison,
      insights,
      systemHealth: {
        supabaseConnected: true,
        latencyMs,
        telegramConfigured: Boolean(readServerEnv("TELEGRAM_BOT_TOKEN")),
        adminCount: getAdminEmails().length,
        timestamp: new Date().toISOString(),
      },
      recentUsers: recentUsersWithWallet,
      recentTransactions: recentTransactionsWithUser,
      recentDeposits: recentDepositsWithUser,
      pendingWithdrawalsList,
    });
  } catch (err: any) {
    console.error("Stats API error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load dashboard stats" },
      { status: 500 }
    );
  }
}
