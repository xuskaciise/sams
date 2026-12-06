import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: {
    // Event logos are uploaded as inline data URLs (capped at 600KB of
    // image, ~800KB once base64-encoded) — above the 1MB default once the
    // rest of the form is included.
    serverActions: { bodySizeLimit: "2mb" },
  },
};

export default nextConfig;
