import { readDwg } from './dwg-reader';

/**
 * The DWG reader as its own program: DWG bytes on standard input, the drawing as JSON on standard
 * output, a message on standard error and a non-zero exit when the file cannot be read.
 *
 * Started by `dwg.renderer.ts` with `process.execPath`, a time limit and a memory cap. Kept apart
 * from the API on purpose: see `dwg-reader.ts`.
 */
async function main(): Promise<void> {
  // The library reports progress with console.log; standard output carries only the JSON.
  // eslint-disable-next-line no-console -- silenced on purpose: stdout carries only the JSON
  console.log = (...parts: unknown[]) => {
    process.stderr.write(`${parts.map(String).join(' ')}\n`);
  };
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
  }
  const source = await readDwg(Buffer.concat(chunks));
  process.stdout.write(JSON.stringify(source));
}

main().then(
  () => {
    process.exitCode = 0;
  },
  (error: unknown) => {
    process.stderr.write(error instanceof Error ? error.message : 'The DWG reader failed.');
    process.exitCode = 1;
  },
);
