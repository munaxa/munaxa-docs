import { dirname, join } from 'node:path';

import type * as LibreDwg from '@mlightcad/libredwg-web';

import type { DrawingEntity, DrawingLayer, DrawingSource } from '../domain/drawing';

/**
 * Reads a DWG file into a {@link DrawingSource}: plain data, nothing else.
 *
 * The reading is LibreDWG's, through `@mlightcad/libredwg-web` (LibreDWG compiled to WebAssembly;
 * GPL-3.0). That library runs **only** in its own process (`dwg-reader.process.ts`, started by
 * `dwg.renderer.ts`): the API never loads it, and the two exchange nothing but the file's bytes on
 * the way in and this JSON on the way out. So the GPL program stays a separate program shipped
 * beside the API, its source offered with on-premise installs, and a crash or a runaway parse in
 * it is a failed render, not a failed server.
 */
export async function readDwg(bytes: Buffer): Promise<DrawingSource> {
  const library = await loadLibrary();
  const wasmDirectory =
    join(dirname(require.resolve('@mlightcad/libredwg-web')), '..', 'wasm') + '/';
  const instance = (await library.LibreDwg.create(wasmDirectory)) as unknown as LibreDwgInstance;
  // A copy, so the reader gets a plain ArrayBuffer of exactly the file.
  const pointer = instance.dwg_read_data(new Uint8Array(bytes).buffer, library.Dwg_File_Type.DWG);
  if (pointer === undefined || pointer === 0) {
    throw new Error('LibreDWG could not read this file.');
  }
  try {
    return toSource(instance.convert(pointer));
  } finally {
    instance.dwg_free(pointer);
  }
}

type LibreDwgModule = typeof LibreDwg;

/**
 * Loaded here, never at the top of a file the API imports, and as the package's ES module: this
 * application compiles to CommonJS, where `import()` becomes a `require()` that picks the
 * package's CommonJS build, and that build cannot find its WebAssembly glue under Node. The
 * `Function` keeps the import out of the compiler's reach, as `pdf-text.ts` does for pdf.js.
 */
function loadLibrary(): Promise<LibreDwgModule> {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
  return new Function('return import("@mlightcad/libredwg-web")')() as Promise<LibreDwgModule>;
}

interface LibreDwgInstance {
  dwg_read_data(content: ArrayBuffer, type: number): number | undefined;
  convert(pointer: number): ConvertedDatabase;
  dwg_free(pointer: number): void;
}

interface ConvertedDatabase {
  readonly entities?: readonly DrawingEntity[];
  readonly header?: Record<string, unknown>;
  readonly tables?: {
    readonly LAYER?: { readonly entries?: readonly Record<string, unknown>[] };
    readonly BLOCK_RECORD?: { readonly entries?: readonly Record<string, unknown>[] };
  };
}

/** The converted database, cut down to what drawing needs. Exported for the tests. */
export function toSource(database: ConvertedDatabase): DrawingSource {
  const layers: Record<string, DrawingLayer> = {};
  const layerEntries = database.tables?.LAYER?.entries ?? [];
  // Some files carry no plot setting at all, and then every layer reads "do not plot". The
  // setting is trusted only when at least one layer says "plot".
  const plotKnown = layerEntries.some(
    (layer) => layer['plotFlag'] === 1 || layer['plotFlag'] === true,
  );
  for (const layer of layerEntries) {
    const name = typeof layer['name'] === 'string' ? layer['name'] : null;
    if (name !== null) {
      layers[name] = {
        off: layer['off'] === true,
        frozen: layer['frozen'] === true,
        plot: !plotKnown || (layer['plotFlag'] !== 0 && layer['plotFlag'] !== false),
      };
    }
  }
  const blocks: Record<string, DrawingSource['blocks'][string]> = {};
  for (const block of database.tables?.BLOCK_RECORD?.entries ?? []) {
    const name = typeof block['name'] === 'string' ? block['name'] : null;
    if (name === null || /^\*(model|paper)_space/i.test(name)) {
      continue;
    }
    const base = block['basePoint'] as { x?: unknown; y?: unknown } | undefined;
    blocks[name] = {
      basePoint: {
        x: typeof base?.x === 'number' ? base.x : 0,
        y: typeof base?.y === 'number' ? base.y : 0,
      },
      entities: Array.isArray(block['entities']) ? (block['entities'] as DrawingEntity[]) : [],
    };
  }
  const units = database.header?.['INSUNITS'];
  return {
    // Model space only: paper-space layouts are not drawn (see `domain/drawing.ts`).
    entities: (database.entities ?? []).filter((entity) => entity['isInPaperSpace'] !== true),
    blocks,
    layers,
    units: typeof units === 'number' ? units : 0,
  };
}
