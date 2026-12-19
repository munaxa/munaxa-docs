"""Blank drawing templates for Munaxa Docs: a border and a tall title block down the right-hand
side, the usual engineering layout (revisions, status, company, client, project, title, then
scale / date / drawn / checked and project no. / drawing no. / revision at the bottom).

Run:  python3 make_templates.py  (needs `pip install ezdxf`). Writes DXF R2013 files, which
AutoCAD, BricsCAD, DraftSight and LibreCAD open directly; in AutoCAD, Save As DWG once.

The cells Docs owns hold fields: {{Number}}, {{Revision}}, {{ApprovedDate}}, {{Title}} and
{{DocNo}}. Docs fills them on the approved copy, and refills them on every newly approved
revision; a drawing that uses the fields gets no extra footer band. Every other cell is the
company's to fill in.
"""

import ezdxf
from ezdxf.enums import TextEntityAlignment


def make(name: str, width: float, height: float) -> None:
    k = height / 297  # the A3 layout, scaled: 1 on A3, 2 on A1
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

    left, right, top, bottom = 20 * k, width - 10 * k, height - 10 * k, 10 * k
    msp.add_lwpolyline(
        [(0, 0), (width, 0), (width, height), (0, height)], close=True, dxfattribs={"layer": "TITLE-BLOCK", "color": 9}
    )
    msp.add_lwpolyline(
        [(left, bottom), (right, bottom), (right, top), (left, top)], close=True, dxfattribs={"layer": "BORDER"}
    )

    # The title block: a column down the right-hand side, the full height of the border.
    w = 90 * k
    x0, x1 = right - w, right
    block = {"layer": "TITLE-BLOCK"}
    msp.add_line((x0, bottom), (x0, top), dxfattribs={"layer": "BORDER"})

    def hline(y: float, a: float = 0, b: float = 90) -> None:
        msp.add_line((x0 + a * k, y), (x0 + b * k, y), dxfattribs=block)

    def vline(x: float, y_from: float, y_to: float) -> None:
        msp.add_line((x0 + x * k, y_from), (x0 + x * k, y_to), dxfattribs=block)

    def label(text: str, x: float, y: float) -> None:
        msp.add_text(text, height=1.6 * k, dxfattribs={"layer": "TITLE-TEXT", "style": "MUNAXA"}).set_placement(
            (x0 + (x + 1.2) * k, y - 2.4 * k), align=TextEntityAlignment.LEFT
        )

    def text(value: str, x: float, y: float, h: float, layer: str = "TITLE-TEXT", centre: bool = False) -> None:
        align = TextEntityAlignment.MIDDLE_CENTER if centre else TextEntityAlignment.LEFT
        msp.add_text(value, height=h * k, dxfattribs={"layer": layer, "style": "MUNAXA"}).set_placement(
            (x0 + x * k, y), align=align
        )

    def field(value: str, x: float, y: float, h: float, centre: bool = False) -> None:
        text(value, x, y, h, "MUNAXA-DOCS-VARIABLES", centre)

    # Bands from the bottom up, heights in A3 millimetres.
    y = bottom
    # Controlled-copy line: the standard footer, inside the block.
    band = 7 * k
    field("Doc. No.: {{DocNo}}", 2, y + band / 2 - 1 * k, 2.4)
    text("Controlled copy from Munaxa Docs", 88 - 37, y + band / 2 - 0.8 * k, 1.6)
    y += band
    hline(y)
    # Project no. | Drawing no. | Revision.
    band = 14 * k
    vline(22, y, y + band)
    vline(70, y, y + band)
    label("PROJECT NO.", 0, y + band)
    label("DRAWING NO.", 22, y + band)
    field("{{Number}}", 24, y + 3.5 * k, 3.2)
    label("REVISION", 70, y + band)
    field("{{Revision}}", 80, y + 5.5 * k, 2.6, centre=True)
    y += band
    hline(y)
    # Scale | Date | Drawn | Checked.
    band = 11 * k
    for x in (22, 48, 70):
        vline(x, y, y + band)
    label("SCALE", 0, y + band)
    label("DATE APPROVED", 22, y + band)
    field("{{ApprovedDate}}", 24, y + 2.5 * k, 2.6)
    label("DRAWN", 48, y + band)
    label("CHECKED", 70, y + band)
    y += band
    hline(y)
    # Title.
    band = 20 * k
    label("TITLE", 0, y + band)
    field("{{Title}}", 3, y + 8 * k, 3.6)
    y += band
    hline(y)
    # Site / project.
    band = 18 * k
    label("PROJECT / SITE", 0, y + band)
    y += band
    hline(y)
    # Architect / consultant.
    band = 20 * k
    label("CONSULTANT", 0, y + band)
    y += band
    hline(y)
    # Client.
    band = 20 * k
    label("CLIENT", 0, y + band)
    y += band
    hline(y)
    # Company: logo and address.
    band = 30 * k
    label("COMPANY", 0, y + band)
    text("Logo", 14, y + band / 2, 2.0, centre=True)
    msp.add_lwpolyline(
        [(x0 + 3 * k, y + 4 * k), (x0 + 25 * k, y + 4 * k), (x0 + 25 * k, y + 24 * k), (x0 + 3 * k, y + 24 * k)],
        close=True,
        dxfattribs={"layer": "TITLE-TEXT", "color": 8},
    )
    y += band
    hline(y)
    # Status.
    band = 11 * k
    label("STATUS", 0, y + band)
    y += band
    hline(y)
    # Revisions: the top row is the approved revision, filled by Docs; older rows by hand.
    row = 6 * k
    label("REV", 0, y + row)
    label("DESCRIPTION", 12, y + row)
    label("BY", 60, y + row)
    label("DATE", 70, y + row)
    rows_top = y + row * 5
    for x in (12, 60, 70):
        vline(x, y, rows_top)
    for i in range(1, 6):
        hline(y + row * i)
    first = y + row  # the row just above the header
    field("{{Revision}}", 6, first + row / 2, 1.6, centre=True)
    text("Approved in Munaxa Docs", 13.5, first + row / 2 - 0.8 * k, 1.8)
    field("{{ApprovedDate}}", 71, first + row / 2 - 0.8 * k, 1.8)
    label("NOTES", 0, top)
    hline(rows_top)

    doc.set_modelspace_vport(height=height * 1.05, center=(width / 2, height / 2))
    doc.saveas(f"{name}.dxf")


if __name__ == "__main__":
    make("munaxa-docs-drawing-template-A3", 420, 297)
    make("munaxa-docs-drawing-template-A1", 841, 594)
