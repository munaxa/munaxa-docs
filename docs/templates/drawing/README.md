# Drawing templates for Munaxa Docs

Blank drawing sheets with a border, a title block, and a clear strip along the bottom for the
Munaxa Docs controlled-copy footer.

| File | Sheet |
| --- | --- |
| `munaxa-docs-drawing-template-A3.dxf` | A3 landscape, 420 × 297 mm |
| `munaxa-docs-drawing-template-A1.dxf` | A1 landscape, 841 × 594 mm |

The files are DXF (R2013). AutoCAD, BricsCAD, DraftSight and LibreCAD open them directly; in
AutoCAD use **Save As → DWG** once and keep the DWG as the company template. (No free tool in this
build environment writes DWG reliably, so the source is DXF.)

## The variables

The title block already holds the Docs variables, in blue on layer `MUNAXA-DOCS-VARIABLES`:

| Variable | Becomes |
| --- | --- |
| `{{DocNo}}` | number and revision as printed, e.g. `QMS-HR-F-2026-0042-R2` |
| `{{Number}}` | the document number alone |
| `{{Revision}}` | the revision, e.g. `R2` (the first issue is `R0`) |
| `{{ApprovedDate}}` | the day this revision was approved, `dd/MM/yyyy` |
| `{{Title}}` | the document title in Docs |

Move them, restyle them, or draw your own title block and type the variables wherever you want:
they are plain text. The same variables work in Word, Excel and PowerPoint files.

## The footer strip

The bottom 12 mm inside the border is left empty. Munaxa Docs draws the controlled-copy footer
(document number, revision, page) there on the PDF copy it serves. The grey hint in the strip is on
a non-plotting layer (`MUNAXA-DOCS-HINT`), so it never prints.

## Regenerating

`python3 make_templates.py` (needs `pip install ezdxf`).
