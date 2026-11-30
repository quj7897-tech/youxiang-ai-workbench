type Side = "left" | "right";
type Use = { purposes?: string[]; note?: string };
type Hints = Partial<{
  textSide: Side; subjectSide: Side; textX: number; textWidth: number;
  imageX: number; personX: number; detailShape: "circle" | "rect";
  title:string; subtitle:string;
}>;

function sideOf(clause: string, target: string): Side | undefined {
  // Match only a direction associated with the named object. In particular,
  // do not treat “人物在右侧持桨” as a request to move the headline.
  const orient = "(左|右)";
  const relation = "(?:排在|放在|放到|位于|居于|移到|靠近|靠|偏|放|在|置于|置|占|排|居)?";
  const after = clause.match(new RegExp("(?:" + target + ")\\s*" + relation + "\\s*" + orient));
  const before = clause.match(new RegExp(orient + "(?:边|侧|半边|半幅)(?:留白)?(?:用于|用来|留给|放|排|的|为|是|展示)?(?:英文|商品|大|主|副|整个)*" + "(?:" + target + ")"));
  const direction = after?.[1] || before?.[1];
  return direction === "左" ? "left" : direction === "右" ? "right" : undefined;
}

export function posterLayoutHints(brief="", templateNote="", references: Use[]=[]): Hints {
  const hints: Hints = {};
  function read(note: string, allowText: boolean, allowSubject: boolean, allowDetails: boolean) {
    for (const phrase of note.split(/[，,。；;！!\n]/)) {
      // Respect exclusions such as “不要照搬右侧大字”. They do not prescribe a new position.
      if (/不要|不沿用|不参考|别用|避免|不采用|不照搬/.test(phrase)) continue;
      const textSide = allowText && sideOf(phrase, "标题|文案|文字|卖点");
      if (textSide) {
        hints.textSide=textSide; hints.textX=textSide==="right"?.64:.065; hints.textWidth=.32;
      }
      const subjectSide = allowSubject && sideOf(phrase, "人物|模特|人板组合|产品主体|主体|桨板|浆板");
      if (subjectSide) {
        hints.subjectSide=subjectSide; hints.imageX=subjectSide==="left"?.35:.66;
        hints.personX=subjectSide==="left"?.35:.65;
      }
      if (allowDetails && /圆形放大|圆形细节|圆窗|圆形特写/.test(phrase)) hints.detailShape="circle";
      if (allowDetails && /方形放大|方形细节|方窗|矩形特写/.test(phrase)) hints.detailShape="rect";
    }
  }
  for (const reference of references) {
    const p=reference.purposes??[];
    read(reference.note??"", !p.length||p.includes("构图")||p.includes("文字排版"),
      !p.length||p.includes("构图"), !p.length||p.includes("局部细节")||p.includes("构图"));
  }
  read(templateNote,true,true,true);
  read(brief,true,true,true);
  // Only quoted copy that the operator explicitly wrote becomes editable text.
  // Instructions such as “标题参考图2” stay in the generation brief.
  for(const match of brief.matchAll(/(副标题|主标题|标题)(?:文案)?\s*(?:写|写成|写作|写为|改为|是|为|填入|用|使用)?\s*[:：]?\s*[“「『"‘']([^”」』"’']{1,150})[”」』"’']/g)){
    if(match[1]==="副标题")hints.subtitle=match[2];
    else hints.title=match[2];
  }
  return hints;
}
