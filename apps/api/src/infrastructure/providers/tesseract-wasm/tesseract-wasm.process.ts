import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createWorker } from 'tesseract.js';

/**
 * The WebAssembly OCR engine as its own program: image bytes on standard input, the languages as
 * the one argument (`ara+eng`), `{ "tsv": ..., "version": ... }` on standard output, a message
 * on standard error and a non-zero exit when the image cannot be read.
 *
 * Started by `tesseract-wasm-ocr.adapter.ts` with `process.execPath`, a time limit and none of the
 * API's environment. Inside it, Tesseract runs as WebAssembly: it sees the bytes it is handed and
 * an in-memory file system, and nothing of the disk, the network or this process's memory.
 *
 * The language data is read from the `@tesseract.js-data/<code>` packages the lockfile pins, never
 * from a CDN, so an air-gapped installation reads text the same way.
 */
const LANGUAGE = /^[a-z_]{3,16}$/;

async function main(): Promise<void> {
  // Standard output carries only the JSON; anything the library prints goes to standard error.
  // eslint-disable-next-line no-console -- redirected on purpose: stdout carries only the JSON
  console.log = (...parts: unknown[]) => {
    process.stderr.write(`${parts.map(String).join(' ')}\n`);
  };
  const languages = (process.argv[2] ?? '').split('+');
  if (languages.length === 0 || !languages.every((code) => LANGUAGE.test(code))) {
    throw new Error('The OCR languages are not a "+"-joined list of language codes.');
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
  }
  const image = Buffer.concat(chunks);

  // tesseract.js reads every language from one folder; the packages keep one folder each.
  const langPath = await mkdtemp(join(tmpdir(), 'edms-ocr-lang-'));
  try {
    for (const code of languages) {
      const packageDirectory = dirname(require.resolve(`@tesseract.js-data/${code}/package.json`));
      await copyFile(
        join(packageDirectory, '4.0.0_best_int', `${code}.traineddata.gz`),
        join(langPath, `${code}.traineddata.gz`),
      );
    }
    const worker = await createWorker(languages.join('+'), 1, {
      langPath,
      cacheMethod: 'none',
      gzip: true,
    });
    try {
      // A Buffer, never a string: given a string, tesseract.js would read a path or fetch a URL.
      const result = await worker.recognize(image, {}, { text: false, tsv: true });
      process.stdout.write(
        JSON.stringify({ tsv: result.data.tsv ?? '', version: result.data.version }),
      );
    } finally {
      await worker.terminate();
    }
  } finally {
    await rm(langPath, { recursive: true, force: true });
  }
}

main().then(
  () => {
    process.exitCode = 0;
  },
  (error: unknown) => {
    process.stderr.write(error instanceof Error ? error.message : 'The OCR engine failed.');
    process.exitCode = 1;
  },
);
