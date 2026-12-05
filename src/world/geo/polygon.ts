export interface Rect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export function ringArea(ring: number[][]): number {
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const current = ring[i];
    const next = ring[(i + 1) % ring.length];
    if (!current || !next) continue;
    area += current[0] * next[1] - next[0] * current[1];
  }
  return Math.abs(area) * 0.5;
}

export function sanitizeRing(ring: number[][]): number[][] {
  const cleaned: number[][] = [];
  for (const point of ring) {
    const x = point[0];
    const z = point[1];
    if (x === undefined || z === undefined) continue;
    const last = cleaned[cleaned.length - 1];
    if (last && Math.hypot(last[0] - x, last[1] - z) < 0.05) continue;
    cleaned.push([x, z]);
  }
  if (cleaned.length > 1) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (first && last && Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.05) {
      cleaned.pop();
    }
  }
  return cleaned;
}

export function pointInRing(x: number, z: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const pi = ring[i];
    const pj = ring[j];
    if (!pi || !pj) continue;
    const xi = pi[0];
    const zi = pi[1];
    const xj = pj[0];
    const zj = pj[1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 0.0000001) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function bboxOf(ring: number[][]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const point of ring) {
    const x = point[0] ?? 0;
    const z = point[1] ?? 0;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  return { minX, maxX, minZ, maxZ };
}

/** Douglas–Peucker on an [x, z] ring. */
export function simplifyRing(ring: number[][], epsilon: number): number[][] {
  if (ring.length < 4) return ring.slice();
  const keep = new Array<boolean>(ring.length).fill(false);
  keep[0] = true;
  keep[ring.length - 1] = true;
  const stack: Array<[number, number]> = [[0, ring.length - 1]];
  while (stack.length > 0) {
    const range = stack.pop();
    if (!range) break;
    const [start, end] = range;
    const a = ring[start];
    const b = ring[end];
    if (!a || !b) continue;
    let maxDist = 0;
    let index = -1;
    for (let i = start + 1; i < end; i += 1) {
      const point = ring[i];
      if (!point) continue;
      const dist = pointSegmentDistance(point[0], point[1], a[0], a[1], b[0], b[1]);
      if (dist > maxDist) {
        maxDist = dist;
        index = i;
      }
    }
    if (index >= 0 && maxDist > epsilon) {
      keep[index] = true;
      stack.push([start, index], [index, end]);
    }
  }
  return ring.filter((_, index) => keep[index]);
}

export function pointSegmentDistance(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function insideEdge(x: number, z: number, edge: number, rect: Rect): boolean {
  switch (edge) {
    case 0:
      return x >= rect.minX;
    case 1:
      return x <= rect.maxX;
    case 2:
      return z >= rect.minZ;
    case 3:
      return z <= rect.maxZ;
    default:
      return false;
  }
}

function intersectEdge(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  edge: number,
  rect: Rect,
): { x: number; z: number } {
  const dx = bx - ax;
  const dz = bz - az;
  switch (edge) {
    case 0: {
      const t = dx === 0 ? 0 : (rect.minX - ax) / dx;
      return { x: rect.minX, z: az + dz * t };
    }
    case 1: {
      const t = dx === 0 ? 0 : (rect.maxX - ax) / dx;
      return { x: rect.maxX, z: az + dz * t };
    }
    case 2: {
      const t = dz === 0 ? 0 : (rect.minZ - az) / dz;
      return { x: ax + dx * t, z: rect.minZ };
    }
    case 3: {
      const t = dz === 0 ? 0 : (rect.maxZ - az) / dz;
      return { x: ax + dx * t, z: rect.maxZ };
    }
    default:
      return { x: bx, z: bz };
  }
}

/** Sutherland–Hodgman clip of an [x, z] ring to an axis-aligned rectangle. */
export function clipRingToRect(ring: number[][], rect: Rect): number[][] {
  let output = ring;
  for (let edge = 0; edge < 4; edge += 1) {
    const input = output;
    output = [];
    for (let i = 0; i < input.length; i += 1) {
      const current = input[i];
      const previous = input[(i + input.length - 1) % input.length];
      if (!current || !previous) continue;
      const currIn = insideEdge(current[0], current[1], edge, rect);
      const prevIn = insideEdge(previous[0], previous[1], edge, rect);
      if (currIn) {
        if (!prevIn) {
          const hit = intersectEdge(previous[0], previous[1], current[0], current[1], edge, rect);
          output.push([hit.x, hit.z]);
        }
        output.push([current[0], current[1]]);
      } else if (prevIn) {
        const hit = intersectEdge(previous[0], previous[1], current[0], current[1], edge, rect);
        output.push([hit.x, hit.z]);
      }
    }
  }
  return output;
}

export interface PolyPoint {
  x: number;
  y: number;
  z: number;
}

const INSIDE = 0;
const LEFT = 1;
const RIGHT = 2;
const BOTTOM = 4;
const TOP = 8;

function outCode(x: number, z: number, rect: Rect): number {
  let code = INSIDE;
  if (x < rect.minX) code |= LEFT;
  else if (x > rect.maxX) code |= RIGHT;
  if (z < rect.minZ) code |= BOTTOM;
  else if (z > rect.maxZ) code |= TOP;
  return code;
}

function clipSegment(
  a: PolyPoint,
  b: PolyPoint,
  rect: Rect,
): { a: PolyPoint; b: PolyPoint } | null {
  let ax = a.x;
  let az = a.z;
  let bx = b.x;
  let bz = b.z;
  let codeA = outCode(ax, az, rect);
  let codeB = outCode(bx, bz, rect);
  while (true) {
    if (!(codeA | codeB)) {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1;
      const ta = ((ax - a.x) * dx + (az - a.z) * dz) / len2;
      const tb = ((bx - a.x) * dx + (bz - a.z) * dz) / len2;
      return {
        a: { x: ax, z: az, y: a.y + (b.y - a.y) * ta },
        b: { x: bx, z: bz, y: a.y + (b.y - a.y) * tb },
      };
    }
    if (codeA & codeB) return null;
    const code = codeA || codeB;
    let x = 0;
    let z = 0;
    if (code & TOP) {
      x = ax + ((bx - ax) * (rect.maxZ - az)) / (bz - az || 1e-8);
      z = rect.maxZ;
    } else if (code & BOTTOM) {
      x = ax + ((bx - ax) * (rect.minZ - az)) / (bz - az || 1e-8);
      z = rect.minZ;
    } else if (code & RIGHT) {
      z = az + ((bz - az) * (rect.maxX - ax)) / (bx - ax || 1e-8);
      x = rect.maxX;
    } else {
      z = az + ((bz - az) * (rect.minX - ax)) / (bx - ax || 1e-8);
      x = rect.minX;
    }
    if (code === codeA) {
      ax = x;
      az = z;
      codeA = outCode(ax, az, rect);
    } else {
      bx = x;
      bz = z;
      codeB = outCode(bx, bz, rect);
    }
  }
}

/** Split a polyline into the pieces that lie inside the rectangle. */
export function clipPolyline(points: PolyPoint[], rect: Rect): PolyPoint[][] {
  const pieces: PolyPoint[][] = [];
  let current: PolyPoint[] | null = null;
  for (let i = 0; i < points.length - 1; i += 1) {
    const start = points[i];
    const end = points[i + 1];
    if (!start || !end) continue;
    const clipped = clipSegment(start, end, rect);
    if (!clipped) {
      if (current && current.length > 1) pieces.push(current);
      current = null;
      continue;
    }
    if (!current) current = [clipped.a];
    else {
      const last = current[current.length - 1];
      if (!last || Math.hypot(last.x - clipped.a.x, last.z - clipped.a.z) > 0.05) {
        if (current.length > 1) pieces.push(current);
        current = [clipped.a];
      }
    }
    current.push(clipped.b);
  }
  if (current && current.length > 1) pieces.push(current);
  return pieces;
}
