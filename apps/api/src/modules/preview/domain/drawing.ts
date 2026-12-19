/**
 * A CAD drawing reduced to what a page needs: paths and text, in drawing units, with every block
 * reference, mirror and array already resolved.
 *
 * The DWG reader (`dwg-reader.process.ts`, a separate process) hands over the drawing's model
 * space, its block definitions and its layers as plain data; this file turns that into
 * {@link DrawingPrimitive}s, which `drawing-pdf.ts` draws onto one PDF page. Nothing here knows
 * about PDF, and nothing here runs the reader.
 *
 * What is drawn: lines, circles, arcs, ellipses, light and 2D polylines (with bulges), splines,
 * solids, hatches (solid ones filled, patterned ones as a light tint inside their boundary), text,
 * multiline text (formatting codes removed), block references with their attributes (rows and
 * columns too) and dimensions (through the block the CAD program drew for them). Layers that are
 * off, frozen or set not to plot are left out, and so is the `Defpoints` layer. Everything is
 * plotted in black: a controlled copy is read, not colour-matched.
 *
 * What is not: paper-space layouts and their viewports (the model space is the page), line types
 * (all lines solid), line weights (one thin weight), images, OLE objects, 3D solids, tables and
 * multileaders. That is the honest limit of a free reader; the report for the owner says so.
 */

