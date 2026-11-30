import type { NextConfig } from "next";

// Nonce-based Content-Security-Policy is emitted dynamically per request by `src/proxy.ts`
// so every response carries a fresh cryptographic nonce for script execution.
const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains; preload",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "X-XSS-Protection",
    value: "0",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin-allow-popups",
  },
  {
    key: "Cross-Origin-Resource-Policy",
    value: "same-origin",
  },
  {
    key: "X-Permitted-Cross-Domain-Policies",
    value: "none",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  htmlLimitedBots: /.*/,
  images: {
    unoptimized: true,
  },
  webpack(config, { webpack }) {
    // dana-node's MerchantManagementApi wraps an optional require('../CustomValidation')
    // in try/catch (MODULE_NOT_FOUND), where that file does not exist in merchant_management/v1.
    config.plugins.push(
      new webpack.IgnorePlugin({
        resourceRegExp: /^\.\.\/CustomValidation$/,
        contextRegExp: /dana-node[\\/]dist[\\/]merchant_management/,
      })
    );
    return config;
  },
  async headers() {
    return [
      {
        source: "/((?!telegram/).*)",
        headers: securityHeaders,
      },
      {
        source: "/telegram/:path*",
        headers: securityHeaders.filter((header) => header.key !== "X-Frame-Options"),
      },
    ];
  },
};

export default nextConfig;

if (process.env.NODE_ENV === "development") {
  import("@opennextjs/cloudflare")
    .then((m) => m.initOpenNextCloudflareForDev())
    .catch((err) => {
      console.warn("Notice: OpenNext Cloudflare local dev proxy skipped:", err?.message || err);
    });
}
