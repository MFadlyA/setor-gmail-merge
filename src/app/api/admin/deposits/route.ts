import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin, fetchAllRows } from "@/lib/supabase/admin";
import { requireAdminAuth, type AdminAuthResult } from "@/lib/security/auth-guard";
import { sanitizeString } from "@/lib/security/sanitize";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { logUserActivity } from "@/lib/security/activity-logger";
import { notifyUserDepositResult } from "@/lib/telegram-bot/user-notify";
import { applyWalletDeltaAtomic } from "@/lib/wallet/atomic";
import { incrementEmailRequestFulfilled } from "@/lib/email-requests";
import { runInBackground, sendAdminMessage } from "@/lib/telegram-bot/api";
import { escapeHtml, formatRupiah } from "@/lib/telegram-bot/format";
import {
  isAcceptedDepositStatus,
  isRejectedDepositStatus,
  isDepositProblematic,
  isDepositPendingQueue,
  isDepositLivePending,
} from "@/lib/mock-data";
import { matchesDepositReasonFilter } from "@/lib/deposit-reason";

export async function GET(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const searchParams = req.nextUrl.searchParams;
    const filterStatus = searchParams.get("status") || "all";
    const filterReason = searchParams.get("reason") || "all";
    const filterCategory = searchParams.get("category") || "all";
    const search = searchParams.get("search")?.toLowerCase().trim() || "";

    // Parallel fetch all profiles, categories, site_config, deposits, credentials presence, and checks
    const [
      { data: profiles },
      { data: categories },
      { data: cfgRow },
      { data: depositsData, error: depError },
      { data: credRows },
      { data: checkRows },
    ] = await Promise.all([
      fetchAllRows((from, to) =>
        supabaseAdmin
          .from("profiles")
          .select("id, name, email, dana_number")
          .order("id", { ascending: true })
          .range(from, to)
      ),
      supabaseAdmin.from("deposit_categories").select("*"),
      supabaseAdmin.from("app_settings").select("value").eq("key", "site_config").maybeSingle(),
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
      fetchAllRows((from, to) =>
        supabaseAdmin
          .from("deposit_credentials")
          .select("deposit_id, password, totp_secret")
          .order("deposit_id", { ascending: true })
          .range(from, to)
      ),
      fetchAllRows((from, to) =>
        supabaseAdmin
          .from("deposit_checks")
          .select("deposit_id, result, detail, source, checked_at")
          .order("checked_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to)
      ),
    ]);

    if (depError) throw depError;

    let cmsFreshPrice = 1500;
    let cmsBebasPrice = 1000;
    if (cfgRow?.value) {
      try {
        const parsedCfg = typeof cfgRow.value === "string" ? JSON.parse(cfgRow.value) : cfgRow.value;
        if (Number(parsedCfg?.price_per_gmail) > 0) cmsFreshPrice = Number(parsedCfg.price_per_gmail);
        if (Number(parsedCfg?.price_bebas) > 0) cmsBebasPrice = Number(parsedCfg.price_bebas);
      } catch {}
    }

    const userMap: Record<string, { name: string; email: string; dana: string }> = {};
    (profiles || []).forEach((p) => {
      userMap[p.id] = {
        name: p.name || p.email?.split("@")[0] || "Pengguna",
        email: p.email || "-",
        dana: p.dana_number || "-",
      };
    });

    const categoryMap: Record<string, any> = {};
    (categories || []).forEach((c) => {
      categoryMap[c.id] = c;
    });

    const credPresenceMap = new Map<string, { hasPassword: boolean; hasTotp: boolean }>();
    (credRows || []).forEach((c: any) => {
      if (!c?.deposit_id) return;
      credPresenceMap.set(String(c.deposit_id), {
        hasPassword: Boolean(typeof c.password === "string" && c.password.trim() && c.password.trim() !== "-"),
        hasTotp: Boolean(typeof c.totp_secret === "string" && c.totp_secret.trim() && c.totp_secret.trim() !== "-"),
      });
    });

    const lastCheckMap = new Map<
      string,
      { result: string | null; detail: string | null; source: string | null; checked_at: string | null }
    >();
    (checkRows || []).forEach((chk: any) => {
      if (!chk?.deposit_id) return;
      const key = String(chk.deposit_id);
      if (!lastCheckMap.has(key)) {
        lastCheckMap.set(key, {
          result: chk.result ?? null,
          detail: chk.detail ?? null,
          source: chk.source ?? null,
          checked_at: chk.checked_at ?? null,
        });
      }
    });

    let items = (depositsData || []).map((d) => {
      const user = userMap[d.user_id] || {
        name: "Pengguna",
        email: "-",
        dana: "-",
      };
      const cat = categoryMap[d.category_id] || {
        label: d.category_id === "good" ? "Gmail Fresh" : "Gmail Lama",
        price: d.amount || (d.category_id === "good" ? cmsFreshPrice : cmsBebasPrice),
      };

      const rawNote = typeof d.note === "string" ? d.note.trim() : "";
      const contactMatch = rawNote.match(/Kontak:\s*([^|]+)/i);
      const resolvedContact =
        (typeof d.contact_info === "string" && d.contact_info.trim()) ||
        (contactMatch ? contactMatch[1].trim() : "") ||
        "-";

      const displayNote =
        rawNote
          .replace(/\|?\s*Password:\s*[^|]+/gi, "")
          .replace(/\|?\s*2FA:\s*[A-Za-z2-7\s-]+/gi, "")
          .replace(/\|?\s*Kontak:\s*[^|]+/gi, "")
          .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
          .trim() || "-";

      const credPresence = credPresenceMap.get(String(d.id));
      const lastCheck = lastCheckMap.get(String(d.id)) || null;
      const hasPassword = Boolean(credPresence?.hasPassword || (d.category_id || "good") === "good");
      const hasTotp = Boolean(credPresence?.hasTotp);

      return {
        id: d.id,
        user_id: d.user_id,
        user_name: user.name,
        user_email: user.email,
        user_dana: user.dana,
        gmail: d.gmail || "-",
        normalized_gmail: d.normalized_gmail || d.gmail || "-",
        has_password: hasPassword,
        has_totp_secret: hasTotp,
        has_totp: hasTotp,
        contact_info: resolvedContact,
        category_id: d.category_id || "good",
        category_label: cat.label,
        status: d.status || "pending",
        check_status: d.check_status || "pending",
        last_check: lastCheck,
        amount: Number(d.amount) || Number(cat.price) || cmsFreshPrice,
        note: displayNote,
        checked_at: lastCheck?.checked_at || null,
        created_at: d.created_at,
      };
    });

    // Stats calculations across all deposits (so KPI cards stay accurate even when filtering!)
    const allDeposits = depositsData || [];

    const stats = {
      total: allDeposits.length,
      accepted: allDeposits.filter((d) => isAcceptedDepositStatus(d.status)).length,
      pending: allDeposits.filter((d) => isDepositPendingQueue(d.status, d.check_status)).length,
      livePending: allDeposits.filter((d) => isDepositLivePending(d.status, d.check_status)).length,
      problematic: allDeposits.filter((d) => isDepositProblematic(d.status, d.check_status)).length,
      rejected: allDeposits.filter((d) => isRejectedDepositStatus(d.status)).length,
      totalAmount: allDeposits
        .filter((d) => isAcceptedDepositStatus(d.status))
        .reduce((sum, d) => sum + (Number(d.amount) || 0), 0),
    };

    // Apply category, status, reason, and search filters in memory
    if (filterCategory !== "all") {
      items = items.filter((it) => (it.category_id || "good") === filterCategory);
    }

    if (filterStatus !== "all") {
      items = items.filter((it) => {
        if (filterStatus === "live_pending") {
          return isDepositLivePending(it.status, it.check_status);
        }
        if (filterStatus === "accepted" || filterStatus === "diterima") {
          return isAcceptedDepositStatus(it.status);
        }
        if (filterStatus === "rejected" || filterStatus === "ditolak") {
          return isRejectedDepositStatus(it.status);
        }
        if (filterStatus === "pending" || filterStatus === "dicek") {
          return isDepositPendingQueue(it.status, it.check_status);
        }
        if (filterStatus === "problematic" || filterStatus === "bermasalah") {
          return isDepositProblematic(it.status, it.check_status);
        }
        return String(it.status || "").toLowerCase().trim() === filterStatus.toLowerCase().trim();
      });
    }

    if (filterReason !== "all") {
      items = items.filter((it) => matchesDepositReasonFilter(it.status, filterReason, it.check_status));
    }

    if (search) {
      items = items.filter(
        (it) =>
          it.gmail.toLowerCase().includes(search) ||
          it.user_name.toLowerCase().includes(search) ||
          it.user_email.toLowerCase().includes(search) ||
          it.user_dana.toLowerCase().includes(search) ||
          it.contact_info.toLowerCase().includes(search) ||
          it.category_label.toLowerCase().includes(search)
      );
    }

    return NextResponse.json(
      {
        success: true,
        deposits: items,
        stats,
        categories: categories || [],
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    console.error("Deposits GET API error:", err);
    return NextResponse.json(
      { success: false, error: "Gagal mengambil data setoran Gmail" },
      { status: 500 }
    );
  }
}

async function updateSingleDepositStatus(params: {
  id: string;
  canonicalStatus: string;
  adminNote: string | undefined;
  auth: AdminAuthResult;
}): Promise<{ ok: boolean; status: number; error?: string }> {
  const { id, canonicalStatus, adminNote, auth } = params;

  const { data: deposit, error: fetchErr } = await supabaseAdmin
    .from("deposits")
    .select("id, user_id, gmail, status, check_status, amount, note, request_id")
    .eq("id", id)
    .maybeSingle();

  if (fetchErr || !deposit) {
    return { ok: false, status: 404, error: "Data setoran Gmail tidak ditemukan" };
  }

  const prevStatus = String(deposit.status || "pending");
  const prevLower = prevStatus.toLowerCase();
  const wasAlreadyAccepted = prevLower === "accepted" || prevLower === "diterima";
  const nowStr = new Date().toISOString();

  if (wasAlreadyAccepted && canonicalStatus !== "accepted") {
    return {
      ok: false,
      status: 400,
      error: "Setoran yang sudah diterima dan dicairkan saldonya tidak dapat diubah kembali.",
    };
  }

  if (
    prevStatus === canonicalStatus &&
    adminNote === undefined &&
    !(canonicalStatus === "pending" && deposit.check_status && deposit.check_status !== "pending")
  ) {
    return { ok: true, status: 200 };
  }

  const updatePayload: any = {
    status: canonicalStatus,
    updated_at: nowStr,
    ...(canonicalStatus === "pending" ? { check_status: "pending" } : {}),
  };
  if (adminNote !== undefined) {
    updatePayload.note = adminNote.trim();
  }

  const { data: updatedRows, error: updErr } = await supabaseAdmin
    .from("deposits")
    .update(updatePayload)
    .eq("id", id)
    .eq("status", prevStatus)
    .select("id");

  if (updErr) throw updErr;
  if (!updatedRows || updatedRows.length === 0) {
    return {
      ok: false,
      status: 409,
      error: "Status setoran sudah berubah oleh permintaan lain.",
    };
  }

  if (canonicalStatus === "accepted" && !wasAlreadyAccepted) {
    const rewardAmount = Number(deposit.amount) || 1500;

    const creditRes = await applyWalletDeltaAtomic({
      userId: String(deposit.user_id),
      balanceDelta: rewardAmount,
      earnedDelta: rewardAmount,
    });

    if (!creditRes.ok) {
      console.error("[ADMIN_DEPOSIT_CREDIT_FAILED]", {
        depositId: id,
        userId: deposit.user_id,
        rewardAmount,
      });
      runInBackground(() =>
        sendAdminMessage(
          `🚨 <b>CRITICAL: Kredit Saldo Setoran Gagal (Konflik Atomik)</b>\n` +
            `• Deposit ID: <code>${escapeHtml(id)}</code>\n` +
            `• User ID: <code>${escapeHtml(String(deposit.user_id || ""))}</code>\n` +
            `• Nominal: <b>${formatRupiah(rewardAmount)}</b>\n` +
            `Setoran sudah berstatus accepted tetapi dompet gagal dikreditkan — cek manual.`
        )
      );
      return {
        ok: false,
        status: 500,
        error: "Setoran diterima tetapi kredit saldo dompet gagal karena konflik bersamaan. Admin telah diberi notifikasi.",
      };
    }

    await supabaseAdmin.from("transactions").insert({
      user_id: deposit.user_id,
      type: "deposit",
      amount: rewardAmount,
      title: "Setoran Gmail Diterima",
      description: `Setoran akun Gmail (${deposit.gmail}) berhasil diverifikasi oleh Admin.`,
      status: "success",
    });

    if (deposit.request_id) {
      await incrementEmailRequestFulfilled(String(deposit.request_id));
    }
  }

  await logAuditEvent({
    event: "DEPOSIT_STATUS_CHANGE",
    severity: "INFO",
    actorId: auth.user?.id,
    actorEmail: auth.user?.email,
    targetId: id,
    ip: auth.clientIp,
    country: auth.country,
    details: {
      gmail: deposit.gmail,
      prevStatus,
      newStatus: canonicalStatus,
      adminNote,
    },
  });

  await logUserActivity({
    event: "DEPOSIT_DECIDED",
    actorId: auth.user?.id || null,
    actorEmail: auth.user?.email || null,
    targetId: id,
    targetType: "deposit",
    ip: auth.clientIp,
    country: auth.country,
    details: {
      deposit_id: id,
      user_id: deposit.user_id || null,
      gmail: deposit.gmail || null,
      prev_status: prevStatus,
      new_status: canonicalStatus,
      amount: Number(deposit.amount) || 0,
    },
  });

  if (canonicalStatus === "accepted" && !wasAlreadyAccepted) {
    notifyUserDepositResult({
      userId: String(deposit.user_id),
      gmail: String(deposit.gmail || ""),
      outcome: "accepted",
      amount: Number(deposit.amount) || 1500,
    });
  } else if (
    canonicalStatus === "rejected" &&
    prevLower !== "ditolak" &&
    prevLower !== "rejected"
  ) {
    notifyUserDepositResult({
      userId: String(deposit.user_id),
      gmail: String(deposit.gmail || ""),
      outcome: "rejected",
      amount: Number(deposit.amount) || 0,
      reason: adminNote?.trim() || undefined,
    });
  }

  return { ok: true, status: 200 };
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const body = await req.json();
    const singleId = body.id ? sanitizeString(body.id, 100) : "";
    const rawIds: string[] = Array.isArray(body.ids)
      ? Array.from(
          new Set<string>(
            (body.ids as unknown[])
              .map((v) => sanitizeString(String(v || ""), 100))
              .filter((s): s is string => Boolean(s))
          )
        ).slice(0, 100)
      : [];
    const newStatus = sanitizeString(body.newStatus, 30).toLowerCase();
    const adminNote = body.adminNote !== undefined ? sanitizeString(body.adminNote, 500) : undefined;

    const STATUS_MAP: Record<string, string> = {
      accepted: "accepted",
      diterima: "accepted",
      rejected: "rejected",
      ditolak: "rejected",
      pending: "pending",
      checking: "checking",
      dicek: "pending",
    };

    const canonicalStatus = STATUS_MAP[newStatus];
    if (!canonicalStatus) {
      return NextResponse.json(
        { success: false, error: "Status baru tidak valid" },
        { status: 400 }
      );
    }

    // Mode Bulk: { ids: [...], newStatus, adminNote }
    if (rawIds.length > 0) {
      let updatedCount = 0;
      let skippedCount = 0;
      const errors: string[] = [];

      // Process sequentially so multiple deposits from the same user credit wallet balances safely
      for (const targetId of rawIds) {
        const res = await updateSingleDepositStatus({
          id: targetId,
          canonicalStatus,
          adminNote,
          auth,
        });
        if (res.ok) {
          updatedCount += 1;
        } else {
          skippedCount += 1;
          if (res.error && errors.length < 3) errors.push(res.error);
        }
      }

      if (updatedCount === 0) {
        return NextResponse.json(
          {
            success: false,
            error: errors[0] || "Tidak ada setoran yang dapat diperbarui.",
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        updatedCount,
        skippedCount,
        message: `${updatedCount} setoran berhasil diubah menjadi ${canonicalStatus}${
          skippedCount > 0 ? ` (${skippedCount} dilewati)` : ""
        }.`,
      });
    }

    if (!singleId || !newStatus) {
      return NextResponse.json(
        { success: false, error: "ID dan Status Baru diperlukan" },
        { status: 400 }
      );
    }

    const singleRes = await updateSingleDepositStatus({
      id: singleId,
      canonicalStatus,
      adminNote,
      auth,
    });

    if (!singleRes.ok) {
      return NextResponse.json(
        { success: false, error: singleRes.error || "Gagal memperbarui setoran" },
        { status: singleRes.status }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Status setoran Gmail berhasil diubah menjadi ${canonicalStatus}`,
    });
  } catch (err: any) {
    console.error("Deposits PATCH API error:", err);
    return NextResponse.json(
      { success: false, error: "Gagal mengubah status setoran Gmail" },
      { status: 500 }
    );
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    let rawId = req.nextUrl.searchParams.get("id") || "";
    if (!rawId) {
      const body = await req.json().catch(() => null);
      if (body && typeof body === "object" && typeof (body as Record<string, unknown>).id === "string") {
        rawId = String((body as Record<string, unknown>).id);
      }
    }

    const id = sanitizeString(rawId, 100).trim();
    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json(
        { success: false, error: "ID setoran tidak valid." },
        { status: 400 }
      );
    }

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from("deposits")
      .select("id, user_id, gmail, status, amount")
      .eq("id", id)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Data setoran Gmail tidak ditemukan." },
        { status: 404 }
      );
    }

    // Delete dependent rows explicitly (in case FKs don't cascade), then delete deposit row
    await supabaseAdmin.from("deposit_credentials").delete().eq("deposit_id", id);
    await supabaseAdmin.from("deposit_checks").delete().eq("deposit_id", id);

    const { error: delErr } = await supabaseAdmin
      .from("deposits")
      .delete()
      .eq("id", id);

    if (delErr) throw delErr;

    await logAuditEvent({
      event: "DEPOSIT_STATUS_CHANGE",
      severity: "WARNING",
      actorId: auth.user?.id,
      actorEmail: auth.user?.email,
      targetId: id,
      ip: auth.clientIp,
      country: auth.country,
      details: {
        action: "DELETE_DEPOSIT",
        gmail: existing.gmail,
        prevStatus: existing.status,
        amount: Number(existing.amount) || 0,
      },
    });

    await logUserActivity({
      event: "DEPOSIT_DECIDED",
      actorId: auth.user?.id || null,
      actorEmail: auth.user?.email || null,
      targetId: id,
      targetType: "deposit",
      ip: auth.clientIp,
      country: auth.country,
      details: {
        action: "DELETE_DEPOSIT",
        deposit_id: id,
        user_id: existing.user_id || null,
        gmail: existing.gmail || null,
        prev_status: existing.status,
        amount: Number(existing.amount) || 0,
      },
    });

    return NextResponse.json(
      {
        success: true,
        deletedId: id,
        gmail: existing.gmail,
        message: `Setoran ${existing.gmail} berhasil dihapus dari database.`,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err: any) {
    console.error("Deposits DELETE API error:", err);
    return NextResponse.json(
      { success: false, error: "Gagal menghapus setoran Gmail dari database." },
      { status: 500 }
    );
  }
}
