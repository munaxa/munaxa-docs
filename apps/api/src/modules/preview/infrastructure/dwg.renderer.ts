import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { PreviewArtifactKind } from '@edms/domain';

import {
  RenderFailedError,
  type RenderInput,
  type RenderResult,
  type Renderer,
} from '../../../ports/preview.port';
import { type DrawingSource, flattenDrawing } from '../domain/drawing';
import { drawingToPdf } from './drawing-pdf';

export const DWG_MIME_TYPE = 'image/vnd.dwg';

/** The reader's JSON may be several times the drawing's size; past this it is refused. */
const MAX_READER_OUTPUT_RATIO = 40;
/** Heap for the reader process, megabytes. */
const READER_HEAP_MB = 768;

/**
 * DWG drawings: a one-page PDF rendition of the model space, so a drawing previews, prints and
 * carries the controlled-copy footer like any other approved document.
 *
 * The file is read by LibreDWG in a separate process (`dwg-reader.process.ts`; why separate is in
 * `dwg-reader.ts`), with the render's time budget and a memory cap, and drawn by our own code
 * (`domain/drawing.ts`, `drawing-pdf.ts`). Its words — title block, notes, dimensions — become the
 * text artefact, so a drawing is found by what is written on it.
 *
 * Fidelity is a free reader's: lines, arcs, text, blocks, hatches and dimensions in black, model
 * space only. A drawing that needs its paper-space layout, its line types or its images to be read
 * correctly should be uploaded as a PDF plotted from the CAD program beside the DWG.
 */
export class DwgRenderer implements Renderer {
  readonly key = 'munaxa-dwg';
  readonly version = '1.0.0';

  constructor(private readonly readerScript: string = join(__dirname, 'dwg-reader.process.js')) {}

  supports(mimeType: string): boolean {
    return mimeType === DWG_MIME_TYPE;
  }

  async render(input: RenderInput): Promise<RenderResult> {
    const source = await this.read(input);
    const primitives = flattenDrawing(source);
    if (primitives.length === 0) {
      throw new RenderFailedError('The drawing has nothing to draw in its model space.');
    }
    const { pdf, text } = await drawingToPdf(primitives, source.units);
    if (pdf.length > input.limits.maxOutputBytes) {
      throw new RenderFailedError(
        `The rendition is ${String(pdf.length)} bytes; the cap is ${String(input.limits.maxOutputBytes)}.`,
      );
    }
    const words = Buffer.from(text, 'utf8');
    return {
      artifacts: [
        {
          kind: PreviewArtifactKind.PDF,
          page: null,
          content: { bytes: pdf, mimeType: 'application/pdf' },
        },
        ...(words.length > 0
          ? [
              {
                kind: PreviewArtifactKind.TEXT,
                page: 1,
                content: {
                  bytes: words.subarray(0, input.limits.maxTextBytes),
                  mimeType: 'text/plain',
                },
              },
            ]
          : []),
      ],
      pageCount: 1,
    };
  }

  private read(input: RenderInput): Promise<DrawingSource> {
    const cap = Math.max(input.bytes.length * MAX_READER_OUTPUT_RATIO, 8 * 1024 * 1024);
    return new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [`--max-old-space-size=${String(READER_HEAP_MB)}`, this.readerScript],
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
      const finish = (error: Error | null, value?: DrawingSource): void => {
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
        finish(
          new RenderFailedError(`The DWG reader ran past ${String(input.limits.timeoutMs)} ms.`),
        );
      }, input.limits.timeoutMs);
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > cap) {
          finish(
            new RenderFailedError('The DWG reader produced more than the drawing could hold.'),
          );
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
        finish(new RenderFailedError(`The DWG reader did not start: ${error.message}`));
      });
      child.on('close', (code) => {
        if (code !== 0) {
          finish(
            new RenderFailedError(
              `The DWG reader could not read this file. ${errors.trim().slice(-300)}`,
            ),
          );
          return;
        }
        try {
          finish(null, JSON.parse(Buffer.concat(out).toString('utf8')) as DrawingSource);
        } catch {
          finish(new RenderFailedError('The DWG reader returned something that is not a drawing.'));
        }
      });
      child.stdin.on('error', () => {
        // The reader exited before reading everything: its exit code says why.
      });
      child.stdin.end(input.bytes);
    });
  }
}
