import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { parseCmsVideo } from "@/lib/cms-video";
import { DEFAULT_CONFIG, type CmsVersion, SiteConfig } from "@/lib/site-config";
import { requireAdminAuth } from "@/lib/security/auth-guard";
import { sanitizeString, sanitizeNumber, isSafeExternalUrl } from "@/lib/security/sanitize";
import { logAuditEvent } from "@/lib/security/audit-logger";

export const dynamic = "force-dynamic";

const versionPrefix = "CMS versions: ";

function versionIds(description?: string | null): string[] {
  return description?.startsWith(versionPrefix) ? description.slice(versionPrefix.length).split(",").slice(0, 5) : [];
}

function readConfig(value: unknown): SiteConfig {
  return { ...DEFAULT_CONFIG, ...(typeof value === "string" ? JSON.parse(value) : value as Partial<SiteConfig>) };
}

async function readVersions(ids: string[]): Promise<CmsVersion[]> {
  if (!ids.length) return [];
  const { data, error } = await supabaseAdmin.from("audit_logs")
    .select("id, created_at, actor_email, actor_id, details").eq("event", "CMS_VERSION_SNAPSHOT").in("id", ids);
  if (error) throw error;
  return ids.flatMap(id => {
    const row = data?.find(item => item.id === id);
    return row ? [{ id, at: row.created_at, actor: row.actor_email || row.actor_id || "Versi awal",
      changed: row.details.changed, config: row.details.config }] : [];
  });
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const { data, error } = await supabaseAdmin
      .from("app_settings")
      .select("*")
      .eq("key", "site_config")
      .maybeSingle();

    if (error) {
      console.error("[CMS GET DB ERROR]", error);
      return NextResponse.json(
        { success: false, error: "Gagal mengambil konfigurasi CMS dari database." },
        { status: 500 }
      );
    }

    const config = readConfig(data?.value);
    const versions = await readVersions(versionIds(data?.description));

    // Also get categories
    const { data: categories } = await supabaseAdmin
      .from("deposit_categories")
      .select("*")
      .order("id");

    return NextResponse.json({
      success: true,
      config,
      categories: categories || [],
      versions,
      updatedAt: data?.updated_at || null,
    });
  } catch (err: any) {
    console.error("[CMS GET ERROR]", err);
    return NextResponse.json(
      { success: false, error: "Terjadi kesalahan internal saat memuat konfigurasi CMS." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminAuth(req);
  if (!auth.authorized) return auth.response!;

  try {
    const body = await req.json();
    const { config } = body;

    if (!config || typeof config !== "object") {
      return NextResponse.json(
        { success: false, error: "Invalid configuration payload" },
        { status: 400 }
      );
    }

    // SSRF and URL validation (OWASP A10)
    if (config.whatsapp_channel_url && !isSafeExternalUrl(config.whatsapp_channel_url)) {
      return NextResponse.json(
        { success: false, error: "URL Saluran WhatsApp tidak aman atau bukan HTTPS valid" },
        { status: 400 }
      );
    }

    const video = parseCmsVideo(String(config.landing_video_url ?? ""));
    if (!video) return NextResponse.json({ success: false, error: "Gunakan video MP4, WebM, atau tautan YouTube yang valid." }, { status: 400 });

    // Sanitize values (Max 6 digit for numbers = 999,999; Max 300 characters for strings)
    const sanitizedIncoming: Partial<SiteConfig> = {
      price_per_gmail: sanitizeNumber(config.price_per_gmail, 0, 999_999, DEFAULT_CONFIG.price_per_gmail),
      price_bebas: sanitizeNumber(config.price_bebas, 0, 999_999, DEFAULT_CONFIG.price_bebas),
      min_withdrawal: sanitizeNumber(config.min_withdrawal, 1000, 999_999, DEFAULT_CONFIG.min_withdrawal),
      max_withdrawals_per_day: sanitizeNumber(
        config.max_withdrawals_per_day,
        1,
        50,
        DEFAULT_CONFIG.max_withdrawals_per_day
      ),

      // E-Wallet Active & Tax Controls
      is_gopay_active: config.is_gopay_active !== undefined ? Boolean(config.is_gopay_active) : DEFAULT_CONFIG.is_gopay_active,
      tax_gopay_active: config.tax_gopay_active !== undefined ? Boolean(config.tax_gopay_active) : DEFAULT_CONFIG.tax_gopay_active,
      tax_gopay: sanitizeNumber(config.tax_gopay, 0, 999_999, DEFAULT_CONFIG.tax_gopay),

      is_ovo_active: config.is_ovo_active !== undefined ? Boolean(config.is_ovo_active) : DEFAULT_CONFIG.is_ovo_active,
      tax_ovo_active: config.tax_ovo_active !== undefined ? Boolean(config.tax_ovo_active) : DEFAULT_CONFIG.tax_ovo_active,
      tax_ovo: sanitizeNumber(config.tax_ovo, 0, 999_999, DEFAULT_CONFIG.tax_ovo),

      is_dana_active: config.is_dana_active !== undefined ? Boolean(config.is_dana_active) : DEFAULT_CONFIG.is_dana_active,
      tax_dana_active: config.tax_dana_active !== undefined ? Boolean(config.tax_dana_active) : DEFAULT_CONFIG.tax_dana_active,
      tax_dana: sanitizeNumber(config.tax_dana, 0, 999_999, DEFAULT_CONFIG.tax_dana),

      is_shopeepay_active: config.is_shopeepay_active !== undefined ? Boolean(config.is_shopeepay_active) : DEFAULT_CONFIG.is_shopeepay_active,
      tax_shopeepay_active: config.tax_shopeepay_active !== undefined ? Boolean(config.tax_shopeepay_active) : DEFAULT_CONFIG.tax_shopeepay_active,
      tax_shopeepay: sanitizeNumber(config.tax_shopeepay, 0, 999_999, DEFAULT_CONFIG.tax_shopeepay),
      default_password: sanitizeString(config.default_password, 300) || DEFAULT_CONFIG.default_password,
      rule_status: sanitizeString(config.rule_status, 300) || DEFAULT_CONFIG.rule_status,
      rule_nama: sanitizeString(config.rule_nama, 300) || DEFAULT_CONFIG.rule_nama,
      rule_usia: sanitizeString(config.rule_usia, 300) || DEFAULT_CONFIG.rule_usia,
      rule_keamanan: sanitizeString(config.rule_keamanan, 300) || DEFAULT_CONFIG.rule_keamanan,
      rules_detail_text: Array.isArray(config.rules_detail_text)
        ? config.rules_detail_text.map((t: any) => sanitizeString(t, 300))
        : DEFAULT_CONFIG.rules_detail_text,
      hero_headline_1: sanitizeString(config.hero_headline_1, 300) || DEFAULT_CONFIG.hero_headline_1,
      hero_headline_2: sanitizeString(config.hero_headline_2, 300) || DEFAULT_CONFIG.hero_headline_2,
      hero_headline_3: sanitizeString(config.hero_headline_3, 300) || DEFAULT_CONFIG.hero_headline_3,
      hero_subheadline: sanitizeString(config.hero_subheadline, 300) || DEFAULT_CONFIG.hero_subheadline,
      platform_badge: sanitizeString(config.platform_badge, 300) || DEFAULT_CONFIG.platform_badge,
      badge_status_text: sanitizeString(config.badge_status_text, 300) || DEFAULT_CONFIG.badge_status_text,
      badge_status_active: Boolean(config.badge_status_active),
      landing_video_url: video.src,
      marquee_text: sanitizeString(config.marquee_text, 300) || DEFAULT_CONFIG.marquee_text,
      whatsapp_channel_url: sanitizeString(config.whatsapp_channel_url, 300) || DEFAULT_CONFIG.whatsapp_channel_url,
      telegram_admin_username: sanitizeString(config.telegram_admin_username, 300).replace("@", "") || DEFAULT_CONFIG.telegram_admin_username,
      is_setor_active: Boolean(config.is_setor_active),
      is_checker_active: Boolean(config.is_checker_active),
      is_withdrawal_active: Boolean(config.is_withdrawal_active),
      is_maintenance_mode: Boolean(config.is_maintenance_mode),
      maintenance_message: sanitizeString(config.maintenance_message, 300) || DEFAULT_CONFIG.maintenance_message,
      credential_retention_days_rejected: sanitizeNumber(
        config.credential_retention_days_rejected,
        1,
        3650,
        DEFAULT_CONFIG.credential_retention_days_rejected
      ),
      credential_retention_days_accepted: sanitizeNumber(
        config.credential_retention_days_accepted,
        1,
        3650,
        DEFAULT_CONFIG.credential_retention_days_accepted
      ),
      credential_purge_accepted_enabled: Boolean(config.credential_purge_accepted_enabled),
    };

    // Merge incoming config with default to ensure complete structure
    const fullConfig: SiteConfig = {
      ...DEFAULT_CONFIG,
      ...sanitizedIncoming,
    };

    const { data: current, error: readError } = await supabaseAdmin.from("app_settings")
      .select("value, description, updated_at").eq("key", "site_config").maybeSingle();
    if (readError) throw readError;
    const conflict = () => NextResponse.json({ success: false, error: "Versi CMS telah berubah. Muat ulang sebelum menyimpan." }, { status: 409 });
    if (body.updatedAt !== undefined && body.updatedAt !== (current?.updated_at ?? null)) return conflict();
    const previous = readConfig(current?.value);
    const changed = (Object.keys(DEFAULT_CONFIG) as (keyof SiteConfig)[])
      .filter(key => JSON.stringify(previous[key]) !== JSON.stringify(fullConfig[key]));
    const ids = versionIds(current?.description);
    const updatedAt = new Date().toISOString();
    const snapshotId = crypto.randomUUID();
    const snapshots = [{
      id: snapshotId, event: "CMS_VERSION_SNAPSHOT", created_at: updatedAt,
      actor_id: auth.user?.id ?? null, actor_email: auth.user?.email ?? null,
      details: { config: fullConfig, changed },
    }];
    if (!ids.length && current) {
      const id = crypto.randomUUID();
      snapshots.push({ id, event: "CMS_VERSION_SNAPSHOT", created_at: current.updated_at,
        actor_id: null, actor_email: null, details: { config: previous, changed: [] } });
      ids.push(id);
    }
    // Only the version IDs published with the winning config are offered for restore.
    // Snapshots and editor identities stay in the admin-only table.
    const { error: historyError } = await supabaseAdmin.from("audit_logs").insert(snapshots);
    if (historyError) throw historyError;
    const published = [snapshotId, ...ids].slice(0, 5);
    const row = { value: JSON.stringify(fullConfig), description: versionPrefix + published.join(","), updated_at: updatedAt };
    const write = current
      ? supabaseAdmin.from("app_settings").update(row).eq("key", "site_config").eq("updated_at", current.updated_at)
      : supabaseAdmin.from("app_settings").insert({ key: "site_config", ...row });
    const { data: written, error: writeError } = await write.select("updated_at").maybeSingle();
    if (writeError?.code === "23505") return conflict();
    if (writeError) throw writeError;
    if (!written) return conflict();

    // 2. Synchronize prices to deposit_categories
    let categorySyncFailed = false;
    if (fullConfig.price_per_gmail) {
      const { error } = await supabaseAdmin
        .from("deposit_categories")
        .update({
          price: Number(fullConfig.price_per_gmail),
          updated_at: new Date().toISOString(),
        })
        .eq("id", "good");
      if (error) categorySyncFailed = true;
    }

    if (fullConfig.price_bebas) {
      const { error } = await supabaseAdmin
        .from("deposit_categories")
        .update({
          price: Number(fullConfig.price_bebas),
          updated_at: new Date().toISOString(),
        })
        .eq("id", "bebas");
      if (error) categorySyncFailed = true;
    }

    await logAuditEvent({
      event: "CMS_CONFIG_UPDATE",
      severity: "WARNING",
      actorId: auth.user?.id,
      actorEmail: auth.user?.email,
      ip: auth.clientIp,
      country: auth.country,
      details: {
        price_per_gmail: fullConfig.price_per_gmail,
        price_bebas: fullConfig.price_bebas,
        min_withdrawal: fullConfig.min_withdrawal,
        max_withdrawals_per_day: fullConfig.max_withdrawals_per_day,
        is_maintenance_mode: fullConfig.is_maintenance_mode,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Konfigurasi CMS berhasil disimpan dan disinkronkan!",
      config: fullConfig,
      updatedAt: written.updated_at,
      versions: await readVersions(published),
      categorySyncFailed,
    });
  } catch (err: any) {
    console.error("[CMS GET ERROR]", err);
    return NextResponse.json(
      { success: false, error: "Terjadi kesalahan internal saat memuat konfigurasi CMS." },
      { status: 500 }
    );
  }
}
