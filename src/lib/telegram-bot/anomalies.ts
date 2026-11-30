import crypto from "crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { decryptCredential } from "@/lib/security/credential-crypto";
import { logAuditEvent } from "@/lib/security/audit-logger";
import { AUTO_DISBURSE_MAX_AMOUNT } from "@/lib/dana/disbursement";
import { type InlineKeyboardMarkup, runInBackground, sendAdminMessage } from "./api";
import { escapeHtml, formatRupiah, maskPhone, wibDayRange } from "./format";
import { SITE_BASE_URL } from "./public";
import { loadSiteConfigForBot } from "./site-config";
import type { BotState } from "./state";

const ANOMALY_SCAN_INTERVAL_MS = 15 * 60_000; // Every 15 minutes
const ANOMALY_COOLDOWN_MS = 12 * 60 * 60_000; // Re-alert at most once per 12 hours per fingerprint

// In-memory sliding tracker for admin login failures per IP (10-minute window)
const adminLoginFailures = new Map<
  string,
  { timestamps: number[]; lastAlertAt: number }
>();

function shortSha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex").slice(0, 16);
}

function maskContact(raw: string): string {
  const s = raw.trim();
  if (s.length <= 5) return `${s.slice(0, 2)}***`;
  return `${s.slice(0, 3)}***${s.slice(-2)}`;
}

export function buildAnomalyMessage(params: {
  title: string;
  whatHappened: string;
  evidenceLines: string[];
  recommendation: string;
  dashboardPath: string;
}): { html: string; markup: InlineKeyboardMarkup } {
  const url = `${SITE_BASE_URL}${params.dashboardPath}`;
  const html = [
    `🚨 <b>Anomali Terdeteksi: ${escapeHtml(params.title)}</b>`,
    ``,
    `<b>Apa yang terjadi:</b>`,
    escapeHtml(params.whatHappened),
    ``,
    `<b>Bukti singkat:</b>`,
    ...params.evidenceLines.map((line) => `• ${line}`),
    ``,
    `<b>Tindakan disarankan:</b>`,
    escapeHtml(params.recommendation),
  ].join("\n");

  return {
    html,
    markup: {
      inline_keyboard: [[{ text: "🔎 Buka Dashboard Admin", url }]],
    },
  };
}

export function trackAndAlertAdminLoginFailure(ip: string): void {
  const cleanIp = (ip || "unknown").trim();
  const now = Date.now();
  const windowCutoff = now - 10 * 60_000;

  // Prune map if large
  if (adminLoginFailures.size > 500) {
    for (const [k, rec] of adminLoginFailures.entries()) {
      const kept = rec.timestamps.filter((t) => t > windowCutoff);
      if (kept.length === 0 && now - rec.lastAlertAt > 30 * 60_000) {
        adminLoginFailures.delete(k);
      }
    }
  }

  const entry = adminLoginFailures.get(cleanIp) || { timestamps: [], lastAlertAt: 0 };
  entry.timestamps = entry.timestamps.filter((t) => t > windowCutoff);
  entry.timestamps.push(now);
  adminLoginFailures.set(cleanIp, entry);

  if (entry.timestamps.length >= 5 && now - entry.lastAlertAt > 30 * 60_000) {
    entry.lastAlertAt = now;
    const failCount = entry.timestamps.length;

    runInBackground(async () => {
      await logAuditEvent({
        event: "ANOMALY_DETECTED",
        severity: "INFO",
        ip: cleanIp,
        details: {
          rule: "ADMIN_LOGIN_BRUTE_FORCE",
          failedCount10m: failCount,
        },
      });

      const msg = buildAnomalyMessage({
        title: "Percobaan Login Admin Berulang",
        whatHappened: "Satu alamat IP gagal autentikasi admin ≥5 kali dalam 10 menit.",
        evidenceLines: [
          `IP sumber: <code>${escapeHtml(cleanIp)}</code>`,
          `Gagal dalam 10 menit: <b>${failCount}x</b>`,
        ],
        recommendation:
          "Periksa halaman Audit Log untuk melihat detail percobaan dan pertimbangkan blokir IP di Cloudflare WAF bila mencurigakan.",
        dashboardPath: "/admin/audit-logs",
      });

      await sendAdminMessage(msg.html, msg.markup);
    });
  }
}

