import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFFont, type PDFPage, degrees, rgb } from 'pdf-lib';

/**
 * The controlled-copy footer: the document's number and revision on every page of an approved
 * document, so whoever holds the paper can read it and find the document in Docs.
 *
 * ```
 * ───────────────────────────────────────────────────────────────
 * Doc. No.: QMS-HR-F-2026-0042-R2                     Page 1 / 3
 * Controlled copy from Munaxa Docs
 * ```
 *
 * Drawn at serve time on the PDF rendition, exactly like the watermark (`watermark.ts`), never
 * into the stored file: the original keeps its bytes, its checksum and every signature over it,
 * and the footer is always the revision being served — a new revision approved tomorrow prints
 * its own label tomorrow with nothing to regenerate.
 *
 * **A band below the page, not a stamp on it.** The footer goes in a strip added under each page
 * (the page box grows by {@link BAND_HEIGHT}), so it can never cover the company's own footer, a
 * signature line or a table that runs to the edge. Printers scale the slightly taller page to the
 * paper. The band is painted white first, because content a producer left outside the old page box
 * would otherwise show through the new area.
 *
 * **Both languages, one embedded font.** IBM Plex Sans Arabic (OFL, `assets/fonts`) carries Arabic
 * and Latin. fontkit shapes Arabic and returns it right to left, so each run is drawn whole and
 * the runs are placed right to left by hand: a footer is three fixed sentences, not paragraphs,
 * so a full bidi pass would be machinery for nothing. "Munaxa" stays in Latin letters in Arabic.
 */

export interface DocumentFooterStamp {
  /** What the footer prints: `printedDocumentReference(number, revisionLabel)`. */
  readonly reference: string;
  /** The reader's language. Anything but Arabic is English. */
  readonly locale: string;
}

/** The strip added under each page, in points (about 12 mm). */
export const BAND_HEIGHT = 34;

const INK = rgb(0.12, 0.16, 0.22);
const MUTED = rgb(0.29, 0.33, 0.39);
const RULE = rgb(0.12, 0.16, 0.22);

const FONT_DIRECTORY = resolve(__dirname, '..', '..', '..', '..', 'assets', 'fonts');

let fontCache: { regular: Buffer; semiBold: Buffer } | null = null;

export function fontFiles(): { regular: Buffer; semiBold: Buffer } {
  fontCache ??= {
    regular: readFileSync(resolve(FONT_DIRECTORY, 'IBMPlexSansArabic-Regular.ttf')),
    semiBold: readFileSync(resolve(FONT_DIRECTORY, 'IBMPlexSansArabic-SemiBold.ttf')),
  };
  return fontCache;
}

interface Copy {
  readonly rtl: boolean;
  /** Line 1's label; the number is drawn as its own run beside it. */
  readonly number: { readonly label: string };
  /** Line 2: the Arabic sentence and the Latin product name as separate runs. */
  readonly note: { readonly text: string; readonly product: string };
  /** The page counter's runs, in reading order. */
  readonly page: (index: number, count: number) => readonly string[];
}

const ENGLISH: Copy = {
  rtl: false,
  number: { label: 'Doc. No.:' },
  note: { text: 'Controlled copy from', product: 'Munaxa Docs' },
  page: (index, count) => [`Page ${String(index)} / ${String(count)}`],
};

const ARABIC: Copy = {
  rtl: true,
  number: { label: 'رقم الوثيقة:' },
  note: { text: 'نسخة مضبوطة من', product: 'Munaxa Docs' },
  // "Page 1 of 3", in words: a bare "1 / 3" reverses in a right-to-left line.
  page: (index, count) => ['صفحة', String(index), 'من', String(count)],
};

export async function stampDocumentFooter(
  rendition: Buffer,
  stamp: DocumentFooterStamp,
): Promise<Buffer> {
  const document = await PDFDocument.load(rendition, { ignoreEncryption: true });
  document.registerFontkit(fontkit);
  const files = fontFiles();
  const regular = await document.embedFont(files.regular, { subset: true });
  const semiBold = await document.embedFont(files.semiBold, { subset: true });
  const copy = stamp.locale.toLowerCase().startsWith('ar') ? ARABIC : ENGLISH;

  const pages = document.getPages();
  pages.forEach((page, index) => {
    drawBand(
      page,
      { copy, reference: stamp.reference, regular, semiBold },
      index + 1,
      pages.length,
    );
  });
  return Buffer.from(await document.save());
}

interface Fonts {
  readonly copy: Copy;
  readonly reference: string;
  readonly regular: PDFFont;
  readonly semiBold: PDFFont;
}

/**
 * Grows the page box on the side that is the page's *visual* bottom and draws the band there.
 *
 * Everything below is laid out in visual coordinates — origin at the bottom-left of the page as
 * a reader sees it — and mapped into the page's own coordinates through its `/Rotate`, so a
 * landscape page stored rotated gets its footer along the edge the reader holds at the bottom.
 */
