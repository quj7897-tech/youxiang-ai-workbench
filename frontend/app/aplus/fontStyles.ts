export type FontDesign = {
  styleId: string;
  title: string;
  subtitle: string;
};

export type FontShadow = { x:number; y:number; blur:number; color:string };

export type FontStyle = {
  id: string;
  name: string;
  category: string;
  family: string;
  weight: number;
  italic: boolean;
  color: string;
  shadow: string;
  background: string;
  letterSpacing: number;
  shadows: FontShadow[];
};

// These styles use local system fonts and editable effects. They are design
// presets, rather than digitized versions of the reference images.
const BASE_STYLES: Omit<FontStyle, "shadows">[] = [
  {id:"sport",name:"户外力量",category:"户外运动",family:'Impact, "Arial Narrow", sans-serif',weight:700,italic:true,color:"#ffffff",shadow:"0 2px 3px rgba(0,0,0,.35)",background:"linear-gradient(145deg,#1e5570,#17323d)",letterSpacing:0},
  {id:"clean",name:"清爽运动",category:"户外运动",family:'Arial, "PingFang SC", sans-serif',weight:800,italic:true,color:"#ffffff",shadow:"0 2px 3px rgba(0,0,0,.3)",background:"linear-gradient(145deg,#167f91,#094454)",letterSpacing:0},
  {id:"tech",name:"科技参数",category:"科技性能",family:'Arial, "PingFang SC", sans-serif',weight:700,italic:false,color:"#d9fbff",shadow:"0 0 8px rgba(0,220,255,.35)",background:"linear-gradient(145deg,#0d3548,#071727)",letterSpacing:1},
  {id:"brand",name:"品牌简约",category:"品牌简约",family:'Arial, "PingFang SC", sans-serif',weight:500,italic:false,color:"#ffffff",shadow:"0 2px 3px rgba(0,0,0,.25)",background:"linear-gradient(145deg,#6694ae,#26475d)",letterSpacing:3},
  {id:"summer",name:"夏日活力",category:"促销活动",family:'Arial, "PingFang SC", sans-serif',weight:800,italic:true,color:"#ffe058",shadow:"0 2px 3px rgba(0,0,0,.25)",background:"linear-gradient(145deg,#198cb8,#1b607e)",letterSpacing:0},
  {id:"explore",name:"户外探索",category:"户外运动",family:'Impact, "Arial Narrow", sans-serif',weight:700,italic:false,color:"#ffffff",shadow:"2px 3px 0 rgba(0,0,0,.4)",background:"linear-gradient(145deg,#364f54,#182c32)",letterSpacing:1},
  {id:"soft",name:"柔和生活",category:"品牌简约",family:'Georgia, "Songti SC", serif',weight:500,italic:true,color:"#fffaf7",shadow:"0 2px 4px rgba(0,0,0,.2)",background:"linear-gradient(145deg,#d4a8a7,#78849c)",letterSpacing:0},
  {id:"gold",name:"金色立体",category:"促销活动",family:'Arial, "PingFang SC", sans-serif',weight:800,italic:true,color:"#f4d485",shadow:"1px 2px 0 #8b6224, 2px 3px 2px rgba(0,0,0,.5)",background:"linear-gradient(145deg,#3c3540,#16151b)",letterSpacing:0},
];

// Shadow measurements match each card's CSS text-shadow at its 23px sample
// size. Canvas renderers scale these values with the actual title font size.
const SHADOWS: Record<string, FontShadow[]> = {
  sport:[{x:0,y:2,blur:3,color:"rgba(0,0,0,.35)"}],
  clean:[{x:0,y:2,blur:3,color:"rgba(0,0,0,.3)"}],
  tech:[{x:0,y:0,blur:8,color:"rgba(0,220,255,.35)"}],
  brand:[{x:0,y:2,blur:3,color:"rgba(0,0,0,.25)"}],
  summer:[{x:0,y:2,blur:3,color:"rgba(0,0,0,.25)"}],
  explore:[{x:2,y:3,blur:0,color:"rgba(0,0,0,.4)"}],
  soft:[{x:0,y:2,blur:4,color:"rgba(0,0,0,.2)"}],
  gold:[{x:1,y:2,blur:0,color:"#8b6224"},{x:2,y:3,blur:2,color:"rgba(0,0,0,.5)"}],
};

export const FONT_STYLES: FontStyle[] = BASE_STYLES.map(style=>({...style,shadows:SHADOWS[style.id]}));

export function getFontStyle(id: string | undefined) {
  return FONT_STYLES.find(style => style.id === id);
}
