import { execSync } from "node:child_process";
import type { NextConfig } from "next";

/** Which commit is running, for /api/health. Empty when built outside a checkout. */
function commit(): string {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  env: { BUILD_COMMIT: commit() },
  // The dev badge sits on top of the mobile tab bar. Build and runtime errors still open their overlay.
  devIndicators: false,
  // Loaded from node_modules as they are: they find their own fonts and workers beside themselves.
  serverExternalPackages: ["pdfkit", "pdfjs-dist", "mammoth"],
  // The sign-in check in middleware.ts reads request bodies through, and by default cuts them off at 10 MB.
  experimental: { proxyClientMaxBodySize: "51mb" },
  outputFileTracingExcludes: { "/*": [".data/**"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
