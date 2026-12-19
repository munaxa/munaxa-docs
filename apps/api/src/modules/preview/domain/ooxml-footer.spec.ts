import { describe, expect, it } from 'vitest';

import {
  type OoxmlFooterStamp,
  OOXML_SHEET,
  OOXML_SLIDES,
  OOXML_WORD,
  fillAcrossTextNodes,
  stampOoxmlFooter,
} from './ooxml-footer';
import { readZipEntries, readZipEntry, writeZip } from './zip';

const LIMITS = { maxEntries: 1000, maxExpansionRatio: 200, maxEntryBytes: 10_000_000 };

const STAMP: OoxmlFooterStamp = {
  reference: 'QMS-HR-F-2026-0042-R2',
  locale: 'en',
  values: {
    DocNo: 'QMS-HR-F-2026-0042-R2',
    Number: 'QMS-HR-F-2026-0042',
    Revision: 'R2',
    ApprovedDate: '18/12/2026',
    Title: 'Leave & absence form',
  },
};

const ARABIC: OoxmlFooterStamp = { ...STAMP, locale: 'ar' };

function packageOf(parts: Record<string, string>): Buffer {
  return writeZip(
    Object.entries(parts).map(([name, content]) => ({ name, content: Buffer.from(content) })),
  );
}

function part(bytes: Buffer, name: string): string {
  const content = readZipEntry(bytes, name, LIMITS);
  if (content === null) {
    throw new Error(`no ${name}`);
  }
  return content.toString('utf8');
}

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const ROOT_RELS =
  '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
const TYPES =
  '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>';

function word(body: string, extra: Record<string, string> = {}, sectPr = '<w:sectPr/>'): Buffer {
  return packageOf({
    '[Content_Types].xml': TYPES,
    '_rels/.rels': ROOT_RELS,
    'word/document.xml': `<w:document ${W}><w:body>${body}${sectPr}</w:body></w:document>`,
    ...extra,
  });
}

describe('writeZip', () => {
  it('round-trips through the bounded reader, names and bytes intact', () => {
    const bytes = packageOf({ 'a.xml': '<a/>', 'dir/ب.xml': 'نص عربي', 'empty.txt': '' });
    const entries = readZipEntries(bytes, () => true, LIMITS);
    expect(entries.map((entry) => entry.name)).toEqual(['a.xml', 'dir/ب.xml', 'empty.txt']);
    expect(entries[1]?.content.toString('utf8')).toBe('نص عربي');
    expect(entries[2]?.content.length).toBe(0);
  });
});

describe('variables', () => {
  it('fills a variable Word split over three runs, keeping each run', () => {
    const source =
      '<w:r><w:t>No: {{Do</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>cN</w:t></w:r><w:r><w:t>o}} end</w:t></w:r>';
    const result = fillAcrossTextNodes(source, 'w:t', new Map([['docno', 'X-1-R2']]));
    expect(result.count).toBe(1);
    expect(result.xml).toBe(
      '<w:r><w:t xml:space="preserve">No: X-1-R2</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve"></w:t></w:r><w:r><w:t xml:space="preserve"> end</w:t></w:r>',
    );
  });

  it('leaves unknown names alone and accepts any case and inner spaces', () => {
    const result = fillAcrossTextNodes(
      '<a:t>{{ revision }} {{Unknown}}</a:t>',
      'a:t',
      new Map([['revision', 'R2']]),
    );
    expect(result).toEqual({ xml: '<a:t>R2 {{Unknown}}</a:t>', count: 1 });
  });

  it('fills a Word header and body and adds no footer of its own', () => {
    const bytes = word(
      '<w:p><w:r><w:t>{{Title}} — {{DocNo}} approved {{ApprovedDate}}</w:t></w:r></w:p>',
      {
        'word/header1.xml': `<w:hdr ${W}><w:p><w:r><w:t>{{Number}} {{Revision}}</w:t></w:r></w:p></w:hdr>`,
      },
    );
    const out = stampOoxmlFooter(bytes, OOXML_WORD, STAMP, LIMITS);
    expect(part(out, 'word/document.xml')).toContain(
      'Leave &amp; absence form — QMS-HR-F-2026-0042-R2 approved 18/12/2026',
    );
    expect(part(out, 'word/header1.xml')).toContain('QMS-HR-F-2026-0042 R2');
    expect(readZipEntry(out, 'word/footerMunaxaDocs.xml', LIMITS)).toBeNull();
  });

  it('fills a cell and a printed footer in Excel', () => {
    const bytes = packageOf({
      '[Content_Types].xml': TYPES,
      'xl/sharedStrings.xml': '<sst><si><t>Form {{DocNo}}</t></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData/><headerFooter><oddFooter>&amp;L{{Number}} &amp;R{{Title}}</oddFooter></headerFooter></worksheet>',
    });
    const out = stampOoxmlFooter(bytes, OOXML_SHEET, STAMP, LIMITS);
    expect(part(out, 'xl/sharedStrings.xml')).toContain('Form QMS-HR-F-2026-0042-R2');
    // `&` in a value is doubled so Excel prints it instead of reading a code.
    expect(part(out, 'xl/worksheets/sheet1.xml')).toContain(
      '<oddFooter>&amp;LQMS-HR-F-2026-0042 &amp;RLeave &amp;&amp; absence form</oddFooter>',
    );
  });
});

