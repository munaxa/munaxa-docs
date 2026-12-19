"""Blank drawing templates for Munaxa Docs: a border, a title block that uses the Docs
fields, and a strip along the bottom holding the controlled-copy footer line.

Run:  python3 make_templates.py  (needs `pip install ezdxf`). Writes DXF R2013 files, which
AutoCAD, BricsCAD, DraftSight and LibreCAD open directly; in AutoCAD, Save As DWG once.

When Docs serves the approved copy of a drawing, it fills {{DocNo}}, {{Number}},
{{Revision}}, {{ApprovedDate}} and {{Title}} wherever they are typed, so the title block and the
footer strip print the number; a drawing that uses the fields gets no extra footer band.
"""

import ezdxf
from ezdxf.enums import TextEntityAlignment

FOOTER_STRIP = 12  # mm kept clear at the bottom, inside the border, for the Docs footer


def make(name: str, width: float, height: float) -> None:
    doc = ezdxf.new("R2013", setup=True)
    doc.units = ezdxf.units.MM
    doc.header["$INSUNITS"] = 4
    doc.header["$MEASUREMENT"] = 1
    doc.layers.add("BORDER", color=7, lineweight=50)
    doc.layers.add("TITLE-BLOCK", color=7, lineweight=25)
    doc.layers.add("TITLE-TEXT", color=7)
    doc.layers.add("MUNAXA-DOCS-VARIABLES", color=5)
    doc.styles.add("MUNAXA", font="arial.ttf")
    msp = doc.modelspace()

    left, right, top, bottom = 20, width - 10, height - 10, 10
    msp.add_lwpolyline(
        [(0, 0), (width, 0), (width, height), (0, height)], close=True, dxfattribs={"layer": "TITLE-BLOCK", "color": 9}
    )
    msp.add_lwpolyline(
        [(left, bottom), (right, bottom), (right, top), (left, top)], close=True, dxfattribs={"layer": "BORDER"}
    )

    # The footer strip: the controlled-copy line, made of fields Docs fills on the approved copy.
    strip_top = bottom + FOOTER_STRIP
    msp.add_line((left, strip_top), (right, strip_top), dxfattribs={"layer": "BORDER"})
    middle = bottom + FOOTER_STRIP / 2
    footer = {"layer": "MUNAXA-DOCS-VARIABLES", "style": "MUNAXA"}
    msp.add_text("Doc. No.: {{DocNo}}", height=3, dxfattribs=footer).set_placement(
        (left + 4, middle), align=TextEntityAlignment.MIDDLE_LEFT
    )
    msp.add_text("Controlled copy from Munaxa Docs", height=2.2, dxfattribs=footer).set_placement(
        ((left + right) / 2, middle), align=TextEntityAlignment.MIDDLE_CENTER
    )
    msp.add_text("Approved: {{ApprovedDate}}", height=2.5, dxfattribs=footer).set_placement(
        (right - 4, middle), align=TextEntityAlignment.MIDDLE_RIGHT
    )

    # Title block, bottom right, sitting on the footer strip.
    tb_w, tb_h = 180, 56
    x0, y0 = right - tb_w, strip_top
    x1, y1 = right, strip_top + tb_h
    block = {"layer": "TITLE-BLOCK"}
    msp.add_lwpolyline([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], close=True, dxfattribs=block)
    rows = [y0 + 10, y0 + 20, y0 + 30, y0 + 42]
    for y in rows:
        msp.add_line((x0, y), (x1, y), dxfattribs=block)
    # Column splits per row band.
    msp.add_line((x0 + 60, y0), (x0 + 60, y0 + 30), dxfattribs=block)
    msp.add_line((x0 + 120, y0), (x0 + 120, y0 + 30), dxfattribs=block)
    msp.add_line((x0 + 60, y0 + 42), (x0 + 60, y1), dxfattribs=block)

    def label(text: str, x: float, y: float) -> None:
        msp.add_text(text, height=1.8, dxfattribs={"layer": "TITLE-TEXT", "style": "MUNAXA"}).set_placement(
            (x + 1.5, y - 2.8), align=TextEntityAlignment.LEFT
        )

    def value(text: str, x: float, y: float, h: float = 3.0) -> None:
        msp.add_text(text, height=h, dxfattribs={"layer": "MUNAXA-DOCS-VARIABLES", "style": "MUNAXA"}).set_placement(
            (x + 2, y), align=TextEntityAlignment.LEFT
        )

    # Top band: company (left) and drawing title (right).
    label("COMPANY", x0, y1)
    label("TITLE", x0 + 60, y1)
    value("{{Title}}", x0 + 60, y0 + 46, 4.0)
    # Band: document number across the block.
    label("DOCUMENT NO.", x0, rows[3])
    value("{{DocNo}}", x0, rows[2] + 3, 4.5)
    # Lower bands: revision / approved / sheet, then drawn / checked / scale.
    label("REVISION", x0, rows[2])
    value("{{Revision}}", x0, rows[1] + 2.5)
    label("APPROVED (MUNAXA DOCS)", x0 + 60, rows[2])
    value("{{ApprovedDate}}", x0 + 60, rows[1] + 2.5)
    label("SHEET", x0 + 120, rows[2])
    label("DRAWN BY", x0, rows[1])
    label("CHECKED BY", x0 + 60, rows[1])
    label("SCALE", x0 + 120, rows[1])
    label("DATE", x0, rows[0])
    label("PROJECT", x0 + 60, rows[0])
    label("SIZE", x0 + 120, rows[0])
    msp.add_text(name.split("-")[-1], height=3, dxfattribs={"layer": "TITLE-TEXT", "style": "MUNAXA"}).set_placement(
        (x0 + 122, y0 + 2.5), align=TextEntityAlignment.LEFT
    )

    doc.set_modelspace_vport(height=height * 1.05, center=(width / 2, height / 2))
    doc.saveas(f"{name}.dxf")


if __name__ == "__main__":
    make("munaxa-docs-drawing-template-A3", 420, 297)
    make("munaxa-docs-drawing-template-A1", 841, 594)
