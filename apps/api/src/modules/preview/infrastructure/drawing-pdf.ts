import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument,
  type PDFFont,
  PDFHexString,
  PDFName,
  type PDFPage,
  degrees,
  rgb,
} from 'pdf-lib';

import { DOCUMENT_NUMBER_FIELDS } from '@edms/domain';

import type { DrawingPrimitive, TextAlign, TextBaseline } from '../domain/drawing';
import { fontFiles } from './document-footer';

/**
 * A flattened drawing (`domain/drawing.ts`) as a one-page PDF: the DWG rendition the viewer shows,
 * Print prints and the controlled-copy footer is drawn under.
 *
 * **Scale.** A drawing in millimetres that fits an A0 sheet is drawn at true size, 1 unit = 1 mm,
 * so a drawing made on the A3 or A1 template prints as that sheet. Anything else (a drawing
 * without units, which is often in metres, a site plan in metres, a part in inches, a sheet
 * bigger than A0) is scaled to fit an A1 sheet in its own orientation, so its text stays legible.
 *
 * **Document number fields.** Text holding `{{DocNo}}`, `{{Revision}}` … is not drawn here: the
 * rendition is made once, when the drawing is uploaded, and the values exist only once a revision
 * is approved. Each such text is recorded instead — page position, size, angle, alignment and the
 * text with its fields — in the PDF's catalogue under `/MunaxaDocsFields`, and
 * {@link stampDrawingFields} draws it every time the PDF is served: with the approved values on an
 * approved revision, as typed (`{{DocNo}}`) on a draft. The rendition is saved without object
 * streams so the stream endpoint can tell a drawing from any other PDF by looking for the key.
 *
 * As with Word, Excel and PowerPoint, a drawing whose authors placed the fields gets no standard
 * footer band: their title block or footer strip (the Docs drawing templates have one) already
 * carries the number.
 */

const MM = 72 / 25.4;
/** A0 landscape, millimetres: the largest sheet drawn at true size. */
const A0 = { long: 1189, short: 841 };
/** A1, millimetres: the sheet anything else is fitted to. */
const A1 = { long: 841, short: 594 };
/** Space kept round the drawing, points. */
const MARGIN = 6;
const INK = rgb(0, 0, 0);
const TINT = rgb(0.85, 0.85, 0.85);
const LINE_WIDTH = 0.35;

export const DRAWING_FIELDS_KEY = 'MunaxaDocsFields';

export interface DrawingField {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  /** Degrees, counter-clockwise. */
  readonly rotation: number;
  readonly widthFactor: number;
  readonly align: TextAlign;
  readonly baseline: TextBaseline;
  /** The text as typed, fields included: `Doc. No.: {{DocNo}}`. */
  readonly template: string;
}

const FIELD = /\{\{\s*([A-Za-z]+)\s*\}\}/g;
const KNOWN_FIELDS = new Set(DOCUMENT_NUMBER_FIELDS.map((field) => field.toLowerCase()));

function hasField(value: string): boolean {
  return [...value.matchAll(FIELD)].some((match) =>
    KNOWN_FIELDS.has((match[1] ?? '').toLowerCase()),
  );
}

/** `$INSUNITS` 4 is millimetres; 0 (no units) is not trusted, since metre plans often carry it. */
function isMillimetres(units: number): boolean {
  return units === 4;
}

export async function drawingToPdf(
  primitives: readonly DrawingPrimitive[],
  units: number,
): Promise<{ readonly pdf: Buffer; readonly text: string }> {
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  const font = await document.embedFont(fontFiles().regular, { subset: true });

  const bounds = boundsOf(primitives, font);
  const width = Math.max(bounds.maxX - bounds.minX, 1);
  const height = Math.max(bounds.maxY - bounds.minY, 1);
  const landscape = width >= height;
  let scale: number;
  if (
    isMillimetres(units) &&
    Math.max(width, height) <= A0.long &&
    Math.min(width, height) <= A0.short
  ) {
    scale = MM;
  } else {
    const sheetW = (landscape ? A1.long : A1.short) * MM - 2 * MARGIN;
    const sheetH = (landscape ? A1.short : A1.long) * MM - 2 * MARGIN;
    scale = Math.min(sheetW / width, sheetH / height);
  }
  const page = document.addPage([width * scale + 2 * MARGIN, height * scale + 2 * MARGIN]);
  const toPage = (x: number, y: number): [number, number] => [
    (x - bounds.minX) * scale + MARGIN,
    (y - bounds.minY) * scale + MARGIN,
  ];

  const fields: DrawingField[] = [];
  const words: string[] = [];
  for (const primitive of primitives) {
    if (primitive.kind === 'path') {
      drawPath(page, primitive, toPage);
      continue;
    }
    const [x, y] = toPage(primitive.x, primitive.y);
    const placed = {
      x,
      y,
      size: primitive.height * scale,
      rotation: (primitive.rotation * 180) / Math.PI,
      widthFactor: primitive.widthFactor,
      align: primitive.align,
      baseline: primitive.baseline,
    };
    words.push(primitive.value);
    if (hasField(primitive.value)) {
      fields.push({ ...placed, template: primitive.value });
      continue;
    }
    drawText(page, font, primitive.value, placed);
  }

  if (fields.length > 0) {
    document.catalog.set(
      PDFName.of(DRAWING_FIELDS_KEY),
      PDFHexString.fromText(JSON.stringify(fields)),
    );
  }
  const pdf = Buffer.from(await document.save({ useObjectStreams: false }));
  return { pdf, text: words.join('\n') };
}

