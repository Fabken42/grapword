import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mongoose", "kuromoji"],
  outputFileTracingIncludes: {
    "/api/ranking/**": ["./node_modules/kuromoji/dict/**/*"],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },
};

export default nextConfig;
