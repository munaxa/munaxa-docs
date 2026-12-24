import { spawn } from 'node:child_process';
import { join } from 'node:path';

import type { OcrPort, OcrRequest, OcrResult } from '../../../ports/ocr.port';
import { parseTsv } from '../tesseract-ocr.adapter';
import { readImageSize } from './image-size';

/** The raster formats the engine reads. A PDF's pages arrive as images (`pdf-images.ts`). */
const READABLE = ['image/png', 'image/jpeg', 'image/tiff', 'image/bmp', 'image/webp', 'image/gif'];

/**
 * The largest picture handed to the engine, in pixels: an A4 page scanned at 450 dpi, or A3 at
 * 300 dpi, with room to spare. A 40-million-pixel page peaked near 800 MB in a test, so this
 * keeps one reading to about half that, beside the API process in the same task.
 */
export const MAX_OCR_PIXELS = 25_000_000;

/** Heap for the engine process, megabytes. The WebAssembly memory is separate and capped above. */
const ENGINE_HEAP_MB = 256;

/** The engine's JSON is the TSV of the words; past this multiple of the text cap it is refused. */
const MAX_OUTPUT_RATIO = 20;

/**
 * Tesseract compiled to WebAssembly (tesseract.js) — `OCR_DRIVER=TESSERACT_WASM`.
 *
 * The same engine as `OCR_DRIVER=TESSERACT`, without a system package: the engine, its WebAssembly
 * build and the Arabic and English language data are npm packages the lockfile pins
 * (`tesseract.js`, `@tesseract.js-data/ara`, `@tesseract.js-data/eng`), read from disk and never
 * from a CDN, so the API image stays the shell-free Alpine runtime and its scan stays clean.
 *
 * It runs in its own process (`tesseract-wasm.process.ts`), the posture of the DWG reader: the
 * process inherits none of the API's environment (no database address, no storage secret), is
 * killed at the caller's wall-clock budget, and runs the engine as WebAssembly, which sees only
 * the bytes it is given and an in-memory file system. A picture whose header declares more than
 * {@link MAX_OCR_PIXELS} pixels, or whose size cannot be read, is refused before the engine
 * starts, because the engine decodes the whole picture into memory first.
 *
 * The text and confidence are read from the engine's TSV by the same parser as the subprocess
 * driver, so both drivers store the same shape.
 */
export class TesseractWasmOcrAdapter implements OcrPort {
  readonly engine = 'tesseract';

  constructor(
    private readonly engineScript: string = join(__dirname, 'tesseract-wasm.process.js'),
  ) {}

  supports(mimeType: string): boolean {
    return READABLE.includes(mimeType);
  }

  async extract(request: OcrRequest): Promise<OcrResult> {
    const size = readImageSize(request.bytes, request.mimeType);
    if (size === null) {
      throw new Error('The image does not declare a size the OCR engine can check.');
    }
    if (size.width * size.height > MAX_OCR_PIXELS) {
      throw new Error(
        `The image is ${String(size.width)} x ${String(size.height)} pixels; the OCR cap is ${String(MAX_OCR_PIXELS)} pixels.`,
      );
    }
    const output = await this.run(request);
    const { text, confidence } = parseTsv(output.tsv, request.maxTextBytes);
    return {
      text,
      language: request.languages,
      confidence,
      engine: this.engine,
      engineVersion: `${output.version} (wasm)`,
    };
  }

  private run(request: OcrRequest): Promise<{ tsv: string; version: string }> {
    const cap = Math.max(request.maxTextBytes * MAX_OUTPUT_RATIO, 1024 * 1024);
    return new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [`--max-old-space-size=${String(ENGINE_HEAP_MB)}`, this.engineScript, request.languages],
        {
          stdio: ['pipe', 'pipe', 'pipe'],
          // Nothing of the API's environment: no secrets, no database address.
          env: { NODE_ENV: 'production' },
        },
      );
      const out: Buffer[] = [];
      let size = 0;
      let errors = '';
      let settled = false;
      const finish = (error: Error | null, value?: { tsv: string; version: string }): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (error !== null) {
          child.kill('SIGKILL');
          reject(error);
        } else if (value !== undefined) {
          resolve(value);
        }
      };
      const timer = setTimeout(() => {
        finish(new Error(`OCR exceeded its ${String(request.timeoutMs)} ms budget.`));
      }, request.timeoutMs);
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > cap) {
          finish(new Error('The OCR engine produced more output than the text cap allows.'));
          return;
        }
        out.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        if (errors.length < 2000) {
          errors += chunk.toString('utf8');
        }
      });
      child.on('error', (error) => {
        finish(new Error(`The OCR engine could not start: ${error.message}`));
      });
      child.on('close', (code) => {
        if (code !== 0) {
          finish(
            new Error(
              `The OCR engine exited with code ${String(code ?? -1)}. ${errors.trim().slice(-300)}`,
            ),
          );
          return;
        }
        try {
          const parsed = JSON.parse(Buffer.concat(out).toString('utf8')) as unknown;
          if (
            typeof parsed !== 'object' ||
            parsed === null ||
            typeof (parsed as { tsv?: unknown }).tsv !== 'string' ||
            typeof (parsed as { version?: unknown }).version !== 'string'
          ) {
            throw new Error('shape');
          }
          finish(null, parsed as { tsv: string; version: string });
        } catch {
          finish(new Error('The OCR engine returned something that is not a reading.'));
        }
      });
      child.stdin.on('error', () => {
        // The engine exited before reading everything: its exit code says why.
      });
      child.stdin.end(request.bytes);
    });
  }
}
