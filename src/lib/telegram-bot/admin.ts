import { fetchAllRows, readServerEnv, supabaseAdmin } from "@/lib/supabase/admin";
import { AUTO_DISBURSE_MAX_AMOUNT, checkMdaBalance } from "@/lib/dana/disbursement";
import {
  ACCEPTED_DEPOSIT_STATUSES,
  ISSUE_CHECK_STATUSES,
  ISSUE_DEPOSIT_STATUSES,
  PENDING_DEPOSIT_STATUSES,
  REJECTED_DEPOSIT_STATUSES,
  getCheckStatusMeta,
} from "@/lib/mock-data";
import {
  getAdminChatId,
  type InlineKeyboardMarkup,
  runInBackground,
  sendAdminMessage,
} from "./api";
import {
  buildSingleDepositAdminMarkup,
  buildSingleWdAdminMarkup,
} from "./admin-actions";
import {
  buildSecurityScanSummaryLines,
  runPeriodicAnomalyScan,
} from "./anomalies";
import {
  categoryLabel,
  escapeHtml,
  formatRupiah,
  formatWib,
  getWibHourNow,
  maskPhone,
  wibDayRange,
} from "./format";
import { SITE_BASE_URL } from "./public";
import { loadSiteConfigForBot } from "./site-config";
import { loadBotState, saveBotState } from "./state";

export function notifyAdminBackground(html: string): void {
  runInBackground(() => sendAdminMessage(html));
}

export function notifyAdminWithdrawalIssue(params: {
  withdrawalId: string;
  amount: number;
  kind: "pending_reconcile" | "auto_failed";
  responseCode?: string;
}): void {
  const label = params.kind === "pending_reconcile" ? "butuh reconcile" : "gagal";
  const shortId = escapeHtml(params.withdrawalId.slice(0, 8));
  const fullId = escapeHtml(params.withdrawalId);
  const codePart = params.responseCode ? ` (${escapeHtml(params.responseCode)})` : "";
  const html =
    `⚠️ <b>WD otomatis ${label}</b>${codePart}\n` +
    `${formatRupiah(params.amount)} • #${shortId}\n` +
    `ID: <code>${fullId}</code>\n` +
    `Cek: ${SITE_BASE_URL}/admin/transactions`;

  notifyAdminBackground(html);
}

