import { describe, expect, it } from 'vitest';

import { readImageSize } from './image-size';

/**
 * The size check that keeps a small file declaring a huge picture away from the OCR engine.
 *
 * The PNG, JPEG, GIF and WebP fixtures are real encoder output (Pillow, a blank 321 x 123 page);
 * BMP and TIFF headers are built here because their files are mostly pixels. Every format must
 * answer the size its header declares, and every damaged or unknown header must answer `null`,
 * which the adapter refuses: an unknown size is never treated as a small one.
 */
const FIXTURES = {
  png:
    'iVBORw0KGgoAAAANSUhEUgAAAUEAAAB7CAAAAADP822SAAABFElEQVR4nO3QQQ0AIBDAMMC/50PEHoSkVbBszyI5rw' +
    'O+52DlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg' +
    '5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5W' +
    'DlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDl' +
    'YOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WDlYOVg5WB1ARfeAfVpDQOdAAAAAElFTkSuQmCC',
  jpeg:
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIx' +
    'wcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAB7AUEBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL' +
    '/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJi' +
    'coKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ip' +
    'qrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APf6KKKKKKKKKK' +
    'KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK' +
    'KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK' +
    'KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK' +
    'KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK' +
    'KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK' +
    'KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK' +
    'KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK' +
    'KKKKKKKKKKKKKKK//9k=',
  gif:
    'R0lGODdhQQF7AIEAAP///wAAAAAAAAAAACwAAAAAQQF7AEAI/wABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzat' +
    'zIsaPHjyBDihxJsqTJkyhTqlzJsqXLlzBjypxJs6bNmzhz6tzJs6fPn0CDCh1KtKjRo0iTKl3KtKnTp1CjSp1KtarV' +
    'q1izat3KtavXr2DDih1LtqzZs2jTql3Ltq3bt3Djyp1Lt67du3jz6t3Lt6/fv4ADCx5MuLDhw4gTK17MuLHjx5AjS5' +
    '5MubLly5gza97MubPnz6BDix5NurTp06hTq17NurXr17Bjy55Nu7bt27hz697Nu7fv38CDCx9OvLjx48iTK1/OvLnz' +
    '59CjS59Ovbr169iza9/Ovbv37+DDi0MfT768+fPo06tfz769+/fw48ufT7++/fv48+vfz7+///8ABijggAQWaOCBCC' +
    'ao4IIMNujggxBGKOGEFFZo4YUYPhYQADs=',
  webp:
    'UklGRoIAAABXRUJQVlA4IHYAAAAwDACdASpBAXsAPm02mUmkIyKhIEgAgA2JaW7hdrEbQBPa9FXCDIIaqk122i4QZB' +
    'DVUmu20XCDIIaqk122i4QZBDVUmu20XCDIIaqk122i4QZBDVUmu20XCDIIaqk122i4QZBDVUmu20QgAP7/0aAAAAAA' +
    'AAAA',
  webpLossless: 'UklGRigAAABXRUJQVlA4TBsAAAAvQIEeAAfQ//73v/8BBWkbMPVvvzsR/U/uv7IA',
  webpExtended:
    'UklGRqgAAABXRUJQVlA4WAoAAAAIAAAAQAEAegAAVlA4IHYAAAAwDACdASpBAXsAPm02mUmkIyKhIEgAgA2JaW7hdr' +
    'EbQBPa9FXCDIIaqk122i4QZBDVUmu20XCDIIaqk122i4QZBDVUmu20XCDIIaqk122i4QZBDVUmu20XCDIIaqk122i4' +
    'QZBDVUmu20QgAP7/0aAAAAAAAAAARVhJRgwAAABJSSoACAAAAAAAAAA=',
} as const;

const bytes = (base64: string): Buffer => Buffer.from(base64, 'base64');
const page = { width: 321, height: 123 };

function bmpHeader(width: number, height: number): Buffer {
  const b = Buffer.alloc(54);
  b.write('BM', 0, 'latin1');
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(width, 18);
  b.writeInt32LE(height, 22);
  return b;
}

function tiffPages(sizes: readonly (readonly [number, number])[]): Buffer {
  const ifdSize = 2 + 2 * 12 + 4;
  const b = Buffer.alloc(8 + ifdSize * sizes.length);
  b.write('II', 0, 'latin1');
  b.writeUInt16LE(42, 2);
  b.writeUInt32LE(8, 4);
  sizes.forEach(([width, height], index) => {
    const at = 8 + index * ifdSize;
    b.writeUInt16LE(2, at);
    b.writeUInt16LE(256, at + 2);
    b.writeUInt16LE(4, at + 4);
    b.writeUInt32LE(1, at + 6);
    b.writeUInt32LE(width, at + 10);
    b.writeUInt16LE(257, at + 14);
    b.writeUInt16LE(3, at + 16);
    b.writeUInt32LE(1, at + 18);
    b.writeUInt16LE(height, at + 22);
    const next = index + 1 < sizes.length ? at + ifdSize : 0;
    b.writeUInt32LE(next, at + 26);
  });
  return b;
}

describe('readImageSize', () => {
  it.each([
    ['image/png', FIXTURES.png],
    ['image/jpeg', FIXTURES.jpeg],
    ['image/gif', FIXTURES.gif],
    ['image/webp', FIXTURES.webp],
    ['image/webp', FIXTURES.webpLossless],
    ['image/webp', FIXTURES.webpExtended],
  ])('reads the size an encoder wrote into a %s header', (mimeType, base64) => {
    expect(readImageSize(bytes(base64), mimeType)).toEqual(page);
  });

  it('reads a BMP header, top-down or bottom-up', () => {
    expect(readImageSize(bmpHeader(321, 123), 'image/bmp')).toEqual(page);
    expect(readImageSize(bmpHeader(321, -123), 'image/bmp')).toEqual(page);
  });

  it('answers the largest page of a TIFF, and refuses one with too many pages', () => {
    expect(
      readImageSize(
        tiffPages([
          [100, 100],
          [321, 123],
        ]),
        'image/tiff',
      ),
    ).toEqual(page);
    const many = Array.from({ length: 65 }, () => [10, 10] as const);
    expect(readImageSize(tiffPages(many), 'image/tiff')).toBeNull();
  });

  it('refuses a TIFF whose pages point back at each other', () => {
    const loop = tiffPages([[10, 10]]);
    loop.writeUInt32LE(8, 8 + 2 + 2 * 12);
    expect(readImageSize(loop, 'image/tiff')).toBeNull();
  });

  it('reads the huge size a small file declares, so the adapter can refuse it', () => {
    const png = bytes(FIXTURES.png);
    png.writeUInt32BE(60_000, 16);
    png.writeUInt32BE(60_000, 20);
    expect(readImageSize(png, 'image/png')).toEqual({ width: 60_000, height: 60_000 });
  });

  it('answers null for a truncated, damaged or unknown header', () => {
    expect(readImageSize(bytes(FIXTURES.png).subarray(0, 18), 'image/png')).toBeNull();
    expect(readImageSize(bytes(FIXTURES.jpeg).subarray(0, 30), 'image/jpeg')).toBeNull();
    expect(readImageSize(Buffer.from('not an image'), 'image/png')).toBeNull();
    expect(readImageSize(bytes(FIXTURES.png), 'image/jpeg')).toBeNull();
    expect(readImageSize(bmpHeader(0, 10), 'image/bmp')).toBeNull();
    expect(readImageSize(bytes(FIXTURES.png), 'application/pdf')).toBeNull();
  });
});