export interface DrawingPoint {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

/** Any entity as the reader produced it: a type, a layer, and fields that depend on the type. */
export interface DrawingEntity {
  readonly type: string;
  readonly layer?: string;
  readonly [field: string]: unknown;
}

export interface DrawingLayer {
  readonly off: boolean;
  readonly frozen: boolean;
  /** False for a layer set not to plot. */
  readonly plot: boolean;
}

export interface DrawingSource {
  readonly entities: readonly DrawingEntity[];
  readonly blocks: Readonly<
    Record<
      string,
      { readonly basePoint: DrawingPoint; readonly entities: readonly DrawingEntity[] }
    >
  >;
  readonly layers: Readonly<Record<string, DrawingLayer>>;
  /** `$INSUNITS`: 0 unitless, 1 inch, 2 foot, 4 millimetre, 5 centimetre, 6 metre. */
  readonly units: number;
}

export type TextAlign = 'left' | 'center' | 'right';
export type TextBaseline = 'baseline' | 'bottom' | 'middle' | 'top';

export type DrawingPrimitive =
  | {
      readonly kind: 'path';
      readonly points: readonly (readonly [number, number])[];
      readonly closed: boolean;
      /** `solid` for a solid fill, `tint` for a patterned hatch, absent for a line. */
      readonly fill?: 'solid' | 'tint';
    }
  | {
      readonly kind: 'text';
      /** The alignment point. */
      readonly x: number;
      readonly y: number;
      readonly height: number;
      /** Radians, counter-clockwise. */
      readonly rotation: number;
      readonly widthFactor: number;
      readonly align: TextAlign;
      readonly baseline: TextBaseline;
      readonly value: string;
    };

/** A 2D affine transform: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** Nested block references deeper than this are not followed: a cycle is a broken file. */
const MAX_DEPTH = 16;
/** Primitives beyond this end the drawing: an array of a million inserts is an attack. */
export const MAX_PRIMITIVES = 400_000;

export function flattenDrawing(source: DrawingSource): DrawingPrimitive[] {
  const out: DrawingPrimitive[] = [];
  const context: Context = { source, out };
  for (const entity of source.entities) {
    drawEntity(context, entity, IDENTITY, 0);
    if (out.length >= MAX_PRIMITIVES) {
      break;
    }
  }
  return out;
}

interface Context {
  readonly source: DrawingSource;
  readonly out: DrawingPrimitive[];
}

function visible(source: DrawingSource, entity: DrawingEntity): boolean {
  if (entity['isVisible'] === false) {
    return false;
  }
  const name = entity.layer ?? '0';
  if (name.toLowerCase() === 'defpoints') {
    return false;
  }
  const layer = source.layers[name];
  return layer === undefined || (!layer.off && !layer.frozen && layer.plot);
}

function drawEntity(context: Context, entity: DrawingEntity, m: Matrix, depth: number): void {
  if (context.out.length >= MAX_PRIMITIVES || !visible(context.source, entity)) {
    return;
  }
  // An entity whose extrusion points down is drawn mirrored in its own coordinate system.
  const extrusion = point(entity['extrusionDirection']);
  const local =
    extrusion !== null && extrusion.z !== undefined && extrusion.z < 0
      ? multiply(m, [-1, 0, 0, 1, 0, 0])
      : m;
  switch (entity.type) {
    case 'LINE': {
      const start = point(entity['startPoint']);
      const end = point(entity['endPoint']);
      if (start !== null && end !== null) {
        path(context, m, [start, end], false);
      }
      return;
    }
    case 'CIRCLE': {
      const center = point(entity['center']);
      const radius = number(entity['radius']);
      if (center !== null && radius > 0) {
        path(context, local, arcPoints(center, radius, 0, Math.PI * 2), true);
      }
      return;
    }
    case 'ARC': {
      const center = point(entity['center']);
      const radius = number(entity['radius']);
      if (center !== null && radius > 0) {
        const start = number(entity['startAngle']);
        let end = number(entity['endAngle']);
        if (end <= start) {
          end += Math.PI * 2;
        }
        path(context, local, arcPoints(center, radius, start, end), false);
      }
      return;
    }
    case 'ELLIPSE': {
      const center = point(entity['center']);
      const major = point(entity['majorAxisEndPoint']);
      if (center !== null && major !== null) {
        path(
          context,
          m,
          ellipsePoints(
            center,
            major,
            number(entity['axisRatio']),
            number(entity['startAngle']),
            number(entity['endAngle']),
          ),
          false,
        );
      }
      return;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE2D': {
      const vertices = array(entity['vertices'])
        .map((vertex) => ({
          at: point(vertex),
          bulge: number((vertex as Record<string, unknown>)['bulge']),
        }))
        .filter((vertex): vertex is { at: DrawingPoint; bulge: number } => vertex.at !== null);
      // LibreDWG keeps each entity's own flag bits: on an LWPOLYLINE "closed" is 512 (bit 1 there
      // only says an extrusion is stored); on an old-style POLYLINE it is bit 1, as in DXF.
      const closedBit = entity.type === 'LWPOLYLINE' ? 512 : 1;
      const closed = (number(entity['flag']) & closedBit) === closedBit;
      path(
        context,
        entity.type === 'LWPOLYLINE' ? local : m,
        bulgedPoints(vertices, closed),
        closed,
      );
      return;
    }
    case 'POLYLINE3D': {
      const vertices = array(entity['vertices']).map(point).filter(isPoint);
      path(context, m, vertices, (number(entity['flag']) & 1) === 1);
      return;
    }
    case 'SPLINE': {
      path(context, m, splinePoints(entity), (number(entity['flag']) & 1) === 1);
      return;
    }
    case 'SOLID':
    case 'TRACE': {
      const corners = ['corner1', 'corner2', 'corner4', 'corner3']
        .map((key) => point(entity[key]))
        .filter(isPoint);
      if (corners.length >= 3) {
        fill(context, local, corners, 'solid');
      }
      return;
    }
    case 'HATCH': {
      const kind = number(entity['solidFill']) === 1 ? 'solid' : 'tint';
      for (const boundary of array(entity['boundaryPaths'])) {
        const outline = hatchBoundary(boundary as Record<string, unknown>);
        if (outline.length >= 3) {
          fill(context, local, outline, kind);
        }
      }
      return;
    }
    case 'TEXT':
    case 'ATTDEF': {
      if (entity.type === 'ATTDEF') {
        // A definition's default shows only through its ATTRIB on an insert.
        return;
      }
      text(context, local, entity);
      return;
    }
    case 'MTEXT': {
      mtext(context, local, entity);
      return;
    }
    case 'INSERT': {
      insert(context, entity, m, depth);
      return;
    }
    case 'DIMENSION': {
      // The CAD program already drew the dimension as an anonymous block, in world coordinates.
      const name = typeof entity['name'] === 'string' ? entity['name'] : '';
      const block = context.source.blocks[name];
      if (block !== undefined && depth < MAX_DEPTH) {
        for (const child of block.entities) {
          drawEntity(context, child, m, depth + 1);
        }
      }
      return;
    }
    default:
      // ATTRIB at top level duplicates the insert's own attributes; POINT, VIEWPORT, IMAGE and
      // the rest are not drawn (see the file comment).
      return;
  }
}

function insert(context: Context, entity: DrawingEntity, m: Matrix, depth: number): void {
  const name = typeof entity['name'] === 'string' ? entity['name'] : '';
  const block = context.source.blocks[name];
  const at = point(entity['insertionPoint']) ?? { x: 0, y: 0 };
  const sx = numberOr(entity['xScale'], 1);
  const sy = numberOr(entity['yScale'], 1);
  const rotation = number(entity['rotation']);
  const columns = Math.min(Math.max(1, number(entity['columnCount'])), 1000);
  const rows = Math.min(Math.max(1, number(entity['rowCount'])), 1000);
  const columnSpacing = number(entity['columnSpacing']);
  const rowSpacing = number(entity['rowSpacing']);
  if (block !== undefined && depth < MAX_DEPTH) {
    const base = block.basePoint;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        let local = multiply(m, translate(at.x, at.y));
        local = multiply(local, rotate(rotation));
        local = multiply(local, translate(column * columnSpacing, row * rowSpacing));
        local = multiply(local, [sx, 0, 0, sy, 0, 0]);
        local = multiply(local, translate(-base.x, -base.y));
        for (const child of block.entities) {
          drawEntity(context, child, local, depth + 1);
          if (context.out.length >= MAX_PRIMITIVES) {
            return;
          }
        }
      }
    }
  }
  // Attributes carry their own position in the insert's parent coordinates.
  for (const attribute of array(entity['attribs'])) {
    const record = attribute as Record<string, unknown>;
    if (record['isVisible'] === false || (number(record['flags']) & 1) === 1) {
      continue; // invisible attribute
    }
    const body = record['text'];
    if (typeof body === 'object' && body !== null) {
      text(context, m, {
        ...(body as Record<string, unknown>),
        type: 'TEXT',
        layer: typeof record['layer'] === 'string' ? record['layer'] : '0',
      });
    }
  }
}

