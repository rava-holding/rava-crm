import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the VPS (built locally, rsynced by scripts/deploy.sh).
  output: "standalone",
  poweredByHeader: false,
};

export default nextConfig;
