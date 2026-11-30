"""Offline glyph matching for high-contrast Latin display type when system OCR is unavailable."""
from functools import lru_cache
from pathlib import Path
from itertools import islice
from statistics import median
from string import ascii_letters, digits

from PIL import Image, ImageChops, ImageDraw, ImageFont


@lru_cache(maxsize=1)
def _alphabet():
    root = Path("/System/Library/Fonts/Supplemental")
    fonts = [root/name for name in ("Impact.ttf", "Arial Bold.ttf", "Arial Narrow Bold.ttf", "Arial.ttf",
                                     "DIN Condensed Bold.ttf", "Arial Black.ttf", "Trebuchet MS.ttf")]
    fonts.extend(Path("/usr/share/fonts/truetype")/name for name in (
        "dejavu/DejaVuSans.ttf", "dejavu/DejaVuSans-Bold.ttf", "liberation2/LiberationSans-Regular.ttf"))
    families = []
    for path in fonts:
        if not path.is_file():
            continue
        font = ImageFont.truetype(str(path), 76)
        glyphs = []
        for char in ascii_letters + digits + "%/-+&":
            image = Image.new("L", (140, 115))
            ImageDraw.Draw(image).text((6, 0), char, fill=255, font=font, stroke_width=0)
            box = image.getbbox()
            if box:
                glyphs.append((char, *_shape(image.crop(box))))
        families.append(glyphs)
    return families


def _shape(image):
    w, h = image.size
    mask = image.resize((20, 28), Image.Resampling.LANCZOS).point(lambda p: 255 if p >= 114 else 0).convert("1")
    return int.from_bytes(mask.tobytes(), "big"), w/h


def _components(image):
    w, h = image.size
    padded = Image.new("L", (w+2, h+2))
    padded.paste(image, (1,1))
    data = bytearray(padded.tobytes())
    stride=w+2
    minimum = max(6, round(h * .012))
    boxes=[]
    for k, value in enumerate(data):
        if not value:
            continue
        data[k]=0
        stack=[k]
        l=r=k%stride
        t=b=k//stride
        area=0
        while stack:
            p=stack.pop(); area+=1
            x,y=p%stride,p//stride
            l=min(l,x);r=max(r,x);t=min(t,y);b=max(b,y)
            for neighbor in (p-1,p+1,p-stride,p+stride):
                if data[neighbor]:
                    data[neighbor]=0
                    stack.append(neighbor)
        cw,ch=r-l+1,b-t+1
        if minimum<=ch<=h*.26 and cw<=ch*2.3 and cw>=1 and cw<=w*.14 and area>=max(4,cw*ch*.1):
            boxes.append((l-1,t-1,r,b))
    return boxes


def _score(shape, glyph):
    bits, ratio = shape
    _, gbits, gr = glyph
    overlap = (bits&gbits).bit_count()
    return 2*overlap/max(1,bits.bit_count()+gbits.bit_count()) - .19*min(1.8,abs(ratio/gr-1))


