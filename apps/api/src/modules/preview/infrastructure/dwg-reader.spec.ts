import { describe, expect, it } from 'vitest';

import { toSource } from './dwg-reader';

describe('toSource', () => {
  it('keeps model space, named blocks, layer visibility and units', () => {
    const source = toSource({
      header: { INSUNITS: 4 },
      entities: [
        { type: 'LINE', layer: '0' },
        { type: 'LINE', layer: '0', isInPaperSpace: true },
      ],
      tables: {
        LAYER: {
          entries: [
            { name: 'HIDE', off: true, frozen: false, plotFlag: 1 },
            { name: 'NP', off: false, frozen: false, plotFlag: 0 },
          ],
        },
        BLOCK_RECORD: {
          entries: [
            { name: '*Model_Space', entities: [{ type: 'LINE' }] },
            { name: 'TB', basePoint: { x: 1, y: 2, z: 0 }, entities: [{ type: 'CIRCLE' }] },
          ],
        },
      },
    });
    expect(source.entities).toHaveLength(1);
    expect(Object.keys(source.blocks)).toEqual(['TB']);
    expect(source.blocks['TB']?.basePoint).toEqual({ x: 1, y: 2 });
    expect(source.layers['HIDE']).toEqual({ off: true, frozen: false, plot: true });
    expect(source.layers['NP']?.plot).toBe(false);
    expect(source.units).toBe(4);
  });

  it('ignores the plot setting when no layer says plot', () => {
    const source = toSource({
      tables: {
        LAYER: {
          entries: [
            { name: 'A', plotFlag: 0 },
            { name: 'B', plotFlag: 0 },
          ],
        },
      },
    });
    expect(source.layers['A']?.plot).toBe(true);
  });
});