// --- Text ---------------------------------------------------------------------------------------

const HALIGN: Record<number, TextAlign> = {
  0: 'left',
  1: 'center',
  2: 'right',
  3: 'center',
  4: 'center',
  5: 'center',
};
const VALIGN: Record<number, TextBaseline> = { 0: 'baseline', 1: 'bottom', 2: 'middle', 3: 'top' };

function text(context: Context, m: Matrix, entity: DrawingEntity): void {
  const value = decodeTextCodes(typeof entity['text'] === 'string' ? entity['text'] : '');
  const height = number(entity['textHeight']);
  if (value.trim() === '' || height <= 0) {
    return;
  }
  const halign = number(entity['halign']);
  const valign = number(entity['valign']);
  // DXF: the second point is the alignment point unless the text is left/baseline aligned.
  const anchor =
    halign === 0 && valign === 0
      ? point(entity['startPoint'])
      : (point(entity['endPoint']) ?? point(entity['startPoint']));
  if (anchor === null) {
    return;
  }
  // "Middle" (4) centres both ways, whatever the vertical alignment says.
  const baseline: TextBaseline = halign === 4 ? 'middle' : (VALIGN[valign] ?? 'baseline');
  emitText(
    context,
    m,
    anchor,
    value,
    height,
    number(entity['rotation']),
    numberOr(entity['xScale'], 1),
    HALIGN[halign] ?? 'left',
    baseline,
  );
}