async function safeCountDeposits(
  filter: (q: any) => any
): Promise<number> {
  try {
    const q = filter(
      supabaseAdmin.from("deposits").select("id", { count: "exact", head: true })
    );
    const { count, error } = await q;
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

async function safeSumRows(
  build: () => PromiseLike<{ data: Array<Record<string, unknown>> | null; error: unknown }>,
  col: string
): Promise<{ count: number; total: number }> {
  try {
    const { data, error } = await build();
    if (error || !data) return { count: 0, total: 0 };
    let total = 0;
    for (const r of data) {
      total += Number(r[col]) || 0;
    }
    return { count: data.length, total };
  } catch {
    return { count: 0, total: 0 };
  }
}

export async function buildDaySummary(range: {
  startIso: string;
  endIso: string;
  label: string;
}): Promise<string> {
  const [
    depositsInCount,
    acceptedStats,
    rejectedCount,
    wdInStats,
    wdPaidStats,
    wdRejectedCount,
    queuePendingCount,
    queueIssueCount,
    queueWdCount,
    mda,
  ] = await Promise.all([
    safeCountDeposits((q) =>
      q.gte("created_at", range.startIso).lt("created_at", range.endIso)
    ),
    safeSumRows(
      () =>
        supabaseAdmin
          .from("deposits")
          .select("amount")
          .in("status", [...ACCEPTED_DEPOSIT_STATUSES])
          .gte("updated_at", range.startIso)
          .lt("updated_at", range.endIso)
          .limit(5000),
      "amount"
    ),
    safeCountDeposits((q) =>
      q
        .in("status", [...REJECTED_DEPOSIT_STATUSES])
        .gte("updated_at", range.startIso)
        .lt("updated_at", range.endIso)
    ),
    safeSumRows(
      () =>
        supabaseAdmin
          .from("withdrawals")
          .select("amount")
          .gte("created_at", range.startIso)
          .lt("created_at", range.endIso)
          .limit(5000),
      "amount"
    ),
    safeSumRows(
      () =>
        supabaseAdmin
          .from("withdrawals")
          .select("net_amount")
          .eq("status", "success")
          .gte("processed_at", range.startIso)
          .lt("processed_at", range.endIso)
          .limit(5000),
      "net_amount"
    ),
    (async () => {
      try {
        const { count, error } = await supabaseAdmin
          .from("withdrawals")
          .select("id", { count: "exact", head: true })
          .eq("status", "rejected")
          .gte("updated_at", range.startIso)
          .lt("updated_at", range.endIso);
        return error ? 0 : count ?? 0;
      } catch {
        return 0;
      }
    })(),
    safeCountDeposits((q) =>
      q
        .in("status", [...PENDING_DEPOSIT_STATUSES])
        .not("check_status", "in", `(${ISSUE_CHECK_STATUSES.join(",")})`)
    ),
    safeCountDeposits((q) =>
      q.or(
        `status.in.(${ISSUE_DEPOSIT_STATUSES.join(",")}),and(status.in.(${PENDING_DEPOSIT_STATUSES.join(",")}),check_status.in.(${ISSUE_CHECK_STATUSES.join(",")}))`
      )
    ),
    (async () => {
      try {
        const { count, error } = await supabaseAdmin
          .from("withdrawals")
          .select("id", { count: "exact", head: true })
          .eq("status", "processing");
        return error ? 0 : count ?? 0;
      } catch {
        return 0;
      }
    })(),
    checkMdaBalance().catch(() => ({ ok: false, balanceIdr: null })),
  ]);

  const mdaText =
    mda.ok && typeof mda.balanceIdr === "number"
      ? formatRupiah(mda.balanceIdr)
      : "tidak tersedia";

  const securityLines = await buildSecurityScanSummaryLines({
    startIso: range.startIso,
    endIso: range.endIso,
  });

  return [
    `📊 <b>${escapeHtml(range.label)}</b>`,
    `• Setoran masuk: <b>${depositsInCount}</b>`,
    `• Diterima: <b>${acceptedStats.count}</b> (${formatRupiah(acceptedStats.total)})`,
    `• Ditolak: <b>${rejectedCount}</b>`,
    `• WD masuk: <b>${wdInStats.count}</b> (${formatRupiah(wdInStats.total)})`,
    `• WD cair: <b>${wdPaidStats.count}</b> (${formatRupiah(wdPaidStats.total)})`,
    `• WD ditolak: <b>${wdRejectedCount}</b>`,
    `• Antrean saat ini: Dicek <b>${queuePendingCount}</b> • Butuh Tindakan <b>${queueIssueCount}</b> • WD diproses <b>${queueWdCount}</b>`,
    `• Saldo MDA: <b>${mdaText}</b>`,
    ...securityLines,
    `🔗 ${SITE_BASE_URL}/admin`,
  ].join("\n");
}

export async function buildAdminSaldoText(): Promise<string> {
  const today = wibDayRange(0);

  const [mda, walletsRes, todayWdsRes] = await Promise.all([
    checkMdaBalance().catch(() => ({ ok: false, balanceIdr: null })),
    fetchAllRows<{ balance: number | string | null }>((from, to) =>
      supabaseAdmin.from("wallets").select("balance").range(from, to)
    ).catch(() => ({ data: [], error: true })),
    supabaseAdmin
      .from("withdrawals")
      .select("amount, net_amount, status")
      .gte("created_at", today.startIso)
      .lt("created_at", today.endIso)
      .limit(5000),
  ]);

  const mdaText =
    mda.ok && typeof mda.balanceIdr === "number"
      ? formatRupiah(mda.balanceIdr)
      : "tidak tersedia";

  let totalUserBalance = 0;
  for (const w of walletsRes.data || []) {
    totalUserBalance += Number(w.balance) || 0;
  }

  const wds = todayWdsRes.error ? [] : todayWdsRes.data || [];
  let wdInTotal = 0;
  let paidCount = 0;
  let paidNetTotal = 0;
  let processingCount = 0;
  let rejectedCount = 0;

  for (const w of wds) {
    wdInTotal += Number(w.amount) || 0;
    const st = String(w.status || "").toLowerCase();
    if (st === "success") {
      paidCount++;
      paidNetTotal += Number(w.net_amount) || 0;
    } else if (st === "processing" || st === "pending") {
      processingCount++;
    } else if (st === "rejected" || st === "failed") {
      rejectedCount++;
    }
  }

  return [
    `💼 <b>Saldo Sistem (${escapeHtml(today.label)})</b>`,
    `• Saldo MDA DANA: <b>${mdaText}</b>`,
    `• Total saldo semua user: <b>${formatRupiah(totalUserBalance)}</b>`,
    `• WD hari ini: <b>${wds.length}</b> (${formatRupiah(wdInTotal)})`,
    `  ├ Cair: ${paidCount} (${formatRupiah(paidNetTotal)})`,
    `  ├ Diproses: ${processingCount}`,
    `  └ Ditolak: ${rejectedCount}`,
    `🔗 ${SITE_BASE_URL}/admin`,
  ].join("\n");
}

export async function buildPendingDepositsInteractive(): Promise<{
  html: string;
  markup?: InlineKeyboardMarkup;
}> {
  const [totalPending, rowsRes] = await Promise.all([
    safeCountDeposits((q) =>
      q
        .in("status", [...PENDING_DEPOSIT_STATUSES])
        .not("check_status", "in", `(${ISSUE_CHECK_STATUSES.join(",")})`)
    ),
    supabaseAdmin
      .from("deposits")
      .select("id, gmail, category_id, amount, check_status, created_at")
      .in("status", [...PENDING_DEPOSIT_STATUSES])
      .not("check_status", "in", `(${ISSUE_CHECK_STATUSES.join(",")})`)
      .order("created_at", { ascending: true })
      .limit(10),
  ]);

  const rows = rowsRes.error ? [] : rowsRes.data || [];
  if (rows.length === 0) {
    return { html: `📭 Tidak ada setoran pending dalam antrean saat ini.` };
  }

  const lines = rows.map((d, idx) => {
    const gmail = escapeHtml(d.gmail || "-");
    const cat = escapeHtml(categoryLabel(d.category_id));
    const amt = formatRupiah(Number(d.amount) || 0);
    const time = formatWib(d.created_at);
    const cs = String((d as { check_status?: string | null }).check_status || "").toLowerCase().trim();
    const csTag = cs && cs !== "pending" ? ` • <b>${escapeHtml(getCheckStatusMeta(cs).label)}</b>` : "";
    return `${idx + 1}. <code>${gmail}</code> • ${cat} • ${amt}${csTag} • ${time}`;
  });

  const keyboardRows: InlineKeyboardMarkup["inline_keyboard"] = rows.map((d, idx) => [
    { text: `✅ #${idx + 1} Terima`, callback_data: `a:d1:a:${d.id}` },
    { text: `❌ #${idx + 1} Tolak`, callback_data: `a:d1:r:${d.id}` },
  ]);

  return {
    html: [
      `📥 <b>Antrean Setoran Pending (${totalPending} total, tampil ${rows.length} terlama)</b>`,
      ...lines,
      ``,
      `<i>Pilih aksi di bawah (meminta konfirmasi ketukan ke-2):</i>`,
    ].join("\n"),
    markup: { inline_keyboard: keyboardRows },
  };
}

export async function buildPendingDepositsText(): Promise<string> {
  const res = await buildPendingDepositsInteractive();
  return res.html;
}

export async function buildAdminAntreanText(): Promise<string> {
  const today = wibDayRange(0);

  const [
    activePending,
    activeIssue,
    activeWdAll,
    activeWdAcc,
    todayPending,
    todayIssue,
    todayAccepted,
    todayRejected,
  ] = await Promise.all([
    safeCountDeposits((q) =>
      q
        .in("status", [...PENDING_DEPOSIT_STATUSES])
        .not("check_status", "in", `(${ISSUE_CHECK_STATUSES.join(",")})`)
    ),
    safeCountDeposits((q) =>
      q.or(
        `status.in.(${ISSUE_DEPOSIT_STATUSES.join(",")}),and(status.in.(${PENDING_DEPOSIT_STATUSES.join(",")}),check_status.in.(${ISSUE_CHECK_STATUSES.join(",")}))`
      )
    ),
    (async () => {
      try {
        const { count, error } = await supabaseAdmin
          .from("withdrawals")
          .select("id", { count: "exact", head: true })
          .eq("status", "processing");
        return error ? 0 : count ?? 0;
      } catch {
        return 0;
      }
    })(),
    (async () => {
      try {
        const { count, error } = await supabaseAdmin
          .from("withdrawals")
          .select("id", { count: "exact", head: true })
          .eq("status", "processing")
          .gt("amount", AUTO_DISBURSE_MAX_AMOUNT);
        return error ? 0 : count ?? 0;
      } catch {
        return 0;
      }
    })(),
    safeCountDeposits((q) =>
      q
        .in("status", [...PENDING_DEPOSIT_STATUSES])
        .not("check_status", "in", `(${ISSUE_CHECK_STATUSES.join(",")})`)
        .gte("created_at", today.startIso)
        .lt("created_at", today.endIso)
    ),
    safeCountDeposits((q) =>
      q
        .or(
          `status.in.(${ISSUE_DEPOSIT_STATUSES.join(",")}),and(status.in.(${PENDING_DEPOSIT_STATUSES.join(",")}),check_status.in.(${ISSUE_CHECK_STATUSES.join(",")}))`
        )
        .gte("updated_at", today.startIso)
        .lt("updated_at", today.endIso)
    ),
    safeCountDeposits((q) =>
      q
        .in("status", [...ACCEPTED_DEPOSIT_STATUSES])
        .gte("updated_at", today.startIso)
        .lt("updated_at", today.endIso)
    ),
    safeCountDeposits((q) =>
      q
        .in("status", [...REJECTED_DEPOSIT_STATUSES])
        .gte("updated_at", today.startIso)
        .lt("updated_at", today.endIso)
    ),
  ]);

  return [
    `🚦 <b>Status Antrean (${escapeHtml(today.label)})</b>`,
    ``,
    `<b>Hari Ini:</b>`,
    `• Dicek: <b>${todayPending}</b>`,
    `• Butuh Tindakan: <b>${todayIssue}</b>`,
    `• Diterima: <b>${todayAccepted}</b>`,
    `• Ditolak: <b>${todayRejected}</b>`,
    ``,
    `<b>Total Antrean Aktif Saat Ini:</b>`,
    `• Setoran Dicek: <b>${activePending}</b>`,
    `• Setoran Butuh Tindakan: <b>${activeIssue}</b>`,
    `• WD Diproses: <b>${activeWdAll}</b> (Butuh ACC &gt;Rp10rb: <b>${activeWdAcc}</b>)`,
    `🔗 ${SITE_BASE_URL}/admin/deposits`,
  ].join("\n");
}

export async function buildAdminPendingWdInteractive(): Promise<{
  html: string;
  markup?: InlineKeyboardMarkup;
}> {
  const [totalCountRes, rowsRes] = await Promise.all([
    (async () => {
      try {
        const { count, error } = await supabaseAdmin
          .from("withdrawals")
          .select("id", { count: "exact", head: true })
          .eq("status", "processing");
        return error ? 0 : count ?? 0;
      } catch {
        return 0;
      }
    })(),
    supabaseAdmin
      .from("withdrawals")
      .select("id, amount, net_amount, tax_fee, account_number, account_name, dana_response_code, created_at")
      .eq("status", "processing")
      .order("created_at", { ascending: true })
      .limit(10),
  ]);

  const rows = rowsRes.error ? [] : rowsRes.data || [];
  if (rows.length === 0) {
    return {
      html: `📭 Tidak ada penarikan (WD) yang menunggu persetujuan admin saat ini.`,
    };
  }

  const lines = rows.map((w, idx) => {
    const shortId = escapeHtml(String(w.id).slice(0, 8));
    const amt = Number(w.amount) || 0;
    const net = Math.max(0, Number(w.net_amount) || amt - (Number(w.tax_fee) || 0));
    const maskedPhone = escapeHtml(maskPhone(w.account_number));
    const owner = escapeHtml(w.account_name || "-");
    const code = String(w.dana_response_code || "");
    let flag = "⏳ Menunggu ACC";
    if (amt > AUTO_DISBURSE_MAX_AMOUNT) {
      flag = "⏳ Butuh ACC (&gt;Rp10rb)";
    } else if (code === "MDA_INSUFFICIENT" || code === "4033814") {
      flag = "⚠️ Saldo MDA kurang";
    } else if (code && code !== "WAIT_ADMIN_APPROVAL") {
      flag = "🔄 Cek Reconcile";
    }

    return (
      `${idx + 1}. #<code>${shortId}</code> • <b>${formatRupiah(amt)}</b> (net ${formatRupiah(
        net
      )})\n` +
      `   DANA ${maskedPhone} a/n ${owner} • ${flag} • ${formatWib(w.created_at)}`
    );
  });

  const keyboardRows: InlineKeyboardMarkup["inline_keyboard"] = rows.map((w, idx) => [
    { text: `✅ #${idx + 1} ACC`, callback_data: `a:w1:a:${w.id}` },
    { text: `❌ #${idx + 1} Tolak`, callback_data: `a:w1:r:${w.id}` },
  ]);

  return {
    html: [
      `🏧 <b>WD Menunggu Admin (${totalCountRes} total, tampil ${rows.length} terlama)</b>`,
      ...lines,
      ``,
      `<i>Pilih aksi di bawah (meminta konfirmasi ketukan ke-2):</i>`,
    ].join("\n"),
    markup: { inline_keyboard: keyboardRows },
  };
}

export async function buildAdminPendingWdText(): Promise<string> {
  const res = await buildAdminPendingWdInteractive();
  return res.html;
}

function getWdStatusBadge(status: unknown, amount: number): string {
  const st = String(status || "").toLowerCase();
  if (st === "success") return "✅ Cair otomatis";
  if (st === "rejected" || st === "failed") return "❌ Ditolak/gagal";
  if ((st === "processing" || st === "pending") && amount > AUTO_DISBURSE_MAX_AMOUNT) return "⏳ Butuh ACC admin";
  return "⏳ Diproses";
}

export async function runTelegramCronTasksSafe(): Promise<void> {
  if (!readServerEnv("TELEGRAM_BOT_TOKEN") || !getAdminChatId()) {
    return;
  }

  const state = await loadBotState();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // 1. Flush aktivitas baru (anti-spam grouping >3 item per 10 menit / window)
  try {
    const prevFlushMs = state.last_activity_flush_at ? Date.parse(state.last_activity_flush_at) : NaN;
    const sinceIso =
      Number.isFinite(prevFlushMs) && nowMs - prevFlushMs <= 60 * 60_000
        ? new Date(prevFlushMs).toISOString()
        : new Date(nowMs - 10 * 60_000).toISOString();

    const [depRes, wdRes] = await Promise.all([
      supabaseAdmin
        .from("deposits")
        .select("id, gmail, category_id, amount, created_at")
        .gt("created_at", sinceIso)
        .lte("created_at", nowIso)
        .order("created_at", { ascending: true })
        .limit(200),
      supabaseAdmin
        .from("withdrawals")
        .select("id, amount, net_amount, account_number, status, dana_response_code, created_at")
        .gt("created_at", sinceIso)
        .lte("created_at", nowIso)
        .order("created_at", { ascending: true })
        .limit(200),
    ]);

    if (!depRes.error && depRes.data && depRes.data.length > 0) {
      const deps = depRes.data;
      if (deps.length <= 3) {
        for (const d of deps) {
          await sendAdminMessage(
            `📥 <b>Setoran baru</b>\n<code>${escapeHtml(d.gmail)}</code> • ${escapeHtml(
              categoryLabel(d.category_id)
            )} • ${formatRupiah(Number(d.amount) || 0)} • ${formatWib(d.created_at)}`,
            buildSingleDepositAdminMarkup(String(d.id))
          );
        }
      } else {
        const byCat = new Map<string, { count: number; total: number }>();
        for (const d of deps) {
          const key = categoryLabel(d.category_id);
          const cur = byCat.get(key) || { count: 0, total: 0 };
          cur.count += 1;
          cur.total += Number(d.amount) || 0;
          byCat.set(key, cur);
        }
        const catLines = Array.from(byCat.entries()).map(
          ([k, v]) => `• ${escapeHtml(k)}: ${v.count} (${formatRupiah(v.total)})`
        );
        const sampleLines = deps
          .slice(0, 5)
          .map((d) => `• <code>${escapeHtml(d.gmail)}</code>`);
        if (deps.length > 5) {
          sampleLines.push(`…dan ${deps.length - 5} lainnya`);
        }
        await sendAdminMessage(
          [
            `📥 <b>${deps.length} setoran baru</b> sejak ${formatWib(sinceIso)}`,
            ...catLines,
            ...sampleLines,
            `🔗 ${SITE_BASE_URL}/admin/deposits`,
          ].join("\n")
        );
      }
    }

    if (!wdRes.error && wdRes.data && wdRes.data.length > 0) {
      const wds = wdRes.data;
      if (wds.length <= 3) {
        for (const w of wds) {
          const amt = Number(w.amount) || 0;
          const badge = getWdStatusBadge(w.status, amt);
          const shortId = escapeHtml(String(w.id).slice(0, 8));
          const isPendingWd = ["processing", "pending"].includes(String(w.status || "").toLowerCase());
          await sendAdminMessage(
            `🏧 <b>WD baru</b> ${formatRupiah(amt)} ke DANA ${escapeHtml(
              maskPhone(w.account_number)
            )} • status: ${badge} • #${shortId}`,
            isPendingWd ? buildSingleWdAdminMarkup(String(w.id)) : undefined
          );
        }
      } else {
        let totalAmt = 0;
        let needAccCount = 0;
        for (const w of wds) {
          const amt = Number(w.amount) || 0;
          totalAmt += amt;
          if (["processing", "pending"].includes(String(w.status || "").toLowerCase()) && amt > AUTO_DISBURSE_MAX_AMOUNT) {
            needAccCount += 1;
          }
        }
        await sendAdminMessage(
          [
            `🏧 <b>${wds.length} WD baru</b> sejak ${formatWib(sinceIso)}`,
            `• Total nominal: <b>${formatRupiah(totalAmt)}</b>`,
            `• Butuh ACC admin (&gt;Rp10.000): <b>${needAccCount}</b>`,
            `🔗 ${SITE_BASE_URL}/admin/transactions`,
          ].join("\n")
        );
      }
    }

    if (!depRes.error && !wdRes.error) {
      state.last_activity_flush_at = nowIso;
    }
  } catch (err) {
    console.warn("[TG_CRON_FLUSH_ERR]", err instanceof Error ? err.message : String(err));
  }

  // 2. Cek Saldo MDA rendah (setiap >= 30 menit; alert cooldown >= 6 jam)
  try {
    const lastCheckMs = state.last_mda_check_at ? Date.parse(state.last_mda_check_at) : NaN;
    if (!Number.isFinite(lastCheckMs) || nowMs - lastCheckMs > 30 * 60_000) {
      state.last_mda_check_at = nowIso;
      const { mdaLowThreshold } = await loadSiteConfigForBot();
      const mda = await checkMdaBalance();
      if (mda.ok && typeof mda.balanceIdr === "number" && mda.balanceIdr < mdaLowThreshold) {
        const lastAlertMs = state.last_mda_low_alert_at
          ? Date.parse(state.last_mda_low_alert_at)
          : NaN;
        if (!Number.isFinite(lastAlertMs) || nowMs - lastAlertMs > 6 * 60 * 60_000) {
          const sent = await sendAdminMessage(
            `⚠️ <b>Saldo MDA rendah</b>\n` +
              `Saldo: <b>${formatRupiah(mda.balanceIdr)}</b> (ambang ${formatRupiah(
                mdaLowThreshold
              )}).\n` +
              `Top-up MDA agar WD otomatis tetap jalan.`
          );
          if (sent) {
            state.last_mda_low_alert_at = nowIso;
          }
        }
      }
    }
  } catch (err) {
    console.warn("[TG_CRON_MDA_ERR]", err instanceof Error ? err.message : String(err));
  }

  // 3. Cek Antrean menumpuk (> 20; cooldown >= 2 jam)
  try {
    const [pendingCount, issueCount] = await Promise.all([
      safeCountDeposits((q) => q.in("status", [...PENDING_DEPOSIT_STATUSES])),
      safeCountDeposits((q) => q.in("status", [...ISSUE_DEPOSIT_STATUSES])),
    ]);

    if (pendingCount > 20 || issueCount > 20) {
      const lastQueueAlertMs = state.last_queue_alert_at
        ? Date.parse(state.last_queue_alert_at)
        : NaN;
      if (!Number.isFinite(lastQueueAlertMs) || nowMs - lastQueueAlertMs > 2 * 60 * 60_000) {
        const sent = await sendAdminMessage(
          `🚦 <b>Antrean menumpuk</b>\n` +
            `Dicek: <b>${pendingCount}</b> • Butuh Tindakan: <b>${issueCount}</b>\n` +
            `${SITE_BASE_URL}/admin/deposits`
        );
        if (sent) {
          state.last_queue_alert_at = nowIso;
        }
      }
    }
  } catch (err) {
    console.warn("[TG_CRON_QUEUE_ERR]", err instanceof Error ? err.message : String(err));
  }

  // 4. Ringkasan harian jam 07:00 WIB (sekali per tanggal WIB)
  try {
    const wibHour = getWibHourNow();
    const todayKey = wibDayRange(0).dateKey;
    if (wibHour === 7 && state.last_daily_summary_date !== todayKey) {
      const yesterday = wibDayRange(-1);
      const summaryHtml = await buildDaySummary({
        startIso: yesterday.startIso,
        endIso: yesterday.endIso,
        label: `Ringkasan Harian (${yesterday.label})`,
      });
      const sent = await sendAdminMessage(`🗓️ ${summaryHtml}`);
      if (sent) {
        state.last_daily_summary_date = todayKey;
      }
    }
  } catch (err) {
    console.warn("[TG_CRON_DAILY_ERR]", err instanceof Error ? err.message : String(err));
  }

  // 5. Deteksi anomali berkala (setiap 15 menit, cooldown 12 jam per pola)
  try {
    await runPeriodicAnomalyScan(state, nowMs);
  } catch (err) {
    console.warn("[TG_CRON_ANOMALY_ERR]", err instanceof Error ? err.message : String(err));
  }

  await saveBotState(state);
}
