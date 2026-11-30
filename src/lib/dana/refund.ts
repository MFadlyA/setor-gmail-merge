import { supabaseAdmin } from "@/lib/supabase/admin";
import { runInBackground, sendAdminMessage } from "@/lib/telegram-bot/api";
import { escapeHtml, formatRupiah } from "@/lib/telegram-bot/format";

export interface AtomicRefundParams {
  withdrawalId: string;
  userId: string;
  amount: number;
  /**
   * Kept for backwards compatibility; all refunds are strictly guarded by the
   * database-level `refund_withdrawal_atomic` RPC and unique ledger index.
   */
  recordLedgerRow?: boolean;
}

/**
 * Refunds a user's wallet balance atomically and idempotently via PostgreSQL RPC
 * `public.refund_withdrawal_atomic` (single DB transaction with partial unique index
 * `idx_transactions_unique_refund_per_wd` + in-place `balance = balance + p_amount`).
 *
 * Fail-closed: if the atomic RPC fails or is unavailable, this function NEVER falls
 * back to a non-atomic SELECT-then-credit loop (which could double-credit under
 * concurrent reject/reconcile calls). Instead it alerts the admin and throws.
 */
export async function atomicRefundWithdrawal(
  params: AtomicRefundParams
): Promise<{ refunded: boolean; usedRpc: boolean }> {
  const cleanAmount = Math.floor(Number(params.amount) || 0);
  if (!params.withdrawalId || !params.userId || cleanAmount <= 0) {
    return { refunded: false, usedRpc: false };
  }

  const { data: rpcResult, error: rpcErr } = await supabaseAdmin.rpc(
    "refund_withdrawal_atomic",
    {
      p_withdrawal_id: params.withdrawalId,
      p_user_id: params.userId,
      p_amount: cleanAmount,
      p_description: "Refund penarikan",
    }
  );

  if (!rpcErr && typeof rpcResult === "boolean") {
    return { refunded: rpcResult, usedRpc: true };
  }

  const errCode = rpcErr?.code || "UNKNOWN";
  const errMsg = rpcErr?.message || "Unexpected non-boolean RPC result";

  console.error("[DANA_ATOMIC_REFUND_FAILED]", {
    withdrawalId: params.withdrawalId,
    userId: params.userId,
    amount: cleanAmount,
    code: errCode,
    message: errMsg,
  });

  runInBackground(() =>
    sendAdminMessage(
      `🚨 <b>CRITICAL: Refund Atomik Gagal (Fail-Closed)</b>\n` +
        `• WD ID: <code>${escapeHtml(params.withdrawalId)}</code>\n` +
        `• User ID: <code>${escapeHtml(params.userId)}</code>\n` +
        `• Nominal: <b>${formatRupiah(cleanAmount)}</b>\n` +
        `• Error: <code>${escapeHtml(errCode)}</code> — ${escapeHtml(errMsg.slice(0, 220))}\n\n` +
        `Saldo TIDAK dikreditkan ulang demi mencegah double-refund. Periksa status WD &amp; RPC <code>refund_withdrawal_atomic</code>.`
    )
  );

  throw new Error(
    "Pengembalian saldo gagal diproses secara atomik. Admin telah diberi notifikasi untuk verifikasi manual."
  );
}
