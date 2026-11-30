"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { canvasPort } from "./canvasPort";

// Oioi 画布编辑器：已并入工作台后端（同一进程、同一数据库、单用户 default），
// 由工作台后端在 /oioi 路径下同源提供。这里用 iframe 嵌入该路径，
// 画布界面与功能保持原样，数据与工作台互通（生成历史 + 用户数据同源）。
//
// iframe 地址跟随主页面主机名（localhost 或 127.0.0.1），保证请求同主机名、Origin 校验通过。
const OIOI_PATH = "/oioi/";

export default function OioiPage() {
  const [workspace, setWorkspace] = useState<{host: string; port: string; project: string | null} | null>(null);
  const searchParams = useSearchParams();
  const project = searchParams.get("project");

  useEffect(() => {
    let active = true;
    void canvasPort(window.location.port, project).then((result) => {
      if (active) setWorkspace({host: window.location.hostname || "localhost", port: result, project});
    });
    return () => { active = false; };
  }, [project]);

  // 从搜索框带过来的提示词与模式，透传给画布
  const prompt = searchParams.get("prompt");
  const mode = searchParams.get("mode");
  const oioiUrl = workspace && workspace.project === project
    ? `http://${workspace.host}:${workspace.port}${project ? `${OIOI_PATH}space/${encodeURIComponent(project)}` : OIOI_PATH}${
        prompt || mode
          ? `?prompt=${encodeURIComponent(prompt || "")}&mode=${encodeURIComponent(mode || "")}`
          : ""
      }`
    : null;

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
          Agent 画布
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
          title="Agent 画布"
          className="w-full flex-1 border-0"
          allow="clipboard-read; clipboard-write; fullscreen"
        />
      ) : (
        <div className="flex-1" />
      )}
    </div>
  );
}
