import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import { BAND_HEIGHT, stampDocumentFooter } from './document-footer';

async function samplePdf(): Promise<Buffer> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  document.addPage([595, 842]).drawText('Upright', { x: 40, y: 800, size: 12, font });
  const turned = document.addPage([595, 842]);
  turned.setRotation(degrees(90));
  turned.drawText('Landscape, stored turned', { x: 40, y: 800, size: 12, font });
  return Buffer.from(await document.save());
}

describe('stampDocumentFooter', () => {
  it('adds the band under every page without touching the page itself', async () => {
    const original = await samplePdf();
    const stamped = await stampDocumentFooter(original, {
      reference: 'QMS-HR-F-2026-0042-R2',
      locale: 'en',
    });

    const reloaded = await PDFDocument.load(stamped);
    expect(reloaded.getPageCount()).toBe(2);
    const [upright, turned] = reloaded.getPages();
    // Upright: the box grows downwards, so every original point keeps its place.
    expect(upright?.getMediaBox()).toEqual({
      x: 0,
      y: -BAND_HEIGHT,
      width: 595,
      height: 842 + BAND_HEIGHT,
    });
    // Turned a quarter clockwise: the reader's bottom is the stored right edge.
    expect(turned?.getMediaBox()).toEqual({ x: 0, y: 0, width: 595 + BAND_HEIGHT, height: 842 });
    expect(turned?.getCropBox()).toEqual(turned?.getMediaBox());
  });

  it('draws the Arabic footer with the embedded font rather than refusing', async () => {
    const stamped = await stampDocumentFooter(await samplePdf(), {
      reference: 'QMS-HR-F-2026-0042-R2',
      locale: 'ar',
    });
    expect(stamped.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await PDFDocument.load(stamped)).getPageCount()).toBe(2);
  });

  it('fits a very long number beside the page counter', async () => {
    const stamped = await stampDocumentFooter(await samplePdf(), {
      reference: `${'QMS-JO-AMM-QA-PROC-'.repeat(4)}2026-0042-R12`,
      locale: 'en',
    });
    expect((await PDFDocument.load(stamped)).getPageCount()).toBe(2);
  });
});
