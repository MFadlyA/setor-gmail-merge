import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { sanitizeString } from "@/lib/security/sanitize";

export interface DepositCheckTimelineItem {
  id: string;
  stage: string;
  status: string;
  detail: string | null;
  checkedAt: string | null;
}

export interface DepositStatusAuditItem {
  id: string;
  actorEmail: string;
  prevStatus: string | null;
  newStatus: string | null;
  adminNote: string | null;
  createdAt: string;
}

function normalizeCheckRow(row: Record<string, any>, idx: number): DepositCheckTimelineItem {
  const stageRaw =
    row.source ??
    row.check_type ??
    row.stage ??
    row.method ??
    row.checker ??
    row.provider ??
    "bot";
  const statusRaw =
    row.result ??
    row.check_status ??
    row.status ??
    row.result_status ??
    row.outcome ??
    "unknown";
  const detailVal =
    row.detail ??
    row.message ??
    row.reason ??
    row.error_message ??
    row.notes ??
    row.summary ??
    null;
  const checkedAtVal =
    row.checked_at ??
    row.created_at ??
    row.updated_at ??
    null;

  let detailStr: string | null = null;
  if (typeof detailVal === "string" && detailVal.trim()) {
    detailStr = detailVal.trim();
  } else if (detailVal && typeof detailVal === "object") {
    try {
      detailStr = JSON.stringify(detailVal);
    } catch {
      detailStr = null;
    }
  }

  return {
    id: String(row.id ?? `chk-${idx}`),
    stage: String(stageRaw || "Checker"),
    status: String(statusRaw || "unknown"),
    detail: detailStr,
    checkedAt: checkedAtVal ? String(checkedAtVal) : null,
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  const id = sanitizeString(req.nextUrl.searchParams.get("id") || "", 100);
  if (!id) {
    return NextResponse.json(
      { success: false, error: "Parameter id setoran diperlukan" },
      { status: 400 }
    );
  }

  const [checksResult, auditResult] = await Promise.all([
    Promise.resolve(
      supabaseAdmin
        .from("deposit_checks")
        .select("*")
        .eq("deposit_id", id)
        .order("checked_at", { ascending: false })
        .limit(50)
    ).catch(() => ({ data: null, error: null })),
    Promise.resolve(
      supabaseAdmin
        .from("audit_logs")
        .select("id, actor_email, event, details, created_at")
        .eq("target_id", id)
        .eq("event", "DEPOSIT_STATUS_CHANGE")
        .order("created_at", { ascending: false })
        .limit(30)
    ).catch(() => ({ data: null, error: null })),
  ]);

  const rawChecks = Array.isArray(checksResult?.data) ? checksResult.data : [];
  const checks: DepositCheckTimelineItem[] = rawChecks
    .map((r, i) => normalizeCheckRow(r as Record<string, any>, i))
    .sort((a, b) => {
      const ta = a.checkedAt ? new Date(a.checkedAt).getTime() : 0;
      const tb = b.checkedAt ? new Date(b.checkedAt).getTime() : 0;
      return tb - ta;
    });

  const rawAudits = Array.isArray(auditResult?.data) ? auditResult.data : [];
  const statusHistory: DepositStatusAuditItem[] = rawAudits.map((row: any, i: number) => {
    const details =
      row.details && typeof row.details === "object"
        ? row.details
        : {};
    return {
      id: String(row.id ?? `aud-${i}`),
      actorEmail: String(row.actor_email || "Admin"),
      prevStatus: details.prevStatus ? String(details.prevStatus) : null,
      newStatus: details.newStatus ? String(details.newStatus) : null,
      adminNote: details.adminNote ? String(details.adminNote) : null,
      createdAt: String(row.created_at || new Date().toISOString()),
    };
  });

  return NextResponse.json({
    success: true,
    checks,
    statusHistory,
  });
}