export function notifyHighValueNewDanaAnomaly(params: {
  userId: string;
  userEmail?: string | null;
  withdrawalId: string;
  phoneNumber: string;
  amount: number;
}): void {
  runInBackground(async () => {
    await logAuditEvent({
      event: "ANOMALY_DETECTED",
      severity: "INFO",
      actorId: params.userId,
      actorEmail: params.userEmail || null,
      targetId: params.withdrawalId,
      ip: "server",
      details: {
        rule: "NEW_DANA_HIGH_WD",
        amount: params.amount,
      },
    });

    const msg = buildAnomalyMessage({
      title: "WD Besar ke Nomor DANA Baru",
      whatHappened:
        "User mengajukan penarikan di atas Rp100.000 ke nomor DANA yang belum pernah dipakai sebelumnya oleh akun ini.",
      evidenceLines: [
        `ID WD: #<code>${escapeHtml(params.withdrawalId.slice(0, 8))}</code>`,
        `Nominal: <b>${formatRupiah(params.amount)}</b>`,
        `Tujuan DANA: <code>${escapeHtml(maskPhone(params.phoneNumber))}</code>`,
        `User: <code>${escapeHtml(params.userEmail || params.userId.slice(0, 8))}</code>`,
      ],
      recommendation:
        "Verifikasi riwayat setoran user terlebih dahulu sebelum menyetujui (ACC) penarikan ini.",
      dashboardPath: "/admin/transactions",
    });

    await sendAdminMessage(msg.html, msg.markup);
  });
}

async function countAuditEventInRange(
  events: string[],
  startIso: string,
  endIso: string
): Promise<number> {
  try {
    const { count, error } = await supabaseAdmin
      .from("audit_logs")
      .select("id", { count: "exact", head: true })
      .in("event", events)
      .gte("created_at", startIso)
      .lt("created_at", endIso);

    return error ? 0 : count ?? 0;
  } catch {
    return 0;
  }
}

export async function buildSecurityScanSummaryLines(range: {
  startIso: string;
  endIso: string;
}): Promise<string[]> {
  const [err5xxCount, scanProbeCount, authFailCount, rateLimitCount] = await Promise.all([
    countAuditEventInRange(["SERVER_ERROR_5XX"], range.startIso, range.endIso),
    countAuditEventInRange(["SCAN_PROBE_BLOCKED"], range.startIso, range.endIso),
    countAuditEventInRange(
      ["AUTH_FAILED", "UNAUTHORIZED_ACCESS_ATTEMPT"],
      range.startIso,
      range.endIso
    ),
    countAuditEventInRange(["RATE_LIMIT_EXCEEDED"], range.startIso, range.endIso),
  ]);

  return [
    ``,
    `🛡️ <b>Keamanan &amp; Scan:</b>`,
    `• Error 5xx tercatat: <b>${err5xxCount}</b>`,
    `• Probe scan (.env/.git/wp): <b>${scanProbeCount}</b> diblokir`,
    `• Gagal auth / akses ditolak: <b>${authFailCount}</b>`,
    `• Rate limit terpicu: <b>${rateLimitCount}</b>`,
  ];
}

interface DetectedAnomalyItem {
  fingerprint: string;
  title: string;
  whatHappened: string;
  evidenceLines: string[];
  recommendation: string;
  dashboardPath: string;
}

