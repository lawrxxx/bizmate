import type { NextConfig } from "next";

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const dev = process.env.NODE_ENV === "development";
const csp = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabase}`, "font-src 'self'", `connect-src 'self'${dev ? " ws:" : ""}`,
  "frame-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@resvg/resvg-js", "@stellar/stellar-sdk", "smart-account-kit", "smart-account-kit-bindings", "undici"],
  // Font files are read from disk when a brand kit is drawn.
  outputFileTracingIncludes: {
    "/api/worker": ["archivo", "lora", "work-sans", "bitter", "outfit"].map((f) => `./node_modules/@fontsource/${f}/files/${f}-latin-{400,700}-normal.*`),
  },
  experimental: { serverActions: { bodySizeLimit: "4.3mb" } },
  async headers() {
    const common = [
      { key: "x-content-type-options", value: "nosniff" },
      { key: "referrer-policy", value: "strict-origin-when-cross-origin" },
      { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)" },
    ];
    // Previews set their own, much stricter, policy.
    return [{ source: "/((?!preview/).*)", headers: [...common, { key: "content-security-policy", value: csp }] }];
  },
};
export default config;
