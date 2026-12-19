import { describe, expect, it } from 'vitest';

import {
  type DrawingPrimitive,
  type DrawingSource,
  bulgedPoints,
  flattenDrawing,
  stripMText,
} from './drawing';

function source(
  entities: DrawingSource['entities'],
  extra: Partial<DrawingSource> = {},
): DrawingSource {
  return { entities, blocks: {}, layers: {}, units: 4, ...extra };
}

function paths(out: readonly DrawingPrimitive[]) {
  return out.filter((primitive) => primitive.kind === 'path');
}

function texts(out: readonly DrawingPrimitive[]) {
  return out.filter((primitive) => primitive.kind === 'text');
}

describe('flattenDrawing', () => {
  it('closes an LWPOLYLINE on LibreDWG flag 512, not on bit 1', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const closed = paths(
      flattenDrawing(source([{ type: 'LWPOLYLINE', layer: '0', flag: 512, vertices: square }])),
    );
    const open = paths(
      flattenDrawing(source([{ type: 'LWPOLYLINE', layer: '0', flag: 1, vertices: square }])),
    );
    expect(closed[0]).toMatchObject({ closed: true });
    expect(open[0]).toMatchObject({ closed: false });
  });

  it('draws a line as a two-point path', () => {
    const out = flattenDrawing(
      source([{ type: 'LINE', layer: '0', startPoint: { x: 0, y: 0 }, endPoint: { x: 10, y: 5 } }]),
    );
    expect(out).toEqual([
      {
        kind: 'path',
        points: [
          [0, 0],
          [10, 5],
        ],
        closed: false,
      },
    ]);
  });

  it('leaves out layers that are off, frozen, not plotted, and Defpoints', () => {
    const line = (layer: string) => ({
      type: 'LINE',
      layer,
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 1, y: 1 },
    });
    const out = flattenDrawing(
      source([line('OFF'), line('FROZEN'), line('NOPLOT'), line('Defpoints'), line('SHOWN')], {
        layers: {
          OFF: { off: true, frozen: false, plot: true },
          FROZEN: { off: false, frozen: true, plot: true },
          NOPLOT: { off: false, frozen: false, plot: false },
          SHOWN: { off: false, frozen: false, plot: true },
        },
      }),
    );
    expect(out).toHaveLength(1);
  });

  it('places a block reference with its rotation, scale and base point, and its attributes', () => {
    const out = flattenDrawing(
      source(
        [
          {
            type: 'INSERT',
            layer: '0',
            name: 'B',
            insertionPoint: { x: 100, y: 0 },
            xScale: 2,
            yScale: 2,
            rotation: Math.PI / 2,
            attribs: [
              {
                type: 'ATTRIB',
                layer: '0',
                flags: 0,
                text: {
                  text: '{{DocNo}}',
                  textHeight: 3,
                  startPoint: { x: 1, y: 2 },
                  rotation: 0,
                  halign: 0,
                  valign: 0,
                },
              },
            ],
          },
        ],
        {
          blocks: {
            B: {
              basePoint: { x: 1, y: 0 },
              entities: [
                { type: 'LINE', layer: '0', startPoint: { x: 1, y: 0 }, endPoint: { x: 2, y: 0 } },
              ],
            },
          },
        },
      ),
    );
    const [line] = paths(out);
    expect(line?.points[0]?.[0]).toBeCloseTo(100);
    expect(line?.points[0]?.[1]).toBeCloseTo(0);
    expect(line?.points[1]?.[0]).toBeCloseTo(100);
    expect(line?.points[1]?.[1]).toBeCloseTo(2);
    expect(texts(out)).toEqual([
      expect.objectContaining({
        value: '{{DocNo}}',
        x: 1,
        y: 2,
        height: 3,
        align: 'left',
        baseline: 'baseline',
      }),
    ]);
  });

  it('draws a dimension through its own block', () => {
    const out = flattenDrawing(
      source([{ type: 'DIMENSION', layer: '0', name: '*D1' }], {
        blocks: {
          '*D1': {
            basePoint: { x: 0, y: 0 },
            entities: [
              {
                type: 'MTEXT',
                layer: '0',
                text: '80',
                textHeight: 2.5,
                insertionPoint: { x: 40, y: 10 },
                attachmentPoint: 8,
              },
            ],
          },
        },
      }),
    );
    expect(texts(out)).toEqual([expect.objectContaining({ value: '80', align: 'center' })]);
  });

  it('closes a circle and fills a solid hatch', () => {
    const out = flattenDrawing(
      source([
        { type: 'CIRCLE', layer: '0', center: { x: 0, y: 0 }, radius: 5 },
        {
          type: 'HATCH',
          layer: '0',
          solidFill: 1,
          boundaryPaths: [
            {
              vertices: [
                { x: 0, y: 0 },
                { x: 1, y: 0 },
                { x: 1, y: 1 },
              ],
            },
          ],
        },
      ]),
    );
    expect(out[0]).toMatchObject({ kind: 'path', closed: true });
    expect(out[1]).toMatchObject({ kind: 'path', fill: 'solid' });
  });
});

describe('text helpers', () => {
  it('strips multiline text formatting and keeps paragraphs and fields', () => {
    expect(stripMText('Line one\\PLine {\\fArial|b1;two} {{Revision}}\\~%%d')).toBe(
      'Line one\nLine two {{Revision}} °',
    );
    expect(stripMText('\\S1/2;"')).toBe('1/2"');
  });

  it('draws a bulge of 1 as a half circle', () => {
    const points = bulgedPoints(
      [
        { at: { x: 0, y: 0 }, bulge: 1 },
        { at: { x: 2, y: 0 }, bulge: 0 },
      ],
      false,
    );
    const lowest = Math.min(...points.map((p) => p.y));
    const highest = Math.max(...points.map((p) => p.y));
    // Counter-clockwise from (0,0) to (2,0): the arc swings below the chord, radius 1.
    expect(lowest).toBeCloseTo(-1, 1);
    expect(highest).toBeCloseTo(0, 5);
  });
});