function mtext(context: Context, m: Matrix, entity: DrawingEntity): void {
  const raw = typeof entity['text'] === 'string' ? entity['text'] : '';
  const height = number(entity['textHeight']);
  const anchor = point(entity['insertionPoint']);
  if (anchor === null || height <= 0) {
    return;
  }
  const lines = stripMText(raw).split('\n');
  const attachment = numberOr(entity['attachmentPoint'], 1);
  const align: TextAlign = (['left', 'center', 'right'] as const)[(attachment - 1) % 3] ?? 'left';
  const row = Math.floor((attachment - 1) / 3); // 0 top, 1 middle, 2 bottom
  const spacing = height * 1.666 * numberOr(entity['lineSpacing'], 1);
  const block = height + spacing * (lines.length - 1);
  // The top of the first line, relative to the anchor.
  const top = row === 0 ? 0 : row === 1 ? block / 2 : block;
  const direction = point(entity['direction']);
  const rotation =
    direction !== null && (direction.x !== 0 || direction.y !== 0)
      ? Math.atan2(direction.y, direction.x)
      : number(entity['rotation']);
  lines.forEach((line, index) => {
    if (line.trim() === '') {
      return;
    }
    // Baseline of this line, in the text's own frame (y up), then rotated into place.
    const dy = top - height - index * spacing;
    const x = anchor.x - Math.sin(rotation) * dy;
    const y = anchor.y + Math.cos(rotation) * dy;
    emitText(context, m, { x, y }, line, height, rotation, 1, align, 'baseline');
  });
}

function emitText(
  context: Context,
  m: Matrix,
  anchor: DrawingPoint,
  value: string,
  height: number,
  rotation: number,
  widthFactor: number,
  align: TextAlign,
  baseline: TextBaseline,
): void {
  const [x, y] = apply(m, anchor.x, anchor.y);
  // The text's own "up" vector through the transform gives the drawn height and angle.
  const [ux, uy] = applyVector(m, -Math.sin(rotation) * height, Math.cos(rotation) * height);
  const [rx, ry] = applyVector(m, Math.cos(rotation), Math.sin(rotation));
  context.out.push({
    kind: 'text',
    x,
    y,
    height: Math.hypot(ux, uy),
    rotation: Math.atan2(ry, rx),
    widthFactor,
    align,
    baseline,
    value,
  });
}

/** `%%d` and friends, the special-character codes of single-line text. */
export function decodeTextCodes(value: string): string {
  return value
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%%/g, '%')
    .replace(/%%[uUoOkK]/g, '')
    .replace(/%%(\d{3})/g, (_match, code: string) => String.fromCharCode(Number(code)));
}

/** Multiline text without its formatting codes: paragraphs become lines, stacks become `a/b`. */
export function stripMText(value: string): string {
  let out = '';
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index] ?? '';
    // A document number field is text, not a formatting group.
    const field = /^\{\{\s*[A-Za-z]+\s*\}\}/.exec(value.slice(index));
    if (field !== null) {
      out += field[0];
      index += field[0].length - 1;
      continue;
    }
    if (char === '{' || char === '}') {
      continue;
    }
    if (char !== '\\') {
      out += char;
      continue;
    }
    const code = value[index + 1] ?? '';
    index += 1;
    switch (code) {
      case 'P':
        out += '\n';
        break;
      case '~':
        out += ' ';
        break;
      case '\\':
      case '{':
      case '}':
        out += code;
        break;
      case 'S': {
        const end = value.indexOf(';', index);
        const stack = end < 0 ? '' : value.slice(index + 1, end);
        out += stack.replace(/[#^]/, '/');
        index = end < 0 ? value.length : end;
        break;
      }
      case 'L':
      case 'l':
      case 'O':
      case 'o':
      case 'K':
      case 'k':
        break;
      default: {
        // \f…; \H…; \C…; \W…; \Q…; \T…; \A…; \p…; and the rest: skip to the semicolon.
        const end = value.indexOf(';', index);
        index = end < 0 ? value.length : end;
      }
    }
  }
  return decodeTextCodes(out);
}

// --- Geometry -----------------------------------------------------------------------------------

function path(context: Context, m: Matrix, points: readonly DrawingPoint[], closed: boolean): void {
  if (points.length < 2) {
    return;
  }
  context.out.push({ kind: 'path', points: points.map((p) => apply(m, p.x, p.y)), closed });
}

