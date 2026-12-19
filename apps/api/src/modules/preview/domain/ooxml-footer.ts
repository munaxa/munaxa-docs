import { type ZipLimits, ZipError, readZipEntries, writeZip } from './zip';

/**
 * The controlled-copy footer, written *into* an editable Word, Excel or PowerPoint file.
 *
 * The PDF footer (`document-footer.ts`) covers what Docs shows and prints. A person who downloads
 * the approved copy of a `.docx` to work from gets the same file back with the footer inside it,
 * so the number is still on the page when they print it from Word next month:
 *
 * ```
 * Doc. No.: QMS-HR-F-2026-0042-R2
 * Controlled copy from Munaxa Docs  |  Page 1 / 3
 * ```
 *
 * - **Word**: a locked content control (tag `munaxa-docs-footer`) added to every footer the
 *   document's sections use — appended to the company's own footer where there is one, in a new
 *   footer part where there is none — with live PAGE / NUMPAGES fields.
 * - **Excel**: the page footer of every worksheet (what Excel prints), in the left section for
 *   English and the right for Arabic, with `&P` / `&N`. Whatever the company had in that section
 *   follows on the next line.
 * - **PowerPoint**: a small text box along the bottom of every slide, with the slide number field.
 *
 * **The company's own design comes first.** A file may carry variables — `{{DocNo}}`,
 * `{{Number}}`, `{{Revision}}`, `{{ApprovedDate}}`, `{{Title}}` — typed wherever its authors want
 * them: a footer, a header, a title block, a cell, a slide. When any is present they are filled with
 * the approved values and nothing else is added; the standard footer above is only for files that
 * name no variable, so nothing leaves without its number either way. Word splits typed text across
 * runs freely (spell check, revision ids), so variables are matched across the text nodes of a
 * part, not within one.
 *
 * Restamping is idempotent: anything a previous stamp wrote is removed first, so a copy uploaded
 * again as the next revision carries exactly one footer, the new one.
 *
 * The stored file is never changed; this runs per download on the bytes being served. Archive
 * reading goes through the bounded reader (`zip.ts`), so a hostile file is refused exactly as the
 * preview pipeline refuses it. Legacy binary formats (`.doc`, `.xls`, `.ppt`) are not ZIP packages
 * and are not handled here.
 */

export const OOXML_WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const OOXML_SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const OOXML_SLIDES =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

export function isStampableOoxml(mimeType: string): boolean {
  return mimeType === OOXML_WORD || mimeType === OOXML_SHEET || mimeType === OOXML_SLIDES;
}

export interface OoxmlFooterStamp {
  readonly reference: string;
  readonly locale: string;
  /** What each variable becomes. */
  readonly values: FooterVariables;
}

/** The variables a company may place in its own files, by name (case does not matter). */
export interface FooterVariables {
  /** Number and revision as printed: `QMS-HR-F-2026-0042-R2`. */
  readonly DocNo: string;
  /** The document number alone. */
  readonly Number: string;
  /** The revision label: `R2`, `B`, `2.0`. */
  readonly Revision: string;
  /** The day this revision was approved, `dd/MM/yyyy` in the tenant's timezone. */
  readonly ApprovedDate: string;
  readonly Title: string;
}

/** `{{ DocNo }}`, spaces inside the braces allowed. */
const VARIABLE = /\{\{\s*([A-Za-z]+)\s*\}\}/g;

interface Copy {
  readonly rtl: boolean;
  readonly language: string;
  readonly label: string;
  /** The controlled-copy sentence, split so "Munaxa Docs" is its own Latin run. */
  readonly note: string;
  readonly product: string;
  readonly page: string;
  /** Between page number and count: "/" in English, "من" in Arabic. */
  readonly of: string;
}

const ENGLISH: Copy = {
  rtl: false,
  language: 'en-US',
  label: 'Doc. No.:',
  note: 'Controlled copy from',
  product: 'Munaxa Docs',
  page: 'Page',
  of: '/',
};

const ARABIC: Copy = {
  rtl: true,
  language: 'ar-JO',
  label: 'رقم الوثيقة:',
  note: 'نسخة مضبوطة من',
  product: 'Munaxa Docs',
  page: 'صفحة',
  of: 'من',
};

const SEPARATOR = '  |  ';

function copyFor(locale: string): Copy {
  return locale.toLowerCase().startsWith('ar') ? ARABIC : ENGLISH;
}

