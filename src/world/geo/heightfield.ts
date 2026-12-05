/**
 * Rapier stores heightfields column-major: index = ix * rows + iz.
 * JSON chunks stay row-major (iz * cols + ix) so they match the geographic grid.
 * The collider is centered on X/Z; heights are meters and are not rescaled (scale.y = 1).
 */
export function packHeightfield(rows: number, cols: number, rowMajor: ArrayLike<number>): Float32Array {
  const packed = new Float32Array(rows * cols);
  for (let iz = 0; iz < rows; iz += 1) {
    for (let ix = 0; ix < cols; ix += 1) {
      packed[ix * rows + iz] = rowMajor[iz * cols + ix] ?? 0;
    }
  }
  return packed;
}

export function sampleRowMajor(
  rows: number,
  cols: number,
  rowMajor: ArrayLike<number>,
  fx: number,
  fz: number,
): number {
  const x = Math.max(0, Math.min(cols - 1.001, fx));
  const z = Math.max(0, Math.min(rows - 1.001, fz));
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = x - x0;
  const tz = z - z0;
  const x1 = Math.min(cols - 1, x0 + 1);
  const z1 = Math.min(rows - 1, z0 + 1);
  const h00 = rowMajor[z0 * cols + x0] ?? 0;
  const h10 = rowMajor[z0 * cols + x1] ?? 0;
  const h01 = rowMajor[z1 * cols + x0] ?? 0;
  const h11 = rowMajor[z1 * cols + x1] ?? 0;
  const hx0 = h00 + (h10 - h00) * tx;
  const hx1 = h01 + (h11 - h01) * tx;
  return hx0 + (hx1 - hx0) * tz;
}

/** Ground keeps the DEM, roads are a minimum height, water starts on the lake bed. */
export const TERRAIN_KIND = {
  ground: 0,
  road: 1,
  water: 2,
} as const;

const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function heightAt(heights: ArrayLike<number>, cols: number, ix: number, iz: number): number {
  return heights[iz * cols + ix] ?? 0;
}

const STEP_EPSILON = 0.0001;

type TerrainKind = (typeof TERRAIN_KIND)[keyof typeof TERRAIN_KIND];

function cellKind(kind: ArrayLike<number>, index: number): TerrainKind {
  const value = kind[index];
  switch (value) {
    case TERRAIN_KIND.ground:
    case TERRAIN_KIND.road:
    case TERRAIN_KIND.water:
      return value;
    default:
      return TERRAIN_KIND.ground;
  }
}

/**
 * Makes a row-major grid drivable.
 * Land (roads and ground) is slope-limited to `maxStep`. A road that already
 * sits with its bank is not dropped into the water; only the water cells ramp,
 * and they never go below `minHeight`.
 * Callers must share vertices across chunk borders before slicing.
 */
export function relaxHeightfield(
  heights: ArrayLike<number>,
  rows: number,
  cols: number,
  maxStep: number,
  kind: ArrayLike<number>,
  minHeight: number,
): number[] {
  const count = rows * cols;
  const original = new Float64Array(count);
  const current = new Float64Array(count);
  for (let index = 0; index < count; index += 1) {
    const value = heights[index];
    const finite = typeof value === "number" && Number.isFinite(value) ? value : minHeight;
    original[index] = finite;
    // Water starts open so it carries the shore constraint without pinning the quay to the bed.
    current[index] = cellKind(kind, index) === TERRAIN_KIND.water ? Number.POSITIVE_INFINITY : finite;
  }
  const passes = Math.max(rows, cols) + 2;

  const eachCell = (reverse: boolean, visit: (ix: number, iz: number) => void): void => {
    if (!reverse) {
      for (let iz = 0; iz < rows; iz += 1) {
        for (let ix = 0; ix < cols; ix += 1) visit(ix, iz);
      }
      return;
    }
    for (let iz = rows - 1; iz >= 0; iz -= 1) {
      for (let ix = cols - 1; ix >= 0; ix -= 1) visit(ix, iz);
    }
  };

  const relaxGroundDown = (): boolean => {
    let changed = false;
    const visit = (ix: number, iz: number): void => {
      const index = iz * cols + ix;
      let ceiling = current[index] ?? minHeight;
      for (const [dx, dz] of NEIGHBORS) {
        const nx = ix + dx;
        const nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        const nIndex = nz * cols + nx;
        ceiling = Math.min(ceiling, (current[nIndex] ?? ceiling) + maxStep);
      }
      const next = Math.max(minHeight, ceiling);
      if (next < (current[index] ?? minHeight) - STEP_EPSILON) {
        current[index] = next;
        changed = true;
      }
    };
    eachCell(false, visit);
    eachCell(true, visit);
    return changed;
  };

  const relaxWaterUp = (): boolean => {
    let changed = false;
    const visit = (ix: number, iz: number): void => {
      const index = iz * cols + ix;
      if (cellKind(kind, index) !== TERRAIN_KIND.water) return;
      let raised = Math.max(minHeight, original[index] ?? minHeight);
      for (const [dx, dz] of NEIGHBORS) {
        const nx = ix + dx;
        const nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        raised = Math.max(raised, (current[nz * cols + nx] ?? raised) - maxStep);
      }
      if (raised > (current[index] ?? minHeight) + STEP_EPSILON) {
        current[index] = raised;
        changed = true;
      }
    };
    eachCell(false, visit);
    eachCell(true, visit);
    return changed;
  };

  for (let pass = 0; pass < passes; pass += 1) {
    if (!relaxGroundDown()) break;
  }
  for (let index = 0; index < count; index += 1) {
    if (cellKind(kind, index) !== TERRAIN_KIND.water) continue;
    current[index] = Math.max(minHeight, original[index] ?? minHeight);
  }
  for (let pass = 0; pass < passes; pass += 1) {
    if (!relaxWaterUp()) break;
  }
  return Array.from(current);
}

export function maxNeighborDelta(heights: ArrayLike<number>, rows: number, cols: number): number {
  let maxDelta = 0;
  for (let iz = 0; iz < rows; iz += 1) {
    for (let ix = 0; ix < cols; ix += 1) {
      const here = heightAt(heights, cols, ix, iz);
      for (const [dx, dz] of NEIGHBORS) {
        const nx = ix + dx;
        const nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        maxDelta = Math.max(maxDelta, Math.abs(here - heightAt(heights, cols, nx, nz)));
      }
    }
  }
  return maxDelta;
}