def _read_line(line, mask, height):
    # Keep disconnected parts of the same glyph (e.g. percent signs) together
    # when their horizontal projections overlap.
    glyphs=[]
    percent_index=set()
    for l,t,r,b in line:
        if glyphs and l < glyphs[-1][2]:
            a,c,d,e = glyphs[-1]
            # Two diagonally offset small loops overlap the slash of a percent sign.
            if (b-t < height*.78 and t>c+height*.12 and len(glyphs)-1 in percent_index):
                percent_index.add(("complete",len(glyphs)-1))
            elif e-c < height*.78 and b-t>height*.82 and t<=c+height*.09:
                percent_index.add(len(glyphs)-1)
            glyphs[-1]=(a,min(c,t),max(r,d),max(b,e))
        else: glyphs.append((l,t,r,b))
    # Restore dots/accents directly from the binary image using the line's span.
    top=min(p[1] for p in glyphs);base=max(p[3] for p in glyphs)
    top=max(0,top-round(height*.12))
    boxes=[]
    shapes=[]
    for l,_,r,_ in glyphs:
        crop=mask.crop((l,top,r,base))
        region=crop.getbbox()
        if not region: continue
        x,y,x1,y1=region
        boxes.append((l+x,top+y,l+x1,top+y1))
        shapes.append(_shape(crop.crop(region)))
    if not boxes:return None
    best=None
    for family in _alphabet():
        choices=[]
        for i,shape in enumerate(shapes):
            tallest=height
            ih=boxes[i][3]-boxes[i][1]
            def rate(g):
                char=g[0]; size_cost=0.
                if ih < .84*tallest and (char.isupper() or char.isdigit()):size_cost=.07
                return _score(shape,g)-size_cost
            glyph=max(family,key=rate);choices.append((glyph[0],rate(glyph)))
        mean=sum(v for _,v in choices)/len(choices)
        if best is None or mean>best[0]:
            best=mean,choices
    if best is None:return None
    mean,choices=best
    if mean<.84 or min(v for _,v in choices)<.52:return None
    letters=[a for a,_ in choices]
    caps=sum(c.isupper() for c in letters)
    if caps>=max(2,len(letters)*.48):letters=[{'l':'I','o':'O','s':'S','z':'Z','c':'C','v':'V','x':'X','w':'W','u':'U'}.get(c,c) for c in letters]
    spaces=[boxes[i][0]-boxes[i-1][2] for i in range(1,len(boxes))]
    marker=max(height*.19, (median(sorted(spaces)[:max(1,(len(spaces)+1)//2)]) if spaces else 0)*1.8)
    for i in range(len(letters)):
        if ("complete",i) in percent_index:
            letters[i]="%"
    if "%" in letters and all(c in "0123456789OoIl%" for c in letters):
        letters=[dict(O="0",o="0",I="1",l="1").get(c,c) for c in letters]
    words=letters[0]
    for i,(gap,letter) in enumerate(zip(spaces,letters[1:])):
        # Short horizontal strokes can be absent from the full-height letter components.
        join=" " if gap>marker else ""
        if gap>2:
            between=mask.crop((boxes[i][2],top,boxes[i+1][0],base))
            sign=between.getbbox()
            if sign:
                sw,sh=sign[2]-sign[0],sign[3]-sign[1]
                if sw>2.1*sh and sw>height*.12 and .25<(sign[1]+sign[3])*.5/(base-top)<.75:
                    join="-"
        words+=join+letter
    if len(letters)<3 or sum(c.isalpha() for c in letters)<2 and not any(c.isdigit() for c in letters):return None
    return words,mean,(min(p[0] for p in boxes),min(p[1] for p in boxes),max(p[2] for p in boxes),max(p[3] for p in boxes))


def _candidate_runs(components):
    # Busy photographs may contain thousands of highlights. Prefer prominent
    # lettering and bound CPU use independently of the number of bright specks.
    components=sorted(components,key=lambda q:q[1]-q[3])[:1000]
    baselines=set()
    known=set()
    for _,yt,_,yb in components:
        band=(yt//2,yb//2)
        if band in baselines:continue
        baselines.add(band)
        height=yb-yt
        row=sorted(p for p in components if height*.53<=p[3]-p[1]<=height*1.18
                   and abs((p[3]+p[1])-(yb+yt))<height*.57 and p[3]>=yb-height*.32 and p[1]<=yt+height*.47)
        # Add a disconnected upper/lower loop crossing the stem of a % glyph,
        # even when the loop is not tall enough to be a full-height letter.
        stems=[p for p in row if p[3]-p[1]>=height*.82 and (p[2]-p[0])>=height*.23]
        small=[p for p in components if height*.25<p[3]-p[1]<height*.75 and yt-height*.04<=p[1] and p[3]<=yb+height*.05]
        row=sorted(set(row).union(p for p in small if any(p[0]<q[2] and p[2]>q[0] for q in stems)))
        run=[]
        for p in row+[None]:
            if p is None or run and p[0]-run[-1][2]>height*.83:
                key=tuple(run)
                if 3<=len(run)<=96 and key not in known:
                    known.add(key); yield run,height
                run=[]
            if p is not None:run.append(p)


def display_fonts_available():
    return bool(_alphabet())


def read_poster_letters(photo):
    if not _alphabet():
        return []
    image=photo.convert('RGB')
    image.thumbnail((1550,1050),Image.Resampling.LANCZOS)
    w,h=image.size
    red,green,blue=image.split()
    light=ImageChops.darker(red,ImageChops.darker(green,blue))
    dark=ImageChops.lighter(red,ImageChops.lighter(green,blue))
    results=[]
    for image,threshold,negative in ((light,236,False),(light,205,False),(dark,30,True)):
        mask=image.point(lambda n: 255 if (n<threshold if negative else n>threshold) else 0)
        components=_components(mask)
        for row,height in islice(_candidate_runs(components),350):
            result=_read_line(row,mask,height)
            if not result:continue
            text,confidence,(l,t,r,b)=result
            if len(text)<4 and (b-t<h*.065 or not any(c.isdigit() for c in text)):continue
            if (b-t)<h*.04 and confidence<.885:continue
            if (r-l)/w<.062:continue
            results.append({'text':text,'confidence':round(confidence,3),'x':l/w,'y':t/h,'width':(r-l)/w,'height':(b-t)/h})
    selected=[]
    for line in sorted(results,key=lambda v:-(v['width']*(.4+v['confidence']) + sum(c in '/-%' for c in v['text'])*.0015)):
        def same(a):
            dx=min(a['x']+a['width'],line['x']+line['width'])-max(a['x'],line['x'])
            dy=min(a['y']+a['height'],line['y']+line['height'])-max(a['y'],line['y'])
            return dx>min(a['width'],line['width'])*.55 and dy>min(a['height'],line['height'])*.52
        if not any(same(other) for other in selected):selected.append(line)
    return sorted(selected,key=lambda v:(v['y'],v['x']))
