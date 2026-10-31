import Link from "next/link";
import GaodingSearch from "@/components/GaodingSearch";

export default function Home() {
  return (
    <div className="flex flex-col gap-6">
      <GaodingSearch />

      <header>
        <h1 className="text-2xl font-bold">选择功能开始</h1>
        <p className="mt-1 text-gray-500">
          上传产品图，AI 生成可商用的电商视觉素材（精修 / 套图 / 复刻 / 变清晰 / A+ 详情页 / 爆款视频 / Oioi 画布）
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

        <Link
          href="/clarify"
          className="rounded-2xl border border-gray-200 p-6 hover:border-blue-400"
        >
          <div className="text-lg font-semibold">图片变清晰</div>
          <p className="mt-2 text-sm text-gray-500">
            模糊/低清图一键高清修复 + 2x 放大 + 去噪
          </p>
        </Link>

        <Link
          href="/aplus"
          className="rounded-2xl border border-gray-200 p-6 hover:border-blue-400"
        >
          <div className="text-lg font-semibold">A+ 详情页</div>
          <p className="mt-2 text-sm text-gray-500">
            按平台风格生成详情页图文模块，自选比例与张数
          </p>
        </Link>

        <Link
          href="/video"
          className="rounded-2xl border border-gray-200 p-6 hover:border-blue-400"
        >
          <div className="text-lg font-semibold">爆款视频</div>
          <p className="mt-2 text-sm text-gray-500">
            产品图 → 平台风格 + 场景的爆款短视频（图生视频）
          </p>
        </Link>

        <Link
          href="/oioi"
          className="rounded-2xl border border-gray-200 p-6 hover:border-blue-400"
        >
          <div className="text-lg font-semibold">Oioi 画布编辑</div>
          <p className="mt-2 text-sm text-gray-500">
            自由画布编辑器：拖拽图片、画笔标注、Agent 分镜（与工作台同源、数据互通）
          </p>
        </Link>

        <Link
          href="/history"
          className="rounded-2xl border border-gray-200 p-6 hover:border-blue-400"
        >
          <div className="text-lg font-semibold">生成历史</div>
          <p className="mt-2 text-sm text-gray-500">
            工作台 + Oioi 画布的统一生成记录，一条时间线看全部
          </p>
        </Link>

        <Link
          href="/assets"
          className="rounded-2xl border border-gray-200 p-6 hover:border-blue-400"
        >
          <div className="text-lg font-semibold">商品素材库</div>
          <p className="mt-2 text-sm text-gray-500">
            上传商品素材，按编号分组，搜索编号即可定位
          </p>
        </Link>
      </div>
    </div>
  );
}
