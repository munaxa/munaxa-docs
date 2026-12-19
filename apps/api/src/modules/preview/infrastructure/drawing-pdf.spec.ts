import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import { flattenDrawing } from '../domain/drawing';
import { DRAWING_FIELDS_KEY, drawingToPdf, stampDrawingFields } from './drawing-pdf';

const SHEET = flattenDrawing({
  units: 4,
  layers: {},
  blocks: {},
  entities: [
    {
      type: 'LWPOLYLINE',
      layer: '0',
      flag: 1,
      vertices: [
        { x: 0, y: 0 },
        { x: 420, y: 0 },
        { x: 420, y: 297 },
        { x: 0, y: 297 },
      ],
    },
    {
      type: 'TEXT',
      layer: '0',
      text: 'Pump room layout',
      textHeight: 5,
      startPoint: { x: 20, y: 270 },
      halign: 0,
      valign: 0,
    },
    {
      type: 'TEXT',
      layer: '0',
      text: 'Doc: {{DocNo}}',
      textHeight: 4,
      startPoint: { x: 250, y: 20 },
      halign: 0,
      valign: 0,
    },
  ],
});

describe('drawingToPdf', () => {
  it('draws an A3 sheet in millimetres at true size and records the field text instead of drawing it', async () => {
    const { pdf, text } = await drawingToPdf(SHEET, 4);
    const document = await PDFDocument.load(pdf);
    const page = document.getPages()[0];
    // 420 mm = 1190.55 pt, plus the 6 pt margin each side.
    expect(page?.getWidth()).toBeCloseTo(420 * (72 / 25.4) + 12, 0);
    expect(text).toContain('Pump room layout');
    expect(text).toContain('Doc: {{DocNo}}');
    const stored = document.catalog.lookupMaybe(PDFName.of(DRAWING_FIELDS_KEY), PDFHexString);
    const fields = JSON.parse(stored?.decodeText() ?? '[]') as { template: string }[];
    expect(fields.map((field) => field.template)).toEqual(['Doc: {{DocNo}}']);
    expect(pdf.includes(DRAWING_FIELDS_KEY)).toBe(true);
  });

  it('scales a drawing in metres to an A1 sheet', async () => {
    const { pdf } = await drawingToPdf(
      flattenDrawing({
        units: 6,
        layers: {},
        blocks: {},
        entities: [
          { type: 'LINE', layer: '0', startPoint: { x: 0, y: 0 }, endPoint: { x: 5000, y: 2000 } },
        ],
      }),
      6,
    );
    const page = (await PDFDocument.load(pdf)).getPages()[0];
    expect(Math.round(page?.getWidth() ?? 0)).toBe(Math.round(841 * (72 / 25.4)));
  });
});

describe('stampDrawingFields', () => {
  it('draws the fields filled, or as typed, and leaves other PDFs alone', async () => {
    const { pdf } = await drawingToPdf(SHEET, 4);
    const filled = await stampDrawingFields(pdf, { DocNo: 'DWG-0042-R2' });
    const typed = await stampDrawingFields(pdf, null);
    expect(filled.hadFields).toBe(true);
    expect(filled.pdf.length).toBeGreaterThan(pdf.length);
    expect(typed.pdf.length).toBeGreaterThan(pdf.length);
    const plain = Buffer.from(await (await PDFDocument.create()).save());
    expect(await stampDrawingFields(plain, { DocNo: 'x' })).toEqual({
      pdf: plain,
      hadFields: false,
    });
  });
});
