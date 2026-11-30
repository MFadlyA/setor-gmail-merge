import { supabaseAdmin } from "@/lib/supabase/admin";

export type EmailRequestStatus = "active" | "fulfilled" | "closed";
export type EmailRequestCategoryId = "good" | "bebas";

export interface EmailRequestRecord {
  id: string;
  category_id: EmailRequestCategoryId;
  quantity: number;
  fulfilled_count: number;
  price_per_account: number;
  status: EmailRequestStatus;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicActiveEmailRequest {
  id: string;
  category_id: EmailRequestCategoryId;
  category_label: string;
  quantity: number;
  fulfilled_count: number;
  remaining: number;
  price_per_account: number;
  note: string | null;
  created_at: string;
}

export function getEmailRequestCategoryLabel(categoryId: string): string {
  return categoryId === "bebas" ? "Gmail Lama" : "Gmail Fresh";
}

export function isMissingEmailRequestsTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = String(error.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("email_requests") && (msg.includes("does not exist") || msg.includes("schema cache"))
  );
}

/**
 * Fetches currently active email requests with positive remaining quota.
 * Gracefully returns [] if the `email_requests` migration has not yet been applied.
 */
export async function fetchActiveEmailRequests(): Promise<PublicActiveEmailRequest[]> {
  try {
    const { data, error } = await supabaseAdmin
      .from("email_requests")
      .select("id, category_id, quantity, fulfilled_count, price_per_account, status, note, created_at")
      .eq("status", "active")
      .order("created_at", { ascending: false });

    if (error) {
      if (!isMissingEmailRequestsTableError(error)) {
        console.warn("[EMAIL_REQUESTS_FETCH_ERR]", error.message);
      }
      return [];
    }

    return (data || [])
      .map((row: any): PublicActiveEmailRequest => {
        const categoryId: EmailRequestCategoryId = row.category_id === "bebas" ? "bebas" : "good";
        const quantity = Math.max(0, Number(row.quantity) || 0);
        const fulfilled = Math.max(0, Number(row.fulfilled_count) || 0);
        const remaining = Math.max(0, quantity - fulfilled);
        return {
          id: String(row.id),
          category_id: categoryId,
          category_label: getEmailRequestCategoryLabel(categoryId),
          quantity,
          fulfilled_count: fulfilled,
          remaining,
          price_per_account: Number(row.price_per_account) || 1500,
          note: typeof row.note === "string" && row.note.trim() ? row.note.trim() : null,
          created_at: String(row.created_at || ""),
        };
      })
      .filter((r) => r.remaining > 0);
  } catch {
    return [];
  }
}

/**
 * Finds the active email request for a specific category with remaining quota > 0.
 */
export async function findActiveEmailRequestForCategory(
  categoryId: EmailRequestCategoryId
): Promise<PublicActiveEmailRequest | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from("email_requests")
      .select("id, category_id, quantity, fulfilled_count, price_per_account, status, note, created_at")
      .eq("category_id", categoryId)
      .eq("status", "active")
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    const quantity = Math.max(0, Number(data.quantity) || 0);
    const fulfilled = Math.max(0, Number(data.fulfilled_count) || 0);
    const remaining = Math.max(0, quantity - fulfilled);
    if (remaining <= 0) return null;

    return {
      id: String(data.id),
      category_id: categoryId,
      category_label: getEmailRequestCategoryLabel(categoryId),
      quantity,
      fulfilled_count: fulfilled,
      remaining,
      price_per_account: Number(data.price_per_account) || 1500,
      note: typeof data.note === "string" && data.note.trim() ? data.note.trim() : null,
      created_at: String(data.created_at || ""),
    };
  } catch {
    return null;
  }
}

/**
 * Atomically increments `fulfilled_count` for a deposit's linked email request
 * and auto-transitions status to `'fulfilled'` once `fulfilled_count >= quantity`.
 */
export async function incrementEmailRequestFulfilled(
  requestId: string | null | undefined
): Promise<{ ok: boolean; fulfilledCount?: number; status?: string }> {
  const cleanId = typeof requestId === "string" ? requestId.trim() : "";
  if (!cleanId) return { ok: true };

  try {
    const { data, error } = await supabaseAdmin.rpc("increment_email_request_fulfilled", {
      p_request_id: cleanId,
    });

    if (!error) {
      const row = Array.isArray(data) ? data[0] : data;
      return {
        ok: true,
        fulfilledCount: row ? Number(row.fulfilled_count) : undefined,
        status: row ? String(row.status) : undefined,
      };
    }

    // Fallback CAS loop if RPC function is unavailable
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: current, error: fetchErr } = await supabaseAdmin
        .from("email_requests")
        .select("id, quantity, fulfilled_count, status")
        .eq("id", cleanId)
        .maybeSingle();

      if (fetchErr || !current) return { ok: false };

      const prevCount = Math.max(0, Number(current.fulfilled_count) || 0);
      const nextCount = prevCount + 1;
      const qty = Math.max(1, Number(current.quantity) || 1);
      const nextStatus =
        current.status === "active" && nextCount >= qty ? "fulfilled" : current.status;

      const { data: updated } = await supabaseAdmin
        .from("email_requests")
        .update({
          fulfilled_count: nextCount,
          status: nextStatus,
          updated_at: new Date().toISOString(),
        })
        .eq("id", cleanId)
        .eq("fulfilled_count", prevCount)
        .select("id, fulfilled_count, status");

      if (updated && updated.length > 0) {
        return {
          ok: true,
          fulfilledCount: Number(updated[0].fulfilled_count),
          status: String(updated[0].status),
        };
      }
    }

    return { ok: false };
  } catch (err) {
    console.error("[EMAIL_REQUEST_INCREMENT_ERR]", err);
    return { ok: false };
  }
}