describe('the standard footer, when a file names no variable', () => {
  it('gives a Word file with no footer a new locked footer on every section', () => {
    const out = stampOoxmlFooter(
      word('<w:p><w:r><w:t>Body</w:t></w:r></w:p>'),
      OOXML_WORD,
      STAMP,
      LIMITS,
    );
    const footer = part(out, 'word/footerMunaxaDocs.xml');
    expect(footer).toContain('QMS-HR-F-2026-0042-R2');
    expect(footer).toContain('w:val="munaxa-docs-footer"');
    expect(footer).toContain('w:instr=" PAGE "');
    expect(footer).toContain('w:instr=" NUMPAGES "');
    expect(part(out, 'word/document.xml')).toContain(
      '<w:footerReference w:type="default" r:id="rIdMunaxaDocsFooter"/>',
    );
    expect(part(out, 'word/_rels/document.xml.rels')).toContain('Target="footerMunaxaDocs.xml"');
    expect(part(out, '[Content_Types].xml')).toContain('PartName="/word/footerMunaxaDocs.xml"');
  });

  it('appends to the company footer, and a copy of a copy carries one footer, the new one', () => {
    const bytes = word(
      '<w:p/>',
      {
        'word/_rels/document.xml.rels':
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>',
        'word/footer1.xml': `<w:ftr ${W}><w:p><w:r><w:t>Company Ltd</w:t></w:r></w:p></w:ftr>`,
      },
      '<w:sectPr><w:footerReference w:type="default" r:id="rId9"/></w:sectPr>',
    );
    const once = stampOoxmlFooter(bytes, OOXML_WORD, STAMP, LIMITS);
    const twice = stampOoxmlFooter(
      once,
      OOXML_WORD,
      { ...STAMP, reference: 'QMS-HR-F-2026-0042-R3' },
      LIMITS,
    );
    const footer = part(twice, 'word/footer1.xml');
    expect(footer).toContain('Company Ltd');
    expect(footer).toContain('QMS-HR-F-2026-0042-R3');
    expect(footer).not.toContain('-R2');
    expect(footer.match(/munaxa-docs-footer/g)).toHaveLength(1);
    expect(readZipEntry(twice, 'word/footerMunaxaDocs.xml', LIMITS)).toBeNull();
  });

  it('restamps its own footer part rather than keeping the old number', () => {
    const once = stampOoxmlFooter(word('<w:p/>'), OOXML_WORD, STAMP, LIMITS);
    const twice = stampOoxmlFooter(
      once,
      OOXML_WORD,
      { ...STAMP, reference: 'QMS-HR-F-2026-0042-R3' },
      LIMITS,
    );
    expect(part(twice, 'word/footerMunaxaDocs.xml')).toContain('-R3');
    expect(part(twice, 'word/footerMunaxaDocs.xml')).not.toContain('-R2');
    expect(part(twice, 'word/document.xml').match(/rIdMunaxaDocsFooter/g)).toHaveLength(1);
  });

  it('writes Arabic right to left in Word', () => {
    const out = stampOoxmlFooter(word('<w:p/>'), OOXML_WORD, ARABIC, LIMITS);
    const footer = part(out, 'word/footerMunaxaDocs.xml');
    expect(footer).toContain('<w:bidi/>');
    expect(footer).toContain('رقم الوثيقة:');
    expect(footer).toContain('Munaxa Docs');
  });

  it('puts the footer in every worksheet, keeping the company footer and schema order', () => {
    const bytes = packageOf({
      '[Content_Types].xml': TYPES,
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData/><drawing r:id="rId1"/></worksheet>',
      'xl/worksheets/sheet2.xml':
        '<worksheet><sheetData/><headerFooter><oddFooter>&amp;CConfidential</oddFooter></headerFooter></worksheet>',
    });
    const out = stampOoxmlFooter(bytes, OOXML_SHEET, STAMP, LIMITS);
    const first = part(out, 'xl/worksheets/sheet1.xml');
    expect(first.indexOf('<headerFooter>')).toBeLessThan(first.indexOf('<drawing'));
    expect(first).toContain('&amp;L&amp;BDoc. No.: QMS-HR-F-2026-0042-R2&amp;B');
    expect(first).toContain('&amp;P / &amp;N');
    const second = part(out, 'xl/worksheets/sheet2.xml');
    expect(second).toContain('&amp;CConfidential');
    expect(second).toContain('QMS-HR-F-2026-0042-R2');
    const again = part(
      stampOoxmlFooter(out, OOXML_SHEET, { ...STAMP, reference: 'X-R3' }, LIMITS),
      'xl/worksheets/sheet2.xml',
    );
    expect(again).toContain('X-R3');
    expect(again).not.toContain('-R2');
  });

  it('adds one footer box per slide with the slide number field', () => {
    const slide = (n: number) =>
      `<p:sld><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/></p:nvGrpSpPr><p:sp><p:nvSpPr><p:cNvPr id="${String(n + 3)}" name="Title"/></p:nvSpPr></p:sp></p:spTree></p:cSld></p:sld>`;
    const bytes = packageOf({
      '[Content_Types].xml': TYPES,
      'ppt/presentation.xml':
        '<p:presentation><p:sldSz cx="9144000" cy="5143500"/></p:presentation>',
      'ppt/slides/slide1.xml': slide(1),
      'ppt/slides/slide2.xml': slide(2),
    });
    const once = stampOoxmlFooter(bytes, OOXML_SLIDES, STAMP, LIMITS);
    const twice = stampOoxmlFooter(once, OOXML_SLIDES, STAMP, LIMITS);
    const first = part(twice, 'ppt/slides/slide1.xml');
    expect(first.match(/name="Munaxa Docs footer"/g)).toHaveLength(1);
    expect(first).toContain('type="slidenum"');
    expect(first).toContain(' / 2');
    expect(first).toContain('id="5" name="Munaxa Docs footer"');
  });
});