async function collectCurrentAnomalies(nowMs: number): Promise<DetectedAnomalyItem[]> {
  const findings: DetectedAnomalyItem[] = [];
  const sevenDaysAgoIso = new Date(nowMs - 7 * 86_400_000).toISOString();
  const oneHourAgoIso = new Date(nowMs - 60 * 60_000).toISOString();
  const thirtyMinAgoIso = new Date(nowMs - 30 * 60_000).toISOString();
  const tenMinAgoIso = new Date(nowMs - 10 * 60_000).toISOString();

  const [{ config }, recentDepsRes, stuckWdRes, recentAuthLogsRes] = await Promise.all([
    loadSiteConfigForBot(),
    supabaseAdmin
      .from("deposits")
      .select("id, user_id, normalized_gmail, category_id, contact_info, created_at")
      .gte("created_at", sevenDaysAgoIso)
      .order("created_at", { ascending: false })
      .limit(2000),
    supabaseAdmin
      .from("withdrawals")
      .select("id, amount, dana_response_code, dana_reference_no, created_at")
      .eq("status", "processing")
      .is("dana_reference_no", null)
      .lte("created_at", thirtyMinAgoIso)
      .order("created_at", { ascending: true })
      .limit(25),
    (async () => {
      try {
        return await supabaseAdmin
          .from("audit_logs")
          .select("ip")
          .in("event", ["AUTH_FAILED", "UNAUTHORIZED_ACCESS_ATTEMPT"])
          .gte("created_at", tenMinAgoIso)
          .limit(500);
      } catch {
        return { data: null, error: true };
      }
    })(),
  ]);

  const defaultPassLower = String(config.default_password || "")
    .trim()
    .toLowerCase();

  // Analyze recent deposits (Password reuse, Contact reuse, TOTP reuse, >5 accounts/hour)
  if (!recentDepsRes.error && recentDepsRes.data) {
    const credMap = new Map<string, { password: string | null; totp_secret: string | null }>();
    const depositIds = recentDepsRes.data
      .map((d) => String(d.id || ""))
      .filter((id) => Boolean(id));

    if (depositIds.length > 0) {
      const idChunks: string[][] = [];
      for (let i = 0; i < depositIds.length; i += 200) {
        idChunks.push(depositIds.slice(i, i + 200));
      }

      const credResults = await Promise.all(
        idChunks.map((chunk) =>
          supabaseAdmin
            .from("deposit_credentials")
            .select("deposit_id, password, totp_secret")
            .in("deposit_id", chunk)
        )
      );

      let decryptWarnLogged = false;
      const safeDecryptForScan = (raw: unknown): string | null => {
        if (typeof raw !== "string" || !raw.trim()) return null;
        try {
          return decryptCredential(raw.trim());
        } catch (decErr) {
          if (!decryptWarnLogged) {
            decryptWarnLogged = true;
            console.warn(
              "[ANOMALY_SCAN_DECRYPT_WARN]",
              decErr instanceof Error ? decErr.message : String(decErr)
            );
          }
          return null;
        }
      };

      for (const res of credResults) {
        if (res.error || !res.data) continue;
        for (const c of res.data) {
          if (!c?.deposit_id) continue;
          credMap.set(String(c.deposit_id), {
            password: safeDecryptForScan(c.password),
            totp_secret: safeDecryptForScan(c.totp_secret),
          });
        }
      }
    }

    const pwdGroups = new Map<string, Set<string>>();
    const totpGroups = new Map<string, Set<string>>();
    const contactUsers = new Map<string, { raw: string; users: Set<string>; gmails: Set<string> }>();
    const hourlyUserCounts = new Map<string, number>();
    const oneHourCutoffMs = Date.parse(oneHourAgoIso);

    for (const d of recentDepsRes.data) {
      const cred = credMap.get(String(d.id || ""));
      const normGmail = String(d.normalized_gmail || "").toLowerCase().trim();
      const userId = String(d.user_id || "");
      const cat = String(d.category_id || "good").toLowerCase();

      // 1. Custom password shared across >= 3 distinct Gmail accounts (never store raw password in findings!)
      const rawPass = typeof cred?.password === "string" ? cred.password.trim() : "";
      if (
        rawPass &&
        normGmail &&
        !(cat === "good" && defaultPassLower && rawPass.toLowerCase() === defaultPassLower)
      ) {
        const pwdDigest = shortSha256(`pwd:${rawPass}`);
        const set = pwdGroups.get(pwdDigest) || new Set<string>();
        set.add(normGmail);
        pwdGroups.set(pwdDigest, set);
      }

      // 2. Same contact_info across >= 3 distinct user accounts
      const rawContact = typeof d.contact_info === "string" ? d.contact_info.trim() : "";
      if (rawContact && userId) {
        const normContact = rawContact.toLowerCase().replace(/\s+/g, "");
        const rec = contactUsers.get(normContact) || {
          raw: rawContact,
          users: new Set<string>(),
          gmails: new Set<string>(),
        };
        rec.users.add(userId);
        if (normGmail) rec.gmails.add(normGmail);
        contactUsers.set(normContact, rec);
      }

      // 3. Same TOTP secret across >= 2 distinct Gmail accounts (never store raw secret!)
      const rawTotp =
        typeof cred?.totp_secret === "string"
          ? cred.totp_secret.replace(/\s+/g, "").toUpperCase()
          : "";
      if (rawTotp && normGmail) {
        const totpDigest = shortSha256(`totp:${rawTotp}`);
        const set = totpGroups.get(totpDigest) || new Set<string>();
        set.add(normGmail);
        totpGroups.set(totpDigest, set);
      }

      // 4. Single user > 5 deposits in the last 1 hour
      const createdMs = Date.parse(String(d.created_at || ""));
      if (userId && Number.isFinite(createdMs) && createdMs >= oneHourCutoffMs) {
        hourlyUserCounts.set(userId, (hourlyUserCounts.get(userId) || 0) + 1);
      }
    }

    for (const [pwdHash, gmails] of pwdGroups.entries()) {
      if (gmails.size >= 3) {
        findings.push({
          fingerprint: shortSha256(`anom:pwd:${pwdHash}`),
          title: "Password Sama di Beberapa Akun Gmail",
          whatHappened: `Satu password non-default yang sama digunakan pada ${gmails.size} akun Gmail berbeda (7 hari terakhir).`,
          evidenceLines: [
            `Pola: password identik di <b>${gmails.size} akun Gmail</b> (nilai sandi disembunyikan)`,
            `Contoh akun: <code>${escapeHtml(Array.from(gmails)[0])}</code>`,
          ],
          recommendation:
            "Tinjau keaslian akun pada menu Setoran sebelum menyetujui pencairan saldo.",
          dashboardPath: "/admin/deposits",
        });
      }
    }

    for (const [normContact, info] of contactUsers.entries()) {
      if (info.users.size >= 3) {
        findings.push({
          fingerprint: shortSha256(`anom:contact:${normContact}`),
          title: "Kontak Sama di Banyak Akun User",
          whatHappened: `Satu kontak yang sama dipakai pada ${info.users.size} akun user berbeda.`,
          evidenceLines: [
            `Kontak ter-masking: <code>${escapeHtml(maskContact(info.raw))}</code>`,
            `Dipakai oleh: <b>${info.users.size} user</b> (${info.gmails.size} Gmail)`,
          ],
          recommendation:
            "Periksa indikasi multi-akun/farming pada menu Kelola Pengguna & Setoran.",
          dashboardPath: "/admin/users",
        });
      }
    }

    for (const [totpHash, gmails] of totpGroups.entries()) {
      if (gmails.size >= 2) {
        findings.push({
          fingerprint: shortSha256(`anom:totp:${totpHash}`),
          title: "Secret 2FA Sama di Beberapa Akun Gmail",
          whatHappened: `Secret TOTP 2FA yang sama terdeteksi pada ${gmails.size} akun Gmail berbeda.`,
          evidenceLines: [
            `Pola: secret 2FA identik di <b>${gmails.size} akun Gmail</b> (secret disembunyikan)`,
            `Contoh akun: <code>${escapeHtml(Array.from(gmails)[0])}</code>`,
          ],
          recommendation:
            "Secret 2FA Google seharusnya unik per akun. Cek validitas kode 2FA akun tersebut sebelum diterima.",
          dashboardPath: "/admin/deposits",
        });
      }
    }

    for (const [userId, count1h] of hourlyUserCounts.entries()) {
      if (count1h > 5) {
        const hourBucket = Math.floor(nowMs / (60 * 60_000));
        findings.push({
          fingerprint: shortSha256(`anom:burst:${userId}:${hourBucket}`),
          title: "Volume Setor Tinggi dalam 1 Jam",
          whatHappened: `Satu user menyetor ${count1h} akun Gmail dalam 60 menit terakhir.`,
          evidenceLines: [
            `UID User: <code>${escapeHtml(userId.slice(0, 8))}</code>`,
            `Jumlah setor (1 jam): <b>${count1h} akun</b>`,
          ],
          recommendation:
            "Pastikan akun dibuat manual sesuai rules Fresh sebelum menyetujui batch ini.",
          dashboardPath: "/admin/deposits",
        });
      }
    }
  }

  // 5. WD `diproses` > 30 minutes without `dana_reference_no`
  if (!stuckWdRes.error && stuckWdRes.data && stuckWdRes.data.length > 0) {
    // Filter specifically stuck auto-disburse / MDA / uncertain WDs, plus note any long-waiting >10k WDs
    const stuckReconcile = stuckWdRes.data.filter(
      (w) =>
        Number(w.amount) <= AUTO_DISBURSE_MAX_AMOUNT ||
        (w.dana_response_code && w.dana_response_code !== "WAIT_ADMIN_APPROVAL")
    );

    if (stuckReconcile.length > 0) {
      const firstId = String(stuckReconcile[0].id);
      findings.push({
        fingerprint: shortSha256(`anom:wdstuck:${firstId}`),
        title: "WD Menggantung >30 Menit Tanpa Ref DANA",
        whatHappened: `${stuckReconcile.length} penarikan berstatus diproses lebih dari 30 menit belum memiliki nomor referensi DANA.`,
        evidenceLines: stuckReconcile.slice(0, 3).map(
          (w) =>
            `#<code>${escapeHtml(String(w.id).slice(0, 8))}</code> • ${formatRupiah(
              Number(w.amount) || 0
            )} (${escapeHtml(String(w.dana_response_code || "TANPA_KODE"))})`
        ),
        recommendation:
          "Gunakan fitur Rekonsiliasi DANA atau periksa saldo MDA di Dashboard Transaksi.",
        dashboardPath: "/admin/transactions",
      });
    }
  }

  // 6. Failed admin login >= 5 times in 10 minutes from same IP (DB audit_logs check)
  if (!recentAuthLogsRes.error && recentAuthLogsRes.data) {
    const ipCounts = new Map<string, number>();
    for (const row of recentAuthLogsRes.data) {
      const ip = String(row.ip || "").trim();
      if (!ip) continue;
      ipCounts.set(ip, (ipCounts.get(ip) || 0) + 1);
    }

    for (const [ip, cnt] of ipCounts.entries()) {
      if (cnt >= 5) {
        const bucket = Math.floor(nowMs / (30 * 60_000));
        findings.push({
          fingerprint: shortSha256(`anom:authfail:${ip}:${bucket}`),
          title: "Gagal Autentikasi Berulang dari Satu IP",
          whatHappened: `Tercatat ${cnt} kegagalan autentikasi dalam 10 menit terakhir dari satu alamat IP.`,
          evidenceLines: [
            `IP sumber: <code>${escapeHtml(ip)}</code>`,
            `Jumlah gagal (10m): <b>${cnt}x</b>`,
          ],
          recommendation: "Tinjau Audit Log untuk memastikan bukan serangan brute-force.",
          dashboardPath: "/admin/audit-logs",
        });
      }
    }
  }

  return findings;
}

