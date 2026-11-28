import { DEFAULT_CONFIG, type SiteConfig } from "@/lib/site-config";
import { supabaseAdmin } from "@/lib/supabase/admin";

const DEFAULT_MDA_LOW_THRESHOLD = 500_000;

export interface BotSiteConfigResult {
  config: SiteConfig;
  mdaLowThreshold: number;
}

export async function loadSiteConfigForBot(): Promise<BotSiteConfigResult> {
  try {
    const { data, error } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", "site_config")
      .maybeSingle();

    if (error || !data?.value) {
      return { config: DEFAULT_CONFIG, mdaLowThreshold: DEFAULT_MDA_LOW_THRESHOLD };
    }

    const parsed =
      typeof data.value === "string"
        ? (JSON.parse(data.value) as Record<string, unknown>)
        : (data.value as Record<string, unknown>);

    if (!parsed || typeof parsed !== "object") {
      return { config: DEFAULT_CONFIG, mdaLowThreshold: DEFAULT_MDA_LOW_THRESHOLD };
    }

    const rawThreshold = Number(parsed.mda_low_threshold);
    const mdaLowThreshold =
      Number.isFinite(rawThreshold) && rawThreshold > 0
        ? Math.floor(rawThreshold)
        : DEFAULT_MDA_LOW_THRESHOLD;

    return {
      config: { ...DEFAULT_CONFIG, ...parsed },
      mdaLowThreshold,
    };
  } catch {
    return { config: DEFAULT_CONFIG, mdaLowThreshold: DEFAULT_MDA_LOW_THRESHOLD };
  }
}