function fill(
  context: Context,
  m: Matrix,
  points: readonly DrawingPoint[],
  kind: 'solid' | 'tint',
): void {
  context.out.push({
    kind: 'path',
    points: points.map((p) => apply(m, p.x, p.y)),
    closed: true,
    fill: kind,
  });
}

function arcPoints(
  center: DrawingPoint,
  radius: number,
  start: number,
  end: number,
): DrawingPoint[] {
  const steps = Math.max(8, Math.ceil(((end - start) / (Math.PI * 2)) * 72));
  const points: DrawingPoint[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const angle = start + ((end - start) * step) / steps;
    points.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
  }
  return points;
}

function ellipsePoints(
  center: DrawingPoint,
  major: DrawingPoint,
  ratio: number,
  start: number,
  endRaw: number,
): DrawingPoint[] {
  let end = endRaw;
  if (end <= start) {
    end += Math.PI * 2;
  }
  const minor = { x: -major.y * ratio, y: major.x * ratio };
  const steps = Math.max(8, Math.ceil(((end - start) / (Math.PI * 2)) * 96));
  const points: DrawingPoint[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const t = start + ((end - start) * step) / steps;
    points.push({
      x: center.x + Math.cos(t) * major.x + Math.sin(t) * minor.x,
      y: center.y + Math.cos(t) * major.y + Math.sin(t) * minor.y,
    });
  }
  return points;
}

/** A polyline's vertices with each bulge (tan of a quarter of the arc's angle) drawn as an arc. */
export function bulgedPoints(
  vertices: readonly { readonly at: DrawingPoint; readonly bulge: number }[],
  closed: boolean,
): DrawingPoint[] {
  const points: DrawingPoint[] = [];
  const count = vertices.length;
  for (let index = 0; index < count; index += 1) {
    const current = vertices[index];
    if (current === undefined) {
      continue;
    }
    points.push(current.at);
    const next = vertices[(index + 1) % count];
    if (next === undefined || (!closed && index === count - 1) || current.bulge === 0) {
      continue;
    }
    const sweep = 4 * Math.atan(current.bulge);
    const chord = Math.hypot(next.at.x - current.at.x, next.at.y - current.at.y);
    if (chord === 0) {
      continue;
    }
    const radius = chord / (2 * Math.sin(Math.abs(sweep) / 2));
    const middle = { x: (current.at.x + next.at.x) / 2, y: (current.at.y + next.at.y) / 2 };
    const toCenter = radius * Math.cos(Math.abs(sweep) / 2);
    const nx = -(next.at.y - current.at.y) / chord;
    const ny = (next.at.x - current.at.x) / chord;
    const side = sweep > 0 ? 1 : -1;
    const center = { x: middle.x + nx * toCenter * side, y: middle.y + ny * toCenter * side };
    const start = Math.atan2(current.at.y - center.y, current.at.x - center.x);
    const steps = Math.max(4, Math.ceil((Math.abs(sweep) / (Math.PI * 2)) * 72));
    for (let step = 1; step < steps; step += 1) {
      const angle = start + (sweep * step) / steps;
      points.push({
        x: center.x + radius * Math.cos(angle),
        y: center.y + radius * Math.sin(angle),
      });
    }
  }
  return points;
}

function splinePoints(entity: DrawingEntity): DrawingPoint[] {
  const control = array(entity['controlPoints']).map(point).filter(isPoint);
  const knots = array(entity['knots']).map(number);
  const degree = numberOr(entity['degree'], 3);
  if (control.length > degree && knots.length === control.length + degree + 1) {
    const weights = array(entity['weights']).map(number);
    return bSpline(control, knots, degree, weights.length === control.length ? weights : null);
  }
  const fit = array(entity['fitPoints']).map(point).filter(isPoint);
  return fit.length >= 2 ? catmullRom(fit) : control;
}