export function stampOoxmlFooter(
  bytes: Buffer,
  mimeType: string,
  stamp: OoxmlFooterStamp,
  limits: ZipLimits,
): Buffer {
  const entries = readZipEntries(bytes, () => true, limits);
  const parts = new Map<string, Buffer>();
  for (const entry of entries) {
    parts.set(entry.name, entry.content);
  }
  const copy = copyFor(stamp.locale);
  if (fillVariables(parts, mimeType, stamp.values) > 0) {
    return repack(entries, parts);
  }
  switch (mimeType) {
    case OOXML_WORD:
      stampWord(parts, copy, stamp.reference);
      break;
    case OOXML_SHEET:
      stampWorkbook(parts, copy, stamp.reference);
      break;
    case OOXML_SLIDES:
      stampPresentation(parts, copy, stamp.reference);
      break;
    default:
      throw new ZipError(`No in-file footer for ${mimeType}.`);
  }
  return repack(entries, parts);
}

function repack(entries: readonly { readonly name: string }[], parts: Map<string, Buffer>): Buffer {
  // Original order first, so `[Content_Types].xml` stays where the file had it; new parts last.
  const order = [...entries.map((entry) => entry.name)];
  for (const name of parts.keys()) {
    if (!order.includes(name)) {
      order.push(name);
    }
  }
  return writeZip(order.map((name) => ({ name, content: parts.get(name) ?? Buffer.alloc(0) })));
}

// --- Variables ----------------------------------------------------------------------------------

/** The parts whose text a company could have typed a variable into, per format. */
function variableParts(mimeType: string, name: string): string | null {
  if (mimeType === OOXML_WORD && /^word\/(?:document|header\d*|footer\d*)\.xml$/.test(name)) {
    return 'w:t';
  }
  if (
    mimeType === OOXML_SLIDES &&
    /^ppt\/(?:slides\/slide|slideLayouts\/slideLayout|slideMasters\/slideMaster)\d+\.xml$/.test(
      name,
    )
  ) {
    return 'a:t';
  }
  if (
    mimeType === OOXML_SHEET &&
    (name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(name))
  ) {
    return 't';
  }
  return null;
}

/** Fills every variable in every part that can hold one. Returns how many were filled. */
function fillVariables(
  parts: Map<string, Buffer>,
  mimeType: string,
  values: FooterVariables,
): number {
  const byName = new Map<string, string>(
    Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]),
  );
  let filled = 0;
  for (const name of [...parts.keys()]) {
    const tag = variableParts(mimeType, name);
    if (tag === null) {
      continue;
    }
    const original = text(parts, name);
    if (!original.includes('{')) {
      continue;
    }
    let result = fillAcrossTextNodes(original, tag, byName);
    let count = result.count;
    if (tag === 't') {
      // An Excel header or footer is one plain string, not text nodes.
      const footers = fillHeaderFooterStrings(result.xml, byName);
      count += footers.count;
      result = { xml: footers.xml, count };
    }
    if (count > 0) {
      filled += count;
      parts.set(name, Buffer.from(result.xml, 'utf8'));
    }
  }
  return filled;
}

/**
 * Replaces variables in the concatenated text of a part's text nodes, wherever the node
 * boundaries fall. A variable split over three runs is rebuilt in the first and removed from the
 * other two, so each run keeps its own formatting.
 */
