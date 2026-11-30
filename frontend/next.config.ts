import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_URL || "http://127.0.0.1:8011";

const nextConfig: NextConfig = {
  output: "standalone",
  ...(process.env.YOUXIANG_LOCAL_POLL ? { watchOptions: { pollIntervalMs: 1000 } } : {}),
  // 同时支持本机 localhost 和 127.0.0.1，避免开发连接被拦截导致页面无法初始化。
  allowedDevOrigins: ["127.0.0.1"],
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
  // The project uses Tailwind's loader with Turbopack. Apply the same loader
  // to the global stylesheet when building with webpack so utility classes
  // such as `hidden` and `flex` are included in either production build.
  webpack(config) {
    config.module.rules.push({
      test: /globals\.css$/,
      enforce: "pre",
      use: [{ loader: require.resolve("@tailwindcss/turbopack") }],
    });
    return config;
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
