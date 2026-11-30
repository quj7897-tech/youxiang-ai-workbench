import { Suspense, type ReactNode } from "react";

export default function OioiLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div role="status">正在打开 Agent 画布…</div>}>{children}</Suspense>;
}