export function fillAcrossTextNodes(
  source: string,
  tag: string,
  values: ReadonlyMap<string, string>,
): { readonly xml: string; readonly count: number } {
  const pattern = new RegExp(
    `<${tag.replace(':', '\\:')}(\\s[^>]*)?>([^<]*)</${tag.replace(':', '\\:')}>`,
    'g',
  );
  const nodes = [...source.matchAll(pattern)].map((match) => ({
    index: match.index,
    length: match[0].length,
    attributes: match[1] ?? '',
    text: unxml(match[2] ?? ''),
  }));
  if (nodes.length === 0) {
    return { xml: source, count: 0 };
  }
  const starts: number[] = [];
  let offset = 0;
  for (const node of nodes) {
    starts.push(offset);
    offset += node.text.length;
  }
  const joined = nodes.map((node) => node.text).join('');
  const matches = [...joined.matchAll(VARIABLE)].filter((match) =>
    values.has((match[1] ?? '').toLowerCase()),
  );
  if (matches.length === 0) {
    return { xml: source, count: 0 };
  }
  const texts = nodes.map((node) => node.text);
  const nodeAt = (position: number): number => {
    let found = 0;
    for (let index = 0; index < starts.length; index += 1) {
      if ((starts[index] ?? 0) <= position) {
        found = index;
      }
    }
    return found;
  };
  // Right to left, so every earlier offset still points where it did.
  for (const match of [...matches].reverse()) {
    const start = match.index;
    const end = start + match[0].length;
    const first = nodeAt(start);
    const last = nodeAt(end - 1);
    const value = values.get((match[1] ?? '').toLowerCase()) ?? '';
    const firstText = texts[first] ?? '';
    const firstStart = starts[first] ?? 0;
    if (first === last) {
      texts[first] =
        firstText.slice(0, start - firstStart) + value + firstText.slice(end - firstStart);
      continue;
    }
    texts[first] = firstText.slice(0, start - firstStart) + value;
    for (let index = first + 1; index < last; index += 1) {
      texts[index] = '';
    }
    const lastText = texts[last] ?? '';
    texts[last] = lastText.slice(end - (starts[last] ?? 0));
  }
  let output = source;
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index];
    if (node === undefined || texts[index] === node.text) {
      continue;
    }
    let attributes = node.attributes;
    if (tag === 'w:t' && !attributes.includes('xml:space')) {
      attributes = `${attributes} xml:space="preserve"`;
    }
    const replacement = `<${tag}${attributes}>${xml(texts[index] ?? '')}</${tag}>`;
    output = output.slice(0, node.index) + replacement + output.slice(node.index + node.length);
  }
  return { xml: output, count: matches.length };
}

function fillHeaderFooterStrings(
  source: string,
  values: ReadonlyMap<string, string>,
): { readonly xml: string; readonly count: number } {
  let count = 0;
  const output = source.replace(
    /<(oddHeader|oddFooter|evenHeader|evenFooter|firstHeader|firstFooter)>([^<]*)<\/\1>/g,
    (whole, kind: string, body: string) => {
      const filled = unxml(body).replace(VARIABLE, (match, name: string) => {
        const value = values.get(name.toLowerCase());
        if (value === undefined) {
          return match;
        }
        count += 1;
        // `&` starts a formatting code in an Excel header or footer.
        return value.replace(/&/g, '&&');
      });
      return filled === unxml(body) ? whole : `<${kind}>${xml(filled)}</${kind}>`;
    },
  );
  return { xml: output, count };
}

// --- Word ---------------------------------------------------------------------------------------

const WORD_FOOTER_TAG = 'munaxa-docs-footer';
const WORD_FOOTER_PART = 'word/footerMunaxaDocs.xml';
const WORD_FOOTER_REL_ID = 'rIdMunaxaDocsFooter';
const WORD_FOOTER_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer';
const WORD_FOOTER_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml';
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Any earlier stamp: the content control this file writes, whole. */
const WORD_PREVIOUS_STAMP = new RegExp(
  `<w:sdt>(?:(?!<w:sdt>)[\\s\\S])*?w:val="${WORD_FOOTER_TAG}"[\\s\\S]*?</w:sdtContent></w:sdt>`,
  'g',
);

