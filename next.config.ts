import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the VPS (built locally, rsynced by scripts/deploy.sh).
  output: "standalone",
  // Pin the tracing root: a stray package.json/pnpm-lock.yaml in ~ otherwise nests the standalone output (server.js not at the root).
  outputFileTracingRoot: import.meta.dirname,
  poweredByHeader: false,
};

export default nextConfig;
