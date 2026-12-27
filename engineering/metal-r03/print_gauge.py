"""Make a vector PDF at 1:1, with embedded Japanese text and a 100 mm bar."""

from pathlib import Path
from importlib.util import find_spec
from io import BytesIO
from xml.etree import ElementTree as ET

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.graphics import renderPDF
from svglib.svglib import svg2rlg

folder = Path(__file__).resolve().parent / "out"
src = folder / "gie-tec-84hp-A4.svg"
font = Path(find_spec("japanize_matplotlib").origin).parent / "fonts/ipaexg.ttf"
pdfmetrics.registerFont(TTFont("IPAexG", str(font)))
ET.register_namespace("", "http://www.w3.org/2000/svg")
ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")
root = ET.parse(src).getroot()
labels = root.findall("{http://www.w3.org/2000/svg}text")
for e in labels:
    root.remove(e)
draw = svg2rlg(BytesIO(ET.tostring(root, encoding="utf-8")))
w, h = A4
assert abs(w - draw.width) < 0.01 and abs(h - draw.height) < 0.01
pdf = Canvas(str(src.with_suffix(".pdf")), pagesize=A4, invariant=1)
pdf.setTitle("3U + 7U 84HP Metal R03 / Gie-Tec 125013 / 1:1")
renderPDF.draw(draw, pdf, 0, 0)
for e in labels:
    x, y = float(e.get("x")) * mm, h - float(e.get("y")) * mm
    kind = e.get("class", "")
    size = {"h": 5.7, "b": 3.7, "sm": 2.75, "mon": 3}.get(kind, 3.1) * mm
    color = HexColor("#b54a1e" if kind == "a" else "#202a2d")
    fontname = "Courier" if kind == "mon" else "IPAexG"
    advance = pdfmetrics.stringWidth(e.text, fontname, size)
    x -= {"middle": 0.5, "end": 1}.get(e.get("text-anchor"), 0) * advance
    assert x > 7 * mm and x + advance < w - 7 * mm, e.text
    pdf.setFillColor(color)
    pdf.setStrokeColor(color)
    pdf.setLineWidth(size * 0.032)
    obj = pdf.beginText(x, y)
    obj.setFont(fontname, size)
    if kind in ("a", "b", "h"):
        obj.setTextRenderMode(2)
    obj.textOut(e.text)
    obj.setTextRenderMode(0)
    pdf.drawText(obj)
pdf.showPage()
pdf.save()