function drawBand(page: PDFPage, fonts: Fonts, index: number, count: number): void {
  const rotation = normalizedRotation(page.getRotation().angle);
  const box = page.getCropBox();
  const grown = { ...box };
  switch (rotation) {
    case 0:
      grown.y -= BAND_HEIGHT;
      grown.height += BAND_HEIGHT;
      break;
    case 90:
      grown.width += BAND_HEIGHT;
      break;
    case 180:
      grown.height += BAND_HEIGHT;
      break;
    case 270:
      grown.x -= BAND_HEIGHT;
      grown.width += BAND_HEIGHT;
      break;
  }
  page.setMediaBox(grown.x, grown.y, grown.width, grown.height);
  page.setCropBox(grown.x, grown.y, grown.width, grown.height);

  const visualWidth = rotation === 90 || rotation === 270 ? grown.height : grown.width;
  const toPage = (vx: number, vy: number): { x: number; y: number } => {
    switch (rotation) {
      case 90:
        return { x: grown.x + grown.width - vy, y: grown.y + vx };
      case 180:
        return { x: grown.x + grown.width - vx, y: grown.y + grown.height - vy };
      case 270:
        return { x: grown.x + vy, y: grown.y + grown.height - vx };
      default:
        return { x: grown.x + vx, y: grown.y + vy };
    }
  };

  // The band's ground: white, edge to edge.
  const a = toPage(0, 0);
  const b = toPage(visualWidth, BAND_HEIGHT);
  page.drawRectangle({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
    color: rgb(1, 1, 1),
  });

  const inset = Math.min(56, Math.max(18, visualWidth * 0.09));
  const left = inset;
  const right = visualWidth - inset;
  page.drawLine({
    start: toPage(left, BAND_HEIGHT - 3),
    end: toPage(right, BAND_HEIGHT - 3),
    thickness: 0.75,
    color: RULE,
  });

  const draw = (text: string, vx: number, vy: number, font: PDFFont, size: number, color = INK) => {
    const at = toPage(vx, vy);
    page.drawText(text, { x: at.x, y: at.y, size, font, color, rotate: degrees(rotation) });
  };

  const { copy, reference, regular, semiBold } = fonts;
  const gap = 3;
  const pageRuns = copy.page(index, count);
  const pageSize = 8;
  const pageWidth = runsWidth(pageRuns, regular, pageSize, gap);

  // The number may be long; it shrinks to fit beside the page counter rather than run over it.
  const room = right - left - pageWidth - 16;
  let numberSize = 9;
  const numberWidth = (size: number) =>
    semiBold.widthOfTextAtSize(copy.number.label, size) +
    gap +
    semiBold.widthOfTextAtSize(reference, size);
  while (numberSize > 5 && numberWidth(numberSize) > room) {
    numberSize -= 0.5;
  }
  const noteSize = 7;
  const lineOne = BAND_HEIGHT - 15;
  const lineTwo = BAND_HEIGHT - 25;

  if (copy.rtl) {
    // Right to left: the label at the right edge, the number to its left; the counter at the left.
    let x = right - semiBold.widthOfTextAtSize(copy.number.label, numberSize);
    draw(copy.number.label, x, lineOne, semiBold, numberSize);
    x -= gap + semiBold.widthOfTextAtSize(reference, numberSize);
    draw(reference, x, lineOne, semiBold, numberSize);

    x = right - regular.widthOfTextAtSize(copy.note.text, noteSize);
    draw(copy.note.text, x, lineTwo, regular, noteSize, MUTED);
    x -= gap + regular.widthOfTextAtSize(copy.note.product, noteSize);
    draw(copy.note.product, x, lineTwo, regular, noteSize, MUTED);

    x = left + pageWidth;
    for (const run of pageRuns) {
      x -= regular.widthOfTextAtSize(run, pageSize);
      draw(run, x, lineOne, regular, pageSize);
      x -= gap;
    }
    return;
  }

  let x = left;
  draw(copy.number.label, x, lineOne, semiBold, numberSize);
  x += semiBold.widthOfTextAtSize(copy.number.label, numberSize) + gap;
  draw(reference, x, lineOne, semiBold, numberSize);

  x = left;
  draw(copy.note.text, x, lineTwo, regular, noteSize, MUTED);
  x += regular.widthOfTextAtSize(copy.note.text, noteSize) + gap;
  draw(copy.note.product, x, lineTwo, regular, noteSize, MUTED);

  x = right - pageWidth;
  for (const run of pageRuns) {
    draw(run, x, lineOne, regular, pageSize);
    x += regular.widthOfTextAtSize(run, pageSize) + gap;
  }
}

function runsWidth(runs: readonly string[], font: PDFFont, size: number, gap: number): number {
  return (
    runs.reduce((sum, run) => sum + font.widthOfTextAtSize(run, size), 0) + gap * (runs.length - 1)
  );
}

/** `/Rotate` is a multiple of 90, possibly negative or past 360; anything else reads as upright. */
function normalizedRotation(angle: number): 0 | 90 | 180 | 270 {
  const value = ((Math.round(angle) % 360) + 360) % 360;
  return value === 90 || value === 180 || value === 270 ? value : 0;
}
