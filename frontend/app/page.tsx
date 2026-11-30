import Link from "next/link";
import Gallery from "@/components/bestsellers/Gallery";
import GaodingSearch from "@/components/GaodingSearch";
import { ToolIcon } from "@/components/ToolIcon";

const tools = [
  { href: "/refine", name: "商品精修", icon: "spark", color: "violet", description: "随手拍 → 抠图 + 白底 + 高清，秒变高级商拍" },
  { href: "/sets", name: "主图套图", icon: "bag", color: "blue", description: "上传产品图，一次生成白底首图 + 场景图 + 卖点图 + 规格图" },
  { href: "/remix", name: "爆款主图复刻", icon: "copy", color: "rose", description: "参考热卖主图版式 + 你的产品图，生成同风格新主图" },
  { href: "/clarify", name: "图片变清晰", icon: "image", color: "green", description: "模糊/低清图一键高清修复 + 2x 放大 + 去噪" },
  { href: "/aplus", name: "A+ 详情页", icon: "detail", color: "amber", description: "选择站点和内容分类，在画布上调整并预览详情图" },
  { href: "/video", name: "爆款视频", icon: "video", color: "pink", description: "产品图 → 平台风格 + 场景的爆款短视频（图生视频）" },
  { href: "/oioi", name: "Agent 画布", icon: "canvas", color: "purple", description: "自由画布编辑器：拖拽图片、画笔标注、Agent 分镜" },
];

export default function Home() {
  return (
    <div className="studio-home">
      <header className="studio-hero">
        <h1>让好商品，自带<span>吸引力</span></h1>
        <nav className="studio-modes" aria-label="创作快捷入口">
          <Link href="/oioi">Agent 画布</Link>
          <Link href="/refine">图片生成</Link>
          <Link href="/video">视频生成</Link>
        </nav>
      </header>
      <section className="studio-search" aria-label="搜索与创作">
        <GaodingSearch />
      </section>
      <section className="studio-tools" aria-label="电商创作工具">
        {tools.map((tool) => (
          <Link href={tool.href} key={tool.href} className="studio-tool" title={tool.description}>
            <span className={`studio-icon ${tool.color}`}><ToolIcon name={tool.icon} /></span>
            <span>{tool.name}</span>
          </Link>
        ))}
      </section>
      <section className="studio-library" aria-labelledby="library-title">
        <div className="studio-section-heading"><h2 id="library-title">我的创作空间</h2><span>从灵感到作品，每一步都在这里</span></div>
        <div className="studio-library-grid">
          <Link href="/history" className="studio-library-card history-card">
            <span className="studio-library-icon"><ToolIcon name="history" /></span>
            <div><h3>生成历史</h3><p>工作台与 Agent 画布的作品，一处回看</p></div><span className="studio-arrow" aria-hidden="true">↗</span>
          </Link>
          <Link href="/assets" className="studio-library-card assets-card">
            <span className="studio-library-icon"><ToolIcon name="bag" /></span>
            <div><h3>商品素材库</h3><p>按编号整理商品素材，随时找到创作起点</p></div><span className="studio-arrow" aria-hidden="true">↗</span>
          </Link>
        </div>
      </section>
      <Gallery />
    </div>
  );
}
