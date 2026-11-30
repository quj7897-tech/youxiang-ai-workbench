import io
from pathlib import Path

import pytest
from PIL import Image, ImageDraw, ImageFont
from app.services import reference_typography as typography


def upper_poster():
    impact = Path("/System/Library/Fonts/Supplemental/Impact.ttf")
    alternate = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")
    font_path = impact if impact.is_file() else alternate
    if not font_path.is_file():
        pytest.skip("No display-font fixtures are available on this host")
    font=ImageFont.truetype(str(font_path),79)
    image=Image.new("RGB",(1200,650),"#245066")
    draw=ImageDraw.Draw(image)
    for i,line in enumerate(["COASTAL SERIES","20%","WIDE DECK"]):
        draw.text((410,40+160*i),line,font=font,fill="white")
    return image


def upload(client, image):
    png=io.BytesIO()
    image.save(png,"PNG")
    return client.post("/api/aplus/reference-typography",files={"file":("reference.png",png.getvalue(),"image/png")})


def test_ocr_accepts_an_unseen_poster_and_reports_normalized_coordinates(client,monkeypatch):
    monkeypatch.setattr(typography, "_vision", lambda *args:None)
    monkeypatch.setattr(typography, "_tesseract", lambda *args:None)
    response=upload(client,upper_poster())
    assert response.status_code==200
    result=response.json()
    assert result["engine"]=="display-glyphs"
    assert [line["text"] for line in result["lines"]]==["COASTAL SERIES","20%","WIDE DECK"]
    for line in result["lines"]:
        assert .32<line["x"]<.37 and 0<line["width"]<.55
        assert .8<=line["confidence"]<=1 and 0<line["y"]<.7


def test_ocr_no_letters_and_unreadable_input(client,monkeypatch):
    monkeypatch.setattr(typography, "_vision", lambda *args:[])
    assert upload(client,Image.new("RGB",(90,60),"grey")).json()["lines"]==[]
    bad=client.post("/api/aplus/reference-typography",files={"file":("poster.jpg",b"bad","image/jpeg")})
    assert bad.status_code==400


def test_ocr_reports_unavailable_engine(client,monkeypatch):
    monkeypatch.setattr(typography,"_vision",lambda *args:None)
    monkeypatch.setattr(typography,"_tesseract",lambda *args:None)
    monkeypatch.setattr(typography,"display_fonts_available",lambda:False)
    r=upload(client,Image.new("RGB",(80,60),"grey"))
    assert r.status_code==503 and r.json()["error"]["code"]=="OCR_UNAVAILABLE"
