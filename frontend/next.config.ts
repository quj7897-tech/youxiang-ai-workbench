import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_URL || "http://127.0.0.1:8011";

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: {
    // 允许代理大图上传（后端上限 20MB，这里留 25MB 余量）
    proxyClientMaxBodySize: "25mb",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${BACKEND_URL}/api/:path*`,
      },
      {
        // Oioi 画布资源（图片/视频）经前端同源代理，供生成历史页展示结果
        source: "/oioi/:path*",
        destination: `${BACKEND_URL}/oioi/:path*`,
      },
    ];
  },
};

export default nextConfig;