function stampWord(parts: Map<string, Buffer>, copy: Copy, reference: string): void {
  const main = mainPart(parts, 'word/document.xml');
  const documentXml = text(parts, main);
  const relsName = relsFor(main);
  let rels = parts.has(relsName) ? text(parts, relsName) : emptyRelationships();
  const directory = main.slice(0, main.lastIndexOf('/') + 1);
  const settings = parts.has(`${directory}settings.xml`)
    ? text(parts, `${directory}settings.xml`)
    : '';
  const evenAndOdd = /<w:evenAndOddHeaders(?:\s*\/>|\s+w:val="(?:1|true|on)")/.test(settings);
  const block = wordFooterBlock(copy, reference);

  const targets = relationshipTargets(rels);
  const appendedTo = new Set<string>();
  let needsOwnPart = false;

  const stamped = documentXml.replace(
    /<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g,
    (section) => {
      const references = new Map<string, string>();
      for (const match of section.matchAll(/<w:footerReference\b[^>]*?\/>/g)) {
        const type = attribute(match[0], 'w:type') ?? 'default';
        const id = attribute(match[0], 'r:id');
        if (id !== null) {
          references.set(type, id);
        }
      }
      const titlePage = /<w:titlePg(?:\s*\/>|\s+w:val="(?:1|true|on)")/.test(section);
      const wanted = ['default', ...(titlePage ? ['first'] : []), ...(evenAndOdd ? ['even'] : [])];
      const missing: string[] = [];
      for (const type of wanted) {
        const id = references.get(type);
        const target = id === undefined ? undefined : targets.get(id);
        if (target === undefined) {
          missing.push(type);
          continue;
        }
        const part = resolvePart(directory, target);
        if (part === WORD_FOOTER_PART) {
          // A copy of a copy: our own part from the last stamp is written afresh below.
          needsOwnPart = true;
          continue;
        }
        appendedTo.add(part);
      }
      if (missing.length === 0) {
        return section;
      }
      needsOwnPart = true;
      const added = missing
        .map((type) => `<w:footerReference w:type="${type}" r:id="${WORD_FOOTER_REL_ID}"/>`)
        .join('');
      if (section.endsWith('/>')) {
        return `${section.slice(0, -2)}>${added}</w:sectPr>`;
      }
      const open = section.indexOf('>') + 1;
      return `${section.slice(0, open)}${added}${section.slice(open)}`;
    },
  );

  for (const part of appendedTo) {
    if (part === WORD_FOOTER_PART || !parts.has(part)) {
      continue;
    }
    const footer = text(parts, part).replace(WORD_PREVIOUS_STAMP, '');
    const close = footer.lastIndexOf('</w:ftr>');
    if (close < 0) {
      continue;
    }
    parts.set(part, Buffer.from(`${footer.slice(0, close)}${block}${footer.slice(close)}`, 'utf8'));
  }

  if (needsOwnPart) {
    parts.set(
      WORD_FOOTER_PART,
      Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr xmlns:w="${W_NS}" xmlns:r="${R_NS}">${block}</w:ftr>`,
        'utf8',
      ),
    );
    if (!rels.includes(`Id="${WORD_FOOTER_REL_ID}"`)) {
      const target = WORD_FOOTER_PART.slice(directory.length);
      rels = rels.replace(
        '</Relationships>',
        `<Relationship Id="${WORD_FOOTER_REL_ID}" Type="${WORD_FOOTER_REL_TYPE}" Target="${target}"/></Relationships>`,
      );
      parts.set(relsName, Buffer.from(rels, 'utf8'));
    }
    addOverride(parts, `/${WORD_FOOTER_PART}`, WORD_FOOTER_CONTENT_TYPE);
  }
  parts.set(main, Buffer.from(stamped, 'utf8'));
}

function wordFooterBlock(copy: Copy, reference: string): string {
  const bidi = copy.rtl ? '<w:bidi/>' : '';
  const run = (value: string, options: { bold?: boolean; muted?: boolean; rtl?: boolean } = {}) =>
    `<w:r><w:rPr>${options.bold === true ? '<w:b/><w:bCs/>' : ''}<w:color w:val="${options.muted === true ? '4B5563' : '1F2937'}"/><w:sz w:val="${options.bold === true ? '18' : '15'}"/><w:szCs w:val="${options.bold === true ? '18' : '15'}"/>${options.rtl === true ? '<w:rtl/>' : ''}<w:lang w:val="${options.rtl === true ? copy.language : 'en-US'}" w:bidi="${copy.language}"/></w:rPr><w:t xml:space="preserve">${xml(value)}</w:t></w:r>`;
  const field = (instruction: string) =>
    `<w:fldSimple w:instr=" ${instruction} ">${run('1', { muted: true })}</w:fldSimple>`;
  const lineOne =
    `<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="6" w:space="4" w:color="1F2937"/></w:pBdr>${bidi}<w:spacing w:before="120" w:after="0"/></w:pPr>` +
    `${run(`${copy.label} `, { bold: true, rtl: copy.rtl })}${run(reference, { bold: true })}</w:p>`;
  const lineTwo =
    `<w:p><w:pPr>${bidi}<w:spacing w:before="0" w:after="0"/></w:pPr>` +
    `${run(`${copy.note} `, { muted: true, rtl: copy.rtl })}${run(copy.product, { muted: true })}` +
    `${run(`${SEPARATOR}${copy.page} `, { muted: true, rtl: copy.rtl })}${field('PAGE')}` +
    `${run(` ${copy.of} `, { muted: true, rtl: copy.rtl })}${field('NUMPAGES')}</w:p>`;
  return (
    `<w:sdt><w:sdtPr><w:alias w:val="Munaxa Docs"/><w:tag w:val="${WORD_FOOTER_TAG}"/>` +
    `<w:lock w:val="sdtContentLocked"/></w:sdtPr><w:sdtContent>${lineOne}${lineTwo}</w:sdtContent></w:sdt>`
  );
}

// --- Excel --------------------------------------------------------------------------------------

/** CT_Worksheet children that must come after `headerFooter`, in schema order. */
const AFTER_HEADER_FOOTER = [
  'rowBreaks',
  'colBreaks',
  'customProperties',
  'cellWatches',
  'ignoredErrors',
  'smartTags',
  'drawing',
  'legacyDrawing',
  'legacyDrawingHF',
  'drawingHF',
  'picture',
  'oleObjects',
  'controls',
  'webPublishItems',
  'tableParts',
  'extLst',
];

/** Excel's own ceiling on one header or footer string. */
const EXCEL_FOOTER_LIMIT = 255;

function stampWorkbook(parts: Map<string, Buffer>, copy: Copy, reference: string): void {
  const ours = excelFooterText(copy, reference);
  const section = copy.rtl ? 'R' : 'L';
  for (const name of [...parts.keys()]) {
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(name)) {
      continue;
    }
    parts.set(name, Buffer.from(stampSheet(text(parts, name), ours, section), 'utf8'));
  }
}

function stampSheet(sheet: string, ours: string, section: 'L' | 'R'): string {
  const existing = /<headerFooter\b[^>]*?(?:\/>|>[\s\S]*?<\/headerFooter>)/.exec(sheet);
  if (existing === null) {
    const element = `<headerFooter><oddFooter>${xml(ours.length > 0 ? `&${section}${ours}` : '')}</oddFooter></headerFooter>`;
    return insertBefore(sheet, element, AFTER_HEADER_FOOTER, '</worksheet>');
  }
  let block = existing[0];
  if (block.endsWith('/>')) {
    block = `${block.slice(0, -2)}></headerFooter>`;
  }
  const kinds = ['oddFooter'];
  if (/differentFirst="(?:1|true)"/.test(block)) {
    kinds.push('firstFooter');
  }
  if (/differentOddEven="(?:1|true)"/.test(block)) {
    kinds.push('evenFooter');
  }
  for (const kind of kinds) {
    const pattern = new RegExp(`<${kind}>([\\s\\S]*?)</${kind}>|<${kind}\\s*/>`);
    const found = pattern.exec(block);
    const current = found?.[1] === undefined ? '' : unxml(found[1]);
    const next = `<${kind}>${xml(mergeExcelFooter(current, ours, section))}</${kind}>`;
    if (found !== null) {
      block = block.replace(found[0], next);
    } else {
      block = insertExcelFooter(block, kind, next);
    }
  }
  return sheet.replace(existing[0], block);
}

/** `headerFooter`'s own children are ordered odd header/footer, even, first. */
function insertExcelFooter(block: string, kind: string, element: string): string {
  const order = [
    'oddHeader',
    'oddFooter',
    'evenHeader',
    'evenFooter',
    'firstHeader',
    'firstFooter',
  ];
  const later = order.slice(order.indexOf(kind) + 1);
  return insertBefore(block, element, later, '</headerFooter>');
}

function excelFooterText(copy: Copy, reference: string): string {
  const escaped = (value: string) => value.replace(/&/g, '&&');
  return (
    `&B${escaped(`${copy.label} ${reference}`)}&B\n` +
    `${escaped(`${copy.note} ${copy.product}${SEPARATOR}${copy.page} `)}&P ${escaped(copy.of)} &N`
  );
}

/**
 * Puts ours in its section and keeps the company's: what was there follows on the next line, as
 * long as Excel's limit allows. A previous stamp of ours (recognised by the product name) is
 * dropped first.
 */
function mergeExcelFooter(current: string, ours: string, section: 'L' | 'R'): string {
  const sections = splitExcelSections(current);
  const previous = (sections.get(section) ?? '')
    .split('\n')
    .filter((line) => !line.includes('Munaxa Docs') && !/^&B.*&B$/.test(line))
    .join('\n')
    .trim();
  let mine = ours;
  if (previous !== '' && ours.length + previous.length + 1 <= EXCEL_FOOTER_LIMIT) {
    mine = `${ours}\n${previous}`;
  }
  sections.set(section, mine);
  const joined = ['L', 'C', 'R']
    .filter((key) => (sections.get(key) ?? '') !== '')
    .map((key) => `&${key}${sections.get(key) ?? ''}`)
    .join('');
  return joined.length <= EXCEL_FOOTER_LIMIT ? joined : `&${section}${ours}`;
}

/** Splits `&Lleft&Ccentre&Rright` into its sections, honouring `&&` as a literal ampersand. */
function splitExcelSections(value: string): Map<string, string> {
  const sections = new Map<string, string>();
  let key = 'C';
  let buffer = '';
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    const nextChar = value[index + 1];
    if (char === '&' && nextChar === '&') {
      buffer += '&&';
      index += 1;
      continue;
    }
    if (char === '&' && (nextChar === 'L' || nextChar === 'C' || nextChar === 'R')) {
      sections.set(key, (sections.get(key) ?? '') + buffer);
      buffer = '';
      key = nextChar;
      index += 1;
      continue;
    }
    buffer += char ?? '';
  }
  sections.set(key, (sections.get(key) ?? '') + buffer);
  return sections;
}

// --- PowerPoint ---------------------------------------------------------------------------------

const SLIDE_FOOTER_NAME = 'Munaxa Docs footer';
/** A fixed field identifier: PowerPoint wants a GUID, not a unique one per file. */
const SLIDE_NUMBER_FIELD_ID = '{6E0B4F3A-2C7D-4E8B-9A51-3D2F6C8E1B47}';
const EMU_PER_INCH = 914400;

function stampPresentation(parts: Map<string, Buffer>, copy: Copy, reference: string): void {
  const presentation = parts.has('ppt/presentation.xml') ? text(parts, 'ppt/presentation.xml') : '';
  const size = /<p:sldSz\b[^>]*?\/>/.exec(presentation)?.[0] ?? '';
  const width = Number(attribute(size, 'cx') ?? 12192000);
  const height = Number(attribute(size, 'cy') ?? 6858000);
  const slides = [...parts.keys()].filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  for (const name of slides) {
    const slide = text(parts, name).replace(
      new RegExp(`<p:sp>(?:(?!<p:sp>)[\\s\\S])*?name="${SLIDE_FOOTER_NAME}"[\\s\\S]*?</p:sp>`, 'g'),
      '',
    );
    const ids = [...slide.matchAll(/<p:cNvPr\b[^>]*?\bid="(\d+)"/g)].map((match) =>
      Number(match[1]),
    );
    const id = Math.max(1, ...ids) + 1;
    const close = slide.lastIndexOf('</p:spTree>');
    if (close < 0) {
      continue;
    }
    const shape = slideFooterShape(copy, reference, id, width, height, slides.length);
    parts.set(name, Buffer.from(`${slide.slice(0, close)}${shape}${slide.slice(close)}`, 'utf8'));
  }
}

function slideFooterShape(
  copy: Copy,
  reference: string,
  id: number,
  width: number,
  height: number,
  total: number,
): string {
  const boxHeight = Math.round(EMU_PER_INCH * 0.42);
  const x = Math.round(width * 0.04);
  const y = Math.max(0, height - boxHeight - Math.round(EMU_PER_INCH * 0.06));
  const align = copy.rtl ? 'r' : 'l';
  const run = (value: string, options: { bold?: boolean; muted?: boolean; latin?: boolean } = {}) =>
    `<a:r><a:rPr lang="${options.latin === true ? 'en-US' : copy.language}" sz="${options.bold === true ? '900' : '750'}" b="${options.bold === true ? '1' : '0'}" dirty="0"><a:solidFill><a:srgbClr val="${options.muted === true ? '4B5563' : '1F2937'}"/></a:solidFill></a:rPr><a:t>${xml(value)}</a:t></a:r>`;
  const paragraph = (body: string) =>
    `<a:p><a:pPr algn="${align}" rtl="${copy.rtl ? '1' : '0'}"/>${body}</a:p>`;
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${String(id)}" name="${SLIDE_FOOTER_NAME}"/><p:cNvSpPr txBox="1"/><p:nvPr userDrawn="1"/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${String(x)}" y="${String(y)}"/><a:ext cx="${String(width - 2 * x)}" cy="${String(boxHeight)}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="b"><a:noAutofit/></a:bodyPr><a:lstStyle/>` +
    paragraph(
      `${run(`${copy.label} `, { bold: true })}${run(reference, { bold: true, latin: true })}`,
    ) +
    paragraph(
      `${run(`${copy.note} `, { muted: true })}${run(copy.product, { muted: true, latin: true })}` +
        `${run(`${SEPARATOR}${copy.page} `, { muted: true })}` +
        `<a:fld id="${SLIDE_NUMBER_FIELD_ID}" type="slidenum"><a:rPr lang="en-US" sz="750" dirty="0"><a:solidFill><a:srgbClr val="4B5563"/></a:solidFill></a:rPr><a:t>‹#›</a:t></a:fld>` +
        `${run(` ${copy.of} ${String(total)}`, { muted: true })}`,
    ) +
    `</p:txBody></p:sp>`
  );
}

// --- Package plumbing ---------------------------------------------------------------------------

function text(parts: Map<string, Buffer>, name: string): string {
  const content = parts.get(name);
  if (content === undefined) {
    throw new ZipError(`The package has no ${name}.`);
  }
  return content.toString('utf8');
}

/** The main document part, from the package relationships; the conventional name otherwise. */
function mainPart(parts: Map<string, Buffer>, fallback: string): string {
  const rels = parts.has('_rels/.rels') ? text(parts, '_rels/.rels') : '';
  for (const match of rels.matchAll(/<Relationship\b[^>]*?\/>/g)) {
    const type = attribute(match[0], 'Type') ?? '';
    const target = attribute(match[0], 'Target');
    if (type.endsWith('/officeDocument') && target !== null) {
      const name = target.replace(/^\//, '');
      if (parts.has(name)) {
        return name;
      }
    }
  }
  return fallback;
}

function relsFor(part: string): string {
  const slash = part.lastIndexOf('/');
  return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`;
}

function relationshipTargets(rels: string): Map<string, string> {
  const targets = new Map<string, string>();
  for (const match of rels.matchAll(/<Relationship\b[^>]*?\/>/g)) {
    const id = attribute(match[0], 'Id');
    const target = attribute(match[0], 'Target');
    const mode = attribute(match[0], 'TargetMode');
    if (id !== null && target !== null && mode !== 'External') {
      targets.set(id, target);
    }
  }
  return targets;
}

function resolvePart(directory: string, target: string): string {
  if (target.startsWith('/')) {
    return target.slice(1);
  }
  const segments = `${directory}${target}`.split('/');
  const resolved: string[] = [];
  for (const segment of segments) {
    if (segment === '..') {
      resolved.pop();
    } else if (segment !== '.' && segment !== '') {
      resolved.push(segment);
    }
  }
  return resolved.join('/');
}

function emptyRelationships(): string {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
}

function addOverride(parts: Map<string, Buffer>, partName: string, contentType: string): void {
  const types = text(parts, '[Content_Types].xml');
  if (types.includes(`PartName="${partName}"`)) {
    return;
  }
  parts.set(
    '[Content_Types].xml',
    Buffer.from(
      types.replace(
        '</Types>',
        `<Override PartName="${partName}" ContentType="${contentType}"/></Types>`,
      ),
      'utf8',
    ),
  );
}

function insertBefore(
  xmlText: string,
  element: string,
  laterElements: readonly string[],
  closing: string,
): string {
  let at = -1;
  for (const later of laterElements) {
    const found = new RegExp(`<${later}[\\s/>]`).exec(xmlText);
    if (found !== null && (at < 0 || found.index < at)) {
      at = found.index;
    }
  }
  if (at < 0) {
    at = xmlText.lastIndexOf(closing);
  }
  return at < 0 ? xmlText : `${xmlText.slice(0, at)}${element}${xmlText.slice(at)}`;
}

function attribute(element: string, name: string): string | null {
  const match = new RegExp(`\\s${name.replace(':', '\\:')}="([^"]*)"`).exec(element);
  return match?.[1] ?? null;
}

function xml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '&#10;');
}

function unxml(value: string): string {
  return value
    .replace(/&#10;|&#xA;|&#xa;/g, '\n')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}
