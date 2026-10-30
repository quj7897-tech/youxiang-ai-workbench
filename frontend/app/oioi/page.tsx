"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

// Oioi 画布编辑器：通过 iframe 无侵入嵌入「已跑通的 Oioi 工作空间」（独立本地服务，端口 8768）。
// 该网页代码完全保持不变，仅做嵌入；使用前需保证 8768 服务在运行。
//
// 关键点：iframe 必须与主页面使用相同主机名（同 localhost 或同 127.0.0.1），
// 否则 Oioi 的 SameSite=strict 会话 cookie 无法在跨站 iframe 中发送，
// 会导致上传素材「找不到」、保存失败。因此这里按当前页面主机名动态拼接地址。
const OIOI_PORT = "8768";

export default function OioiPage() {
  const [host, setHost] = useState<string | null>(null);

  useEffect(() => {
    setHost(window.location.hostname || "localhost");
  }, []);

  const oioiUrl = host ? `http://${host}:${OIOI_PORT}/` : null;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-white">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-4">
        <Link
          href="/"
          className="text-sm font-medium text-gray-700 hover:text-blue-600"
        >
          ← 返回功能选择
        </Link>
        <span className="text-gray-300">|</span>
        <span className="text-sm font-semibold text-gray-900">
          Oioi 画布编辑
        </span>
        <div className="flex-1" />
        {oioiUrl && (
          <a
            href={oioiUrl}
            target="_blank"
            rel="noreferrer"
            className="text-sm text-gray-500 hover:text-blue-600"
          >
            新窗口打开 ↗
          </a>
        )}
      </div>
      {oioiUrl ? (
        <iframe
          src={oioiUrl}
          title="Oioi 画布编辑"
          className="w-full flex-1 border-0"
          allow="clipboard-read; clipboard-write; fullscreen"
        />
      ) : (
        <div className="flex-1" />
      )}
    </div>
  );
}
