import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { sanitizeString } from "@/lib/security/sanitize";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const searchParams = req.nextUrl.searchParams;
    const eventFilter = sanitizeString(searchParams.get("event") || "all", 80);
    const actorFilter = sanitizeString(searchParams.get("actor") || "", 120).trim();
    const dateFrom = sanitizeString(searchParams.get("dateFrom") || "", 20).trim();
    const dateTo = sanitizeString(searchParams.get("dateTo") || "", 20).trim();
    const pageRaw = Number.parseInt(searchParams.get("page") || "1", 10);
    const pageSizeRaw = Number.parseInt(searchParams.get("pageSize") || "25", 10);

    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
    const pageSize =
      Number.isFinite(pageSizeRaw) && pageSizeRaw >= 1
        ? Math.min(100, pageSizeRaw)
        : 25;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = supabaseAdmin
      .from("user_activity_logs")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, to);

    if (eventFilter && eventFilter !== "all") {
      query = query.eq("event", eventFilter);
    }

    if (actorFilter) {
      const escaped = actorFilter.replace(/[^a-zA-Z0-9@.\-_:\s]/g, "").trim();
      if (escaped) {
        query = query.or(
          `actor_email.ilike.%${escaped}%,actor_id.ilike.%${escaped}%,target_id.ilike.%${escaped}%`
        );
      }
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      query = query.gte("created_at", `${dateFrom}T00:00:00.000Z`);
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      query = query.lte("created_at", `${dateTo}T23:59:59.999Z`);
    }

    const { data, count, error } = await query;

    if (error) {
      const msg = error.message || "";
      if (/user_activity_logs/i.test(msg) && /does not exist|schema cache|relation/i.test(msg)) {
        return NextResponse.json(
          {
            success: true,
            tableMissing: true,
            logs: [],
            total: 0,
            page,
            pageSize,
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
      throw error;
    }

    return NextResponse.json(
      {
        success: true,
        tableMissing: false,
        logs: data || [],
        total: count ?? (data ? data.length : 0),
        page,
        pageSize,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Gagal memuat aktivitas user";
    console.error("[ADMIN_ACTIVITY_LOGS_GET_ERROR]", msg);
    return NextResponse.json(
      { success: false, error: msg },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
