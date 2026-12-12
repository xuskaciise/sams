import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: {
    // Event logos, coding-assignment pictures and student images travel as
    // inline data URLs (an image ≤ 600KB is ~800KB base64) — a coding form
    // with several images needs more than the 1MB default.
    serverActions: { bodySizeLimit: "5mb" },
  },
};

export default nextConfig;
