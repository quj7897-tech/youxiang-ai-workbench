import Link from "next/link";

export default function Home() {
  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-bold">选择功能开始</h1>
        <p className="mt-1 text-gray-500">
          上传产品图，AI 生成可商用的电商视觉素材（当前阶段：商品精修 + 主图套图）
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <Link
          href="/refine"
          className="rounded-2xl border border-gray-200 p-6 hover:border-blue-400"
        >
          <div className="text-lg font-semibold">商品精修</div>
          <p className="mt-2 text-sm text-gray-500">
            随手拍 → 抠图 + 白底 + 高清，秒变高级商拍
          </p>
        </Link>

        <Link
          href="/sets"
          className="rounded-2xl border border-gray-200 p-6 hover:border-blue-400"
        >
          <div className="text-lg font-semibold">主图套图</div>
          <p className="mt-2 text-sm text-gray-500">
            上传产品图，一次生成白底首图 + 场景图 + 卖点图 + 规格图
          </p>
        </Link>

        <Link
          href="/remix"
          className="rounded-2xl border border-gray-200 p-6 hover:border-blue-400"
        >
          <div className="text-lg font-semibold">爆款主图复刻</div>
          <p className="mt-2 text-sm text-gray-500">
            参考热卖主图版式 + 你的产品图，生成同风格新主图
          </p>
        </Link>
      </div>
    </div>
  );
}