/**
 * Draws a drawing rendition's recorded fields: filled with `values` (by field name, any case) on
 * an approved revision, as typed when `values` is null. A PDF without fields comes back as it was.
 */
export async function stampDrawingFields(
  rendition: Buffer,
  values: Readonly<Record<string, string>> | null,
): Promise<{ readonly pdf: Buffer; readonly hadFields: boolean }> {
  const unchanged = { pdf: rendition, hadFields: false };
  if (!rendition.includes(DRAWING_FIELDS_KEY)) {
    return unchanged;
  }
  const document = await PDFDocument.load(rendition, { ignoreEncryption: true });
  const stored = document.catalog.lookupMaybe(PDFName.of(DRAWING_FIELDS_KEY), PDFHexString);
  const page = document.getPages()[0];
  if (stored === undefined || page === undefined) {
    return unchanged;
  }
  let fields: DrawingField[];
  try {
    fields = JSON.parse(stored.decodeText()) as DrawingField[];
  } catch {
    return unchanged;
  }
  document.registerFontkit(fontkit);
  const font = await document.embedFont(fontFiles().regular, { subset: true });
  const byName = new Map(
    Object.entries(values ?? {}).map(([name, value]) => [name.toLowerCase(), value]),
  );
  for (const field of fields) {
    const filled = field.template.replace(FIELD, (match, name: string) =>
      values === null ? match : (byName.get(name.toLowerCase()) ?? match),
    );
    drawText(page, font, filled, field);
  }
  return {
    pdf: Buffer.from(await document.save({ useObjectStreams: false })),
    hadFields: fields.length > 0,
  };
}

function drawPath(
  page: PDFPage,
  primitive: Extract<DrawingPrimitive, { kind: 'path' }>,
  toPage: (x: number, y: number) => [number, number],
): void {
  const [first, ...rest] = primitive.points.map(([x, y]) => toPage(x, y));
  if (first === undefined) {
    return;
  }
  // pdf-lib's SVG path flips y; pages here are y-up already, so build the path in page space
  // and draw it with the origin at the top-left and y negated.
  const height = page.getHeight();
  const svg =
    `M ${fmt(first[0])} ${fmt(height - first[1])} ` +
    rest.map(([x, y]) => `L ${fmt(x)} ${fmt(height - y)}`).join(' ') +
    (primitive.closed ? ' Z' : '');
  if (primitive.fill === undefined) {
    page.drawSvgPath(svg, { x: 0, y: height, borderColor: INK, borderWidth: LINE_WIDTH });
  } else {
    page.drawSvgPath(svg, {
      x: 0,
      y: height,
      color: primitive.fill === 'solid' ? INK : TINT,
      borderWidth: 0,
    });
  }
}

function drawText(
  page: PDFPage,
  font: PDFFont,
  value: string,
  placed: Omit<DrawingField, 'template'>,
): void {
  if (placed.size < 0.5 || value.trim() === '') {
    return;
  }
  // Plex's cap height and descent, as fractions of the size: close enough to place a baseline.
  const ascent = 0.72;
  const descent = 0.22;
  const width = safeWidth(font, value, placed.size) * placed.widthFactor;
  const dx = placed.align === 'left' ? 0 : placed.align === 'center' ? -width / 2 : -width;
  const dy =
    placed.baseline === 'top'
      ? -ascent * placed.size
      : placed.baseline === 'middle'
        ? (-ascent * placed.size) / 2
        : placed.baseline === 'bottom'
          ? descent * placed.size
          : 0;
  const angle = (placed.rotation * Math.PI) / 180;
  const x = placed.x + dx * Math.cos(angle) - dy * Math.sin(angle);
  const y = placed.y + dx * Math.sin(angle) + dy * Math.cos(angle);
  try {
    page.drawText(value, {
      x,
      y,
      size: placed.size,
      font,
      color: INK,
      rotate: degrees(placed.rotation),
    });
  } catch {
    // A character the font cannot encode is not worth failing a whole drawing over.
  }
}

function safeWidth(font: PDFFont, value: string, size: number): number {
  try {
    return font.widthOfTextAtSize(value, size);
  } catch {
    return value.length * size * 0.5;
  }
}

function boundsOf(
  primitives: readonly DrawingPrimitive[],
  font: PDFFont,
): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const include = (x: number, y: number): void => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e12 || Math.abs(y) > 1e12) {
      return;
    }
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const primitive of primitives) {
    if (primitive.kind === 'path') {
      for (const [x, y] of primitive.points) {
        include(x, y);
      }
    } else {
      // The text's box, from its alignment point, in its own rotated frame. A field is measured
      // as a long value, so the filled text still fits the page.
      const measured = primitive.value.replace(FIELD, 'QMS-ENG-DWG-2026-00000-R00');
      const width = safeWidth(font, measured, primitive.height) * primitive.widthFactor;
      const left =
        primitive.align === 'left' ? 0 : primitive.align === 'center' ? -width / 2 : -width;
      const h = primitive.height;
      const bottom =
        primitive.baseline === 'top' ? -h : primitive.baseline === 'middle' ? -h / 2 : 0;
      const cos = Math.cos(primitive.rotation);
      const sin = Math.sin(primitive.rotation);
      for (const [u, v] of [
        [left, bottom],
        [left + width, bottom],
        [left, bottom + h],
        [left + width, bottom + h],
      ] as const) {
        include(primitive.x + u * cos - v * sin, primitive.y + u * sin + v * cos);
      }
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  }
  return { minX, minY, maxX, maxY };
}

function fmt(value: number): string {
  return value.toFixed(3);
}