export async function runPeriodicAnomalyScan(
  state: BotState,
  nowMs: number
): Promise<void> {
  const lastScanMs = state.last_anomaly_scan_at ? Date.parse(state.last_anomaly_scan_at) : NaN;
  if (Number.isFinite(lastScanMs) && nowMs - lastScanMs < ANOMALY_SCAN_INTERVAL_MS) {
    return;
  }

  const nowIso = new Date(nowMs).toISOString();
  state.last_anomaly_scan_at = nowIso;

  const sentMap: Record<string, string> = { ...(state.anomaly_sent_map || {}) };
  for (const [fp, iso] of Object.entries(sentMap)) {
    const t = Date.parse(iso);
    if (!Number.isFinite(t) || nowMs - t > ANOMALY_COOLDOWN_MS) {
      delete sentMap[fp];
    }
  }

  const findings = await collectCurrentAnomalies(nowMs);
  for (const item of findings) {
    if (sentMap[item.fingerprint]) continue;
    const formatted = buildAnomalyMessage({
      title: item.title,
      whatHappened: item.whatHappened,
      evidenceLines: item.evidenceLines,
      recommendation: item.recommendation,
      dashboardPath: item.dashboardPath,
    });
    const delivered = await sendAdminMessage(formatted.html, formatted.markup);
    if (delivered) {
      sentMap[item.fingerprint] = nowIso;
    }
  }

  state.anomaly_sent_map = sentMap;
}