/** De Boor's algorithm, rational when weights are given, sampled evenly in the knot range. */
function bSpline(
  control: readonly DrawingPoint[],
  knots: readonly number[],
  degree: number,
  weights: readonly number[] | null,
): DrawingPoint[] {
  const low = knots[degree] ?? 0;
  const high = knots[knots.length - degree - 1] ?? 1;
  const samples = Math.min(2000, Math.max(16, control.length * 12));
  const points: DrawingPoint[] = [];
  for (let sample = 0; sample <= samples; sample += 1) {
    const t = low + ((high - low) * sample) / samples;
    let span = degree;
    while (span < knots.length - degree - 2 && t >= (knots[span + 1] ?? Infinity)) {
      span += 1;
    }
    const d: [number, number, number][] = [];
    for (let j = 0; j <= degree; j += 1) {
      const p = control[span - degree + j] ?? { x: 0, y: 0 };
      const w = weights?.[span - degree + j] ?? 1;
      d.push([p.x * w, p.y * w, w]);
    }
    for (let r = 1; r <= degree; r += 1) {
      for (let j = degree; j >= r; j -= 1) {
        const left = knots[j + span - degree] ?? 0;
        const right = knots[j + 1 + span - r] ?? 1;
        const alpha = right === left ? 0 : (t - left) / (right - left);
        const a = d[j - 1] ?? [0, 0, 1];
        const b = d[j] ?? [0, 0, 1];
        d[j] = [
          (1 - alpha) * a[0] + alpha * b[0],
          (1 - alpha) * a[1] + alpha * b[1],
          (1 - alpha) * a[2] + alpha * b[2],
        ];
      }
    }
    const result = d[degree] ?? [0, 0, 1];
    points.push({ x: result[0] / (result[2] || 1), y: result[1] / (result[2] || 1) });
  }
  return points;
}

function catmullRom(points: readonly DrawingPoint[]): DrawingPoint[] {
  const out: DrawingPoint[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[Math.max(0, index - 1)] ?? { x: 0, y: 0 };
    const p1 = points[index] ?? { x: 0, y: 0 };
    const p2 = points[index + 1] ?? { x: 0, y: 0 };
    const p3 = points[Math.min(points.length - 1, index + 2)] ?? { x: 0, y: 0 };
    for (let step = 0; step < 12; step += 1) {
      const t = step / 12;
      const t2 = t * t;
      const t3 = t2 * t;
      const at = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: at(p0.x, p1.x, p2.x, p3.x), y: at(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  const last = points[points.length - 1];
  if (last !== undefined) {
    out.push(last);
  }
  return out;
}

function hatchBoundary(boundary: Record<string, unknown>): DrawingPoint[] {
  const vertices = array(boundary['vertices']);
  if (vertices.length > 0) {
    return bulgedPoints(
      vertices.map((vertex) => ({
        at: point(vertex) ?? { x: 0, y: 0 },
        bulge: number((vertex as Record<string, unknown>)['bulge']),
      })),
      true,
    );
  }
  const points: DrawingPoint[] = [];
  for (const edgeRaw of array(boundary['edges'])) {
    const edge = edgeRaw as Record<string, unknown>;
    const start = point(edge['start']);
    const end = point(edge['end']);
    const center = point(edge['center']);
    if (start !== null && end !== null) {
      points.push(start, end);
    } else if (center !== null && edge['radius'] !== undefined) {
      let from = number(edge['startAngle']);
      let to = number(edge['endAngle']);
      if (edge['isCCW'] === false || edge['isCcw'] === 0) {
        [from, to] = [-from, -to];
      }
      if (to <= from) {
        to += Math.PI * 2;
      }
      points.push(...arcPoints(center, number(edge['radius']), from, to));
    }
  }
  return points;
}

// --- Plumbing -----------------------------------------------------------------------------------

function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function translate(x: number, y: number): Matrix {
  return [1, 0, 0, 1, x, y];
}

function rotate(angle: number): Matrix {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [cos, sin, -sin, cos, 0, 0];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function applyVector(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y, m[1] * x + m[3] * y];
}

function point(value: unknown): DrawingPoint | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const x = record['x'];
  const y = record['y'];
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    return null;
  }
  const z = record['z'];
  return typeof z === 'number' ? { x, y, z } : { x, y };
}

function isPoint(value: DrawingPoint | null): value is DrawingPoint {
  return value !== null;
}

function number(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value !== 0 ? value : fallback;
}

function array(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}
