import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { checkRateLimit, checkRateLimitByKey } from "@/lib/security/rate-limiter";
import { sanitizeString } from "@/lib/security/sanitize";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { getDanaConfig } from "@/lib/dana/client";
import {
  AUTO_DISBURSE_MAX_AMOUNT,
  checkMdaBalance,
} from "@/lib/dana/disbursement";
import {
  checkDanaSchemaMigrated,
  runDanaReconciliation,
} from "@/lib/dana/reconcile";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/dana/reconcile
 * Returns live DANA Merchant Disbursement Account (MDA) balance, environment status,
 * migration verification state (`schemaMigrated`), and count of `diproses` withdrawals
 * awaiting DANA status reconciliation.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const cfg = getDanaConfig();
    const [mda, schemaStatus, wdRowsRes] = await Promise.all([
      checkMdaBalance(),
      checkDanaSchemaMigrated(),
      supabaseAdmin
        .from("withdrawals")
        .select("id, user_id, amount, status, created_at, account_number, account_name, method")
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

    let pendingReconcileCount = 0;
    if (schemaStatus.migrated) {
      const { count } = await supabaseAdmin
        .from("withdrawals")
        .select("id", { count: "exact", head: true })
        .eq("status", "processing")
        .not("dana_partner_reference_no", "is", null);
      pendingReconcileCount = count || 0;
    }

    // Calculate WIB start of today (UTC+7)
    const nowUtcMs = Date.now();
    const wibOffsetMs = 7 * 60 * 60 * 1000;
    const wibDate = new Date(nowUtcMs + wibOffsetMs);
    const startOfTodayWibUtcMs =
      Date.UTC(wibDate.getUTCFullYear(), wibDate.getUTCMonth(), wibDate.getUTCDate()) - wibOffsetMs;

    const wdRows = Array.isArray(wdRowsRes.data) ? wdRowsRes.data : [];
    let pendingManualAccCount = 0;
    let pendingManualAccAmount = 0;
    let autoTodayCount = 0;
    let autoTodayAmount = 0;
    let sumWdAmount = 0;
    let countWdForAvg = 0;

    for (const w of wdRows) {
      const amt = Number(w.amount) || 0;
      const st = String(w.status || "").toLowerCase();
      const createdMs = w.created_at ? new Date(w.created_at).getTime() : 0;

      if (amt > 0 && st !== "rejected" && st !== "failed") {
        sumWdAmount += amt;
        countWdForAvg += 1;
      }

      if (st === "pending" || st === "processing") {
        if (amt > AUTO_DISBURSE_MAX_AMOUNT) {
          pendingManualAccCount += 1;
          pendingManualAccAmount += amt;
        }
      }

      if (
        createdMs >= startOfTodayWibUtcMs &&
        amt > 0 &&
        amt <= AUTO_DISBURSE_MAX_AMOUNT &&
        (st === "success" || st === "processing")
      ) {
        autoTodayCount += 1;
        autoTodayAmount += amt;
      }
    }

    const avgWithdrawalAmount =
      countWdForAvg > 0 ? Math.max(5000, Math.round(sumWdAmount / countWdForAvg)) : 10000;

    return NextResponse.json({
      success: true,
      config: {
        env: cfg.env,
        isConfigured: cfg.isConfigured,
        hasMerchantId: Boolean(cfg.merchantId),
        autoDisburseMaxAmount: AUTO_DISBURSE_MAX_AMOUNT,
        schemaMigrated: schemaStatus.migrated,
      },
      mda,
      pendingReconcileCount,
      liquidity: {
        pendingManualAccCount,
        pendingManualAccAmount,
        autoTodayCount,
        autoTodayAmount,
        avgWithdrawalAmount,
      },
      recentVerifiedRows: schemaStatus.recentVerifiedRows,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Gagal memuat informasi saldo MDA DANA";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

/**
 * POST /api/admin/dana/reconcile
 * Checks `transferToDanaInquiryStatus` (`serviceCode: "38"`) on `diproses` DANA withdrawals
 * that already have a `dana_partner_reference_no` and finalizes `berhasil` or `ditolak` (+ atomic refund).
 */
export async function POST(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  const ipRate = checkRateLimit(req, { maxRequests: 6, windowMs: 60_000 }, "admin_dana_reconcile_ip");
  if (!ipRate.success) {
    return NextResponse.json(
      { success: false, error: "Terlalu banyak permintaan rekonsiliasi. Tunggu sebentar." },
      { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSeconds) } }
    );
  }

  if (auth.user?.id) {
    const adminRate = checkRateLimitByKey(`admin_dana_reconcile:${auth.user.id}`, {
      maxRequests: 4,
      windowMs: 60_000,
    });
    if (!adminRate.success) {
      return NextResponse.json(
        { success: false, error: "Batas frekuensi rekonsiliasi manual tercapai. Tunggu 1 menit." },
        { status: 429, headers: { "Retry-After": String(adminRate.retryAfterSeconds) } }
      );
    }
  }

  try {
    const body = await req.json().catch(() => ({}));
    const targetId = body?.withdrawalId ? sanitizeString(body.withdrawalId, 100) : "";

    const summary = await runDanaReconciliation({ targetId, limit: 25 });
    if (!summary.success) {
      return NextResponse.json(
        { success: false, error: summary.error || summary.message },
        { status: summary.schemaMigrated ? 503 : 400 }
      );
    }

    await logAuditEvent({
      event: "WITHDRAWAL_STATUS_CHANGE",
      severity: "INFO",
      actorId: auth.user?.id,
      actorEmail: auth.user?.email,
      ip: auth.clientIp,
      country: auth.country,
      details: {
        action: "ADMIN_DANA_RECONCILE",
        checkedCount: summary.checkedCount,
        settledSuccessCount: summary.settledSuccessCount,
        refundedCount: summary.refundedCount,
        stillPendingCount: summary.stillPendingCount,
      },
    });

    return NextResponse.json(summary);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Gagal menjalankan rekonsiliasi DANA";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