export async function buildOnDemandAnomalyReport(): Promise<{
  html: string;
  markup: InlineKeyboardMarkup;
}> {
  const nowMs = Date.now();
  const today = wibDayRange(0);
  const [findings, scanLines] = await Promise.all([
    collectCurrentAnomalies(nowMs),
    buildSecurityScanSummaryLines({ startIso: today.startIso, endIso: today.endIso }),
  ]);

  const lines: string[] = [`🔍 <b>Pemeriksaan Anomali &amp; Keamanan (${escapeHtml(today.label)})</b>`];

  if (findings.length === 0) {
    lines.push(``, `✅ Tidak ditemukan pola anomali aktif saat ini.`);
  } else {
    lines.push(``, `⚠️ <b>Ditemukan ${findings.length} pola anomali aktif:</b>`);
    for (const f of findings.slice(0, 6)) {
      lines.push(``, `• <b>${escapeHtml(f.title)}</b>`, `  ${escapeHtml(f.whatHappened)}`);
      for (const ev of f.evidenceLines) {
        lines.push(`  - ${ev}`);
      }
    }
  }

  lines.push(...scanLines);

  return {
    html: lines.join("\n"),
    markup: {
      inline_keyboard: [[{ text: "🔎 Buka Audit Log Admin", url: `${SITE_BASE_URL}/admin/audit-logs` }]],
    },
  };
}
