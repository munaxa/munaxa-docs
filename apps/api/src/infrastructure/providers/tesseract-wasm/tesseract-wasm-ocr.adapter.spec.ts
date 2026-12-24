import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { OcrRequest } from '../../../ports/ocr.port';
import { MAX_OCR_PIXELS, TesseractWasmOcrAdapter } from './tesseract-wasm-ocr.adapter';

/**
 * The WebAssembly OCR adapter's own duties, with stand-in engine programs: what reaches the
 * engine, what the engine's process can see, and what happens when it misbehaves. The engine
 * itself (tesseract.js reading Arabic and English) is exercised against the built image, where
 * `tesseract-wasm.process.js` exists; here the program is a few lines of JavaScript that answer
 * the way the real one does, or the ways it might fail.
 */
const directory = mkdtempSync(join(tmpdir(), 'edms-ocr-wasm-spec-'));
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

function engine(name: string, source: string): string {
  const path = join(directory, `${name}.js`);
  writeFileSync(path, source);
  return path;
}

const TSV = [
  'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
  '4\t1\t1\t1\t1\t0\t0\t0\t10\t10\t-1\t',
  '5\t1\t1\t1\t1\t1\t0\t0\t10\t10\t90\tفاتورة',
  '5\t1\t1\t1\t1\t2\t0\t0\t10\t10\t80\t4521',
].join('\n');

/** The first 33 bytes of a PNG: signature and IHDR, declaring the size a test needs. */
function png(width = 321, height = 123): Buffer {
  const b = Buffer.alloc(33);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b, 0);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

function request(overrides: Partial<OcrRequest> = {}): OcrRequest {
  return {
    bytes: png(),
    mimeType: 'image/png',
    languages: 'ara+eng',
    timeoutMs: 10_000,
    maxTextBytes: 10_000,
    ...overrides,
  };
}

describe('TesseractWasmOcrAdapter', () => {
  it('reads the engine TSV into text and a confidence, with the engine version', async () => {
    const script = engine(
      'answers',
      `process.stdin.resume(); process.stdin.on('end', () => process.stdout.write(${JSON.stringify(
        JSON.stringify({ tsv: TSV, version: '5.1.0' }),
      )}));`,
    );
    const result = await new TesseractWasmOcrAdapter(script).extract(request());
    expect(result).toEqual({
      text: 'فاتورة 4521',
      language: 'ara+eng',
      confidence: 0.85,
      engine: 'tesseract',
      engineVersion: '5.1.0 (wasm)',
    });
  });

  it('hands the engine the bytes and the languages, and none of the API environment', async () => {
    process.env['EDMS_SPEC_SECRET'] = 'must-not-leak';
    const script = engine(
      'echoes',
      `const chunks = []; process.stdin.on('data', (c) => chunks.push(c)); process.stdin.on('end', () => {
        const seen = { bytes: Buffer.concat(chunks).length, languages: process.argv[2], env: Object.keys(process.env).sort() };
        process.stdout.write(JSON.stringify({ tsv: '', version: JSON.stringify(seen) }));
      });`,
    );
    try {
      const result = await new TesseractWasmOcrAdapter(script).extract(request());
      const seen = JSON.parse(result.engineVersion.replace(/ \(wasm\)$/, '')) as {
        bytes: number;
        languages: string;
        env: string[];
      };
      expect(seen.bytes).toBe(33);
      expect(seen.languages).toBe('ara+eng');
      expect(seen.env).not.toContain('EDMS_SPEC_SECRET');
      expect(seen.env.filter((key) => !key.startsWith('NODE_') && key !== 'NODE')).toEqual([]);
    } finally {
      delete process.env['EDMS_SPEC_SECRET'];
    }
  });

  it('refuses a picture past the pixel cap before the engine starts', async () => {
    const script = engine('must-not-run', `process.exit(3);`);
    const side = Math.ceil(Math.sqrt(MAX_OCR_PIXELS)) + 1;
    await expect(
      new TesseractWasmOcrAdapter(script).extract(request({ bytes: png(side, side) })),
    ).rejects.toThrow(/OCR cap/);
  });

  it('refuses a picture whose size it cannot read', async () => {
    const script = engine('must-not-run-either', `process.exit(3);`);
    await expect(
      new TesseractWasmOcrAdapter(script).extract(request({ bytes: Buffer.from('nonsense') })),
    ).rejects.toThrow(/size/);
  });

  it('kills an engine that runs past the budget', async () => {
    const script = engine('hangs', `setInterval(() => {}, 1000);`);
    await expect(
      new TesseractWasmOcrAdapter(script).extract(request({ timeoutMs: 300 })),
    ).rejects.toThrow(/300 ms budget/);
  });

  it('reports an engine that fails, and one that answers nonsense', async () => {
    const fails = engine('fails', `process.stderr.write('bad image'); process.exit(1);`);
    await expect(new TesseractWasmOcrAdapter(fails).extract(request())).rejects.toThrow(
      /exited with code 1\. bad image/,
    );
    const nonsense = engine(
      'nonsense',
      `process.stdin.resume(); process.stdin.on('end', () => process.stdout.write('{"tsv": 4}'));`,
    );
    await expect(new TesseractWasmOcrAdapter(nonsense).extract(request())).rejects.toThrow(
      /not a reading/,
    );
  });

  it('stops an engine that floods its output', async () => {
    const script = engine(
      'floods',
      `const line = 'x'.repeat(65536); const t = setInterval(() => process.stdout.write(line), 1);`,
    );
    await expect(
      new TesseractWasmOcrAdapter(script).extract(request({ maxTextBytes: 10 })),
    ).rejects.toThrow(/more output/);
  });

  it('reads only raster images', () => {
    const adapter = new TesseractWasmOcrAdapter();
    expect(adapter.supports('image/png')).toBe(true);
    expect(adapter.supports('image/tiff')).toBe(true);
    expect(adapter.supports('application/pdf')).toBe(false);
  });
});
