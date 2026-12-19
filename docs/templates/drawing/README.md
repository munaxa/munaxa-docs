# Drawing templates for Munaxa Docs

Blank drawing sheets with a border and a tall title block down the right-hand side, the usual
engineering layout: notes, revisions, status, company and logo, client, consultant, project / site,
title, then scale, date approved, drawn, checked, and project no., drawing no., revision.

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

## What Docs fills in

On the approved copy, in the viewer and on Print, Docs fills the fields, and fills them again on
every newly approved revision:

- **Drawing no.** `{{Number}}`, **Revision** `{{Revision}}`, **Date approved** `{{ApprovedDate}}`
  and **Title** `{{Title}}`.
- The top row of the revision table: `{{Revision}}`, "Approved in Munaxa Docs", `{{ApprovedDate}}`.
  Older rows are the company's to fill in by hand.
- The bottom line of the block: `Doc. No.: {{DocNo}}` and "Controlled copy from Munaxa Docs".

Every other cell is the company's. Because the drawing carries the fields, Docs adds no extra footer
below the sheet. A drawing that uses no field at all gets the standard footer band instead.

## Regenerating

`python3 make_templates.py` (needs `pip install ezdxf`).
