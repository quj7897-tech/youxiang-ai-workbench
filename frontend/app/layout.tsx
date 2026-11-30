import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import "./workspace.css";
import { ToolIcon } from "@/components/ToolIcon";

export const metadata: Metadata = {
  title: "有象电商平台",
  description: "电商商品精修与主图套图 AI 生成",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full bg-white text-gray-900">
        <nav className="workspace-nav border-b border-gray-100">
          <div className="mx-auto flex w-full max-w-5xl items-center gap-6 px-6 py-4">
            <Link href="/" className="workspace-brand font-bold">
              有象AI电商平台
            </Link>
            <div className="workspace-links flex gap-4 text-sm text-gray-600">
              <Link href="/refine" className="hover:text-blue-600">
                <span className="workspace-nav-icon"><ToolIcon name="spark" /></span>
                商品精修
              </Link>
              <Link href="/sets" className="hover:text-blue-600">
                <span className="workspace-nav-icon"><ToolIcon name="bag" /></span>
                主图套图
              </Link>
              <Link href="/remix" className="hover:text-blue-600">
                <span className="workspace-nav-icon"><ToolIcon name="copy" /></span>
                爆款复刻
              </Link>
              <Link href="/clarify" className="hover:text-blue-600">
                <span className="workspace-nav-icon"><ToolIcon name="image" /></span>
                图片变清晰
              </Link>
              <Link href="/aplus" className="hover:text-blue-600">
                <span className="workspace-nav-icon"><ToolIcon name="detail" /></span>
                A+ 详情页
              </Link>
              <Link href="/video" className="hover:text-blue-600">
                <span className="workspace-nav-icon"><ToolIcon name="video" /></span>
                爆款视频
              </Link>
              <Link href="/oioi" className="hover:text-blue-600">
                <span className="workspace-nav-icon"><ToolIcon name="canvas" /></span>
                Agent 画布
              </Link>
              <Link href="/history" className="hover:text-blue-600">
                <span className="workspace-nav-icon"><ToolIcon name="history" /></span>
                生成历史
              </Link>
              <Link href="/assets" className="hover:text-blue-600">
                <span className="workspace-nav-icon"><ToolIcon name="bag" /></span>
                商品素材库
              </Link>
            </div>
          </div>
        </nav>
        <main className="workspace-main mx-auto w-full max-w-5xl px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
