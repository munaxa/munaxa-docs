/**
 * The width and height an image file declares in its own header, read without decoding it.
 *
 * The WebAssembly OCR engine decodes the whole picture into memory before it reads a word, and a
 * small file can declare a huge picture. So the size is read here first, in plain TypeScript, and
 * a picture past the cap never reaches the engine (`tesseract-wasm-ocr.adapter.ts`). A header this
 * reader does not understand is `null`, and the caller refuses the file: an unknown size is never
 * treated as a small one.
 */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

export function readImageSize(bytes: Buffer, mimeType: string): ImageSize | null {
  try {
    switch (mimeType) {
      case 'image/png':
        return png(bytes);
      case 'image/jpeg':
        return jpeg(bytes);
      case 'image/gif':
        return gif(bytes);
      case 'image/bmp':
        return bmp(bytes);
      case 'image/webp':
        return webp(bytes);
      case 'image/tiff':
        return tiff(bytes);
      default:
        return null;
    }
  } catch {
    // A read past the end of a truncated header: the size is unknown.
    return null;
  }
}

function sized(width: number, height: number): ImageSize | null {
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0
    ? { width, height }
    : null;
}

function png(b: Buffer): ImageSize | null {
  const signature = '89504e470d0a1a0a';
  if (b.subarray(0, 8).toString('hex') !== signature || b.toString('latin1', 12, 16) !== 'IHDR') {
    return null;
  }
  return sized(b.readUInt32BE(16), b.readUInt32BE(20));
}

function jpeg(b: Buffer): ImageSize | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 4 <= b.length) {
    if (b[offset] !== 0xff) {
      return null;
    }
    const marker = b[offset + 1] ?? 0;
    if (marker === 0xff) {
      // Fill bytes before a marker.
      offset += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      // Markers without a length.
      offset += 2;
      continue;
    }
    const length = b.readUInt16BE(offset + 2);
    // Start-of-frame markers carry the size: C0 to CF except C4 (DHT), C8 (JPG) and CC (DAC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return sized(b.readUInt16BE(offset + 7), b.readUInt16BE(offset + 5));
    }
    if (length < 2) {
      return null;
    }
    offset += 2 + length;
  }
  return null;
}

function gif(b: Buffer): ImageSize | null {
  const magic = b.toString('latin1', 0, 6);
  if (magic !== 'GIF87a' && magic !== 'GIF89a') {
    return null;
  }
  return sized(b.readUInt16LE(6), b.readUInt16LE(8));
}

function bmp(b: Buffer): ImageSize | null {
  if (b.toString('latin1', 0, 2) !== 'BM') {
    return null;
  }
  const headerSize = b.readUInt32LE(14);
  if (headerSize === 12) {
    return sized(b.readUInt16LE(18), b.readUInt16LE(20));
  }
  // A negative height is a top-down bitmap; its size is the same.
  return sized(Math.abs(b.readInt32LE(18)), Math.abs(b.readInt32LE(22)));
}

function webp(b: Buffer): ImageSize | null {
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') {
    return null;
  }
  const chunk = b.toString('latin1', 12, 16);
  if (chunk === 'VP8X') {
    return sized(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1);
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) {
      return null;
    }
    const bits = b.readUInt32LE(21);
    return sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (chunk === 'VP8 ') {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) {
      return null;
    }
    return sized(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
  }
  return null;
}

/**
 * TIFF: every page's size counts, because the engine reads every page. The largest page is
 * returned, and a file with more pages than a scan plausibly has is refused.
 */
const MAX_TIFF_PAGES = 64;

function tiff(b: Buffer): ImageSize | null {
  const order = b.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') {
    return null;
  }
  const little = order === 'II';
  const u16 = (at: number): number => (little ? b.readUInt16LE(at) : b.readUInt16BE(at));
  const u32 = (at: number): number => (little ? b.readUInt32LE(at) : b.readUInt32BE(at));
  if (u16(2) !== 42) {
    return null;
  }
  let largest: ImageSize | null = null;
  let largestPixels = 0;
  let ifd = u32(4);
  const seen = new Set<number>();
  for (let page = 0; ifd !== 0; page += 1) {
    if (page >= MAX_TIFF_PAGES || seen.has(ifd)) {
      return null;
    }
    seen.add(ifd);
    const entries = u16(ifd);
    let width = 0;
    let height = 0;
    for (let i = 0; i < entries; i += 1) {
      const entry = ifd + 2 + i * 12;
      const tag = u16(entry);
      const type = u16(entry + 2);
      const value = type === 3 ? u16(entry + 8) : u32(entry + 8);
      if (tag === 256) {
        width = value;
      } else if (tag === 257) {
        height = value;
      }
    }
    const size = sized(width, height);
    if (size === null) {
      return null;
    }
    if (size.width * size.height > largestPixels) {
      largest = size;
      largestPixels = size.width * size.height;
    }
    ifd = u32(ifd + 2 + entries * 12);
  }
  return largest;
}
