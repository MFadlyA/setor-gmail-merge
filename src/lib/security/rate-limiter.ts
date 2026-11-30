import { NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

// In-memory token bucket / fixed window for Cloudflare Workers & Node runtime
const rateLimitStore = new Map<string, RateLimitRecord>();
const MAX_RATE_LIMIT_ENTRIES = 5_000;

function pruneRateLimitStore(now: number) {
  if (rateLimitStore.size < MAX_RATE_LIMIT_ENTRIES) return;
  for (const [key, record] of rateLimitStore.entries()) {
    if (record.resetAt <= now) {
      rateLimitStore.delete(key);
    }
  }
  // Hard cap eviction (oldest entries first) against spoofed IP floods
  if (rateLimitStore.size >= MAX_RATE_LIMIT_ENTRIES) {
    const excess = rateLimitStore.size - MAX_RATE_LIMIT_ENTRIES + 500;
    let removed = 0;
    for (const key of rateLimitStore.keys()) {
      rateLimitStore.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export interface RateLimitConfig {
  maxRequests: number; // Maximum requests allowed
  windowMs: number;    // Window duration in milliseconds
}

export const RATE_LIMITS = {
  // Sensitive endpoints like auth check (20 requests per minute)
  AUTH: { maxRequests: 20, windowMs: 60_000 },
  // Mutative actions like PATCH/POST/DELETE (40 requests per minute)
  MUTATION: { maxRequests: 40, windowMs: 60_000 },
  // General admin read endpoints (120 requests per minute)
  API: { maxRequests: 120, windowMs: 60_000 },
};

/**
 * Extracts client IP with Cloudflare protection awareness
 */
export function getClientIp(req: NextRequest): string {
  // Cloudflare CF-Connecting-IP is set by Cloudflare edge and cannot be spoofed by client
  const cfConnectingIp = req.headers.get("cf-connecting-ip");
  if (cfConnectingIp) return cfConnectingIp.trim();

  // True-Client-IP header (Enterprise Cloudflare)
  const trueClientIp = req.headers.get("true-client-ip");
  if (trueClientIp) return trueClientIp.trim();

  // X-Real-IP
  const xRealIp = req.headers.get("x-real-ip");
  if (xRealIp) return xRealIp.trim();

  // Standard X-Forwarded-For
  const xForwardedFor = req.headers.get("x-forwarded-for");
  if (xForwardedFor) {
    const ips = xForwardedFor.split(",").map((ip) => ip.trim());
    if (ips[0]) return ips[0];
  }

  return "127.0.0.1";
}

export function checkRateLimitByKey(
  key: string,
  config: RateLimitConfig
): { success: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  pruneRateLimitStore(now);

  const record = rateLimitStore.get(key);
  if (!record || record.resetAt <= now) {
    rateLimitStore.set(key, { count: 1, resetAt: now + config.windowMs });
    return { success: true, retryAfterSeconds: 0 };
  }

  if (record.count >= config.maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
    return { success: false, retryAfterSeconds };
  }

  record.count += 1;
  return { success: true, retryAfterSeconds: 0 };
}

/**
 * Checks if request exceeds rate limit
 */
export function checkRateLimit(
  req: NextRequest,
  config: RateLimitConfig = RATE_LIMITS.API,
  identifierPrefix: string = "api"
): {
  success: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
} {
  const ip = getClientIp(req);
  const key = `${identifierPrefix}:${ip}`;
  const now = Date.now();
  pruneRateLimitStore(now);

  const record = rateLimitStore.get(key);

  if (!record || record.resetAt <= now) {
    const resetAt = now + config.windowMs;
    rateLimitStore.set(key, { count: 1, resetAt });
    return {
      success: true,
      limit: config.maxRequests,
      remaining: config.maxRequests - 1,
      resetAt,
      retryAfterSeconds: 0,
    };
  }

  if (record.count >= config.maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
    return {
      success: false,
      limit: config.maxRequests,
      remaining: 0,
      resetAt: record.resetAt,
      retryAfterSeconds,
    };
  }

  record.count += 1;
  return {
    success: true,
    limit: config.maxRequests,
    remaining: config.maxRequests - record.count,
    resetAt: record.resetAt,
    retryAfterSeconds: 0,
  };
}

/**
 * Two-layer persistent rate limiter (H-7):
 * - Layer 1: fast in-memory limiter per Worker isolate (blocks obvious bursts at zero DB cost)
 * - Layer 2: shared PostgreSQL fixed-window bucket (`public.rate_limits` via `increment_rate_limit` RPC)
 *   so limits hold across all Cloudflare Worker isolates & PoPs.
 */
export async function checkRateLimitPersistent(
  reqOrKey: NextRequest | string,
  config: RateLimitConfig,
  scope: string
): Promise<{
  success: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}> {
  const rawKey = typeof reqOrKey === "string" ? reqOrKey : getClientIp(reqOrKey);
  const cleanScope = scope.slice(0, 64);
  const cleanKey = rawKey.slice(0, 128);

  // Layer 1: fast in-memory check
  const mem = checkRateLimitByKey(`${cleanScope}:${cleanKey}`, config);
  if (!mem.success) {
    return {
      success: false,
      limit: config.maxRequests,
      remaining: 0,
      retryAfterSeconds: mem.retryAfterSeconds,
    };
  }

  // Layer 2: persistent DB bucket
  const nowMs = Date.now();
  const bucketStartMs = Math.floor(nowMs / config.windowMs) * config.windowMs;
  const bucketResetMs = bucketStartMs + config.windowMs;
  const windowStartIso = new Date(bucketStartMs).toISOString();

  try {
    const { data, error } = await supabaseAdmin.rpc("increment_rate_limit", {
      p_scope: cleanScope,
      p_key: cleanKey,
      p_window_start: windowStartIso,
    });

    if (!error && typeof data === "number") {
      if (data > config.maxRequests) {
        return {
          success: false,
          limit: config.maxRequests,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((bucketResetMs - nowMs) / 1000)),
        };
      }
      return {
        success: true,
        limit: config.maxRequests,
        remaining: Math.max(0, config.maxRequests - data),
        retryAfterSeconds: 0,
      };
    }
  } catch {
    // Graceful fallback to Layer 1 if `rate_limits` migration has not yet been applied
  }

  return {
    success: true,
    limit: config.maxRequests,
    remaining: Math.max(0, config.maxRequests - 1),
    retryAfterSeconds: 0,
  };
}

/**
 * Deletes expired `public.rate_limits` rows older than `olderThanMs` (default 2 hours).
 * Called periodically by the existing cron job (`/api/cron/dana-reconcile`).
 */
export async function pruneExpiredRateLimits(olderThanMs = 2 * 60 * 60_000): Promise<number> {
  try {
    const cutoffIso = new Date(Date.now() - olderThanMs).toISOString();
    const { count, error } = await supabaseAdmin
      .from("rate_limits")
      .delete({ count: "exact" })
      .lt("window_start", cutoffIso);

    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

