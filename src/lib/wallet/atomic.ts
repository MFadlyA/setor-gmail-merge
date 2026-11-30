import { supabaseAdmin } from "@/lib/supabase/admin";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface WalletDeltaParams {
  userId: string;
  balanceDelta: number;
  earnedDelta?: number;
  withdrawnDelta?: number;
}

/**
 * Applies a delta to `public.wallets` atomically without lost-update races.
 * 1. Prefers the database-level `public.credit_wallet_atomic` RPC (`SET balance = balance + delta`).
 * 2. Falls back to a 6-attempt Compare-And-Swap (CAS) retry loop checking all mutated columns
 *    (`balance`, `total_earned`, `total_withdrawn`) if the SQL migration has not yet been applied.
 */
export async function applyWalletDeltaAtomic(
  params: WalletDeltaParams
): Promise<{ ok: boolean; newBalance?: number; usedRpc: boolean }> {
  const balanceDelta = Math.trunc(Number(params.balanceDelta) || 0);
  const earnedDelta = Math.trunc(Number(params.earnedDelta) || 0);
  const withdrawnDelta = Math.trunc(Number(params.withdrawnDelta) || 0);

  if (!params.userId) {
    return { ok: false, usedRpc: false };
  }

  // Path 1: Single-statement PostgreSQL RPC
  const { data: rpcBal, error: rpcErr } = await supabaseAdmin.rpc("credit_wallet_atomic", {
    p_user_id: params.userId,
    p_balance_delta: balanceDelta,
    p_earned_delta: earnedDelta,
    p_withdrawn_delta: withdrawnDelta,
  });

  if (!rpcErr && rpcBal !== null && rpcBal !== undefined && Number.isFinite(Number(rpcBal))) {
    return { ok: true, newBalance: Number(rpcBal), usedRpc: true };
  }

  // Path 2: CAS retry loop (prevents lost updates under concurrent WD/deposit/refund)
  const maxAttempts = 6;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { data: wallet, error: fetchErr } = await supabaseAdmin
      .from("wallets")
      .select("balance, total_earned, total_withdrawn")
      .eq("user_id", params.userId)
      .maybeSingle();

    if (fetchErr || !wallet) {
      return { ok: false, usedRpc: false };
    }

    const prevBalance = Number(wallet.balance) || 0;
    const prevEarned = Number(wallet.total_earned) || 0;
    const prevWithdrawn = Number(wallet.total_withdrawn) || 0;

    const nextBalance = Math.max(0, prevBalance + balanceDelta);
    const nextEarned = Math.max(0, prevEarned + earnedDelta);
    const nextWithdrawn = Math.max(0, prevWithdrawn + withdrawnDelta);

    const { data: updatedRows, error: updateErr } = await supabaseAdmin
      .from("wallets")
      .update({
        balance: nextBalance,
        total_earned: nextEarned,
        total_withdrawn: nextWithdrawn,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", params.userId)
      .eq("balance", prevBalance)
      .eq("total_earned", prevEarned)
      .eq("total_withdrawn", prevWithdrawn)
      .select("balance");

    if (!updateErr && updatedRows && updatedRows.length > 0) {
      return { ok: true, newBalance: Number(updatedRows[0].balance), usedRpc: false };
    }

    if (attempt < maxAttempts) {
      await sleep(35 * attempt + Math.floor(Math.random() * 35));
    }
  }

  return { ok: false, usedRpc: false };
}

/**
 * Sets an explicit target wallet balance using optimistic Compare-And-Swap (`expectedBalance`).
 * Prevents admin manual edits from silently overwriting concurrent withdrawals or deposit credits.
 */
export async function setWalletBalanceAtomicCas(params: {
  userId: string;
  expectedBalance: number;
  targetBalance: number;
}): Promise<{ updated: boolean; conflict: boolean; newBalance?: number; error?: unknown }> {
  const expected = Math.max(0, Math.trunc(Number(params.expectedBalance) || 0));
  const target = Math.max(0, Math.trunc(Number(params.targetBalance) || 0));

  const { data: rpcRows, error: rpcErr } = await supabaseAdmin.rpc(
    "adjust_wallet_balance_atomic",
    {
      p_user_id: params.userId,
      p_expected_balance: expected,
      p_target_balance: target,
    }
  );

  if (!rpcErr && Array.isArray(rpcRows) && rpcRows.length > 0) {
    const first = rpcRows[0] as { updated?: boolean; new_balance?: number | null };
    if (first.updated) {
      return { updated: true, conflict: false, newBalance: Number(first.new_balance ?? target) };
    }
    return { updated: false, conflict: true };
  }

  // Fallback CAS update
  const { data: updatedRows, error: updateErr } = await supabaseAdmin
    .from("wallets")
    .update({
      balance: target,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", params.userId)
    .eq("balance", expected)
    .select("balance");

  if (updateErr) {
    return { updated: false, conflict: false, error: updateErr };
  }

  if (!updatedRows || updatedRows.length === 0) {
    return { updated: false, conflict: true };
  }

  return { updated: true, conflict: false, newBalance: Number(updatedRows[0].balance) };
}
