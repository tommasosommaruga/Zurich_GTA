import type { RoadGraphFile, RoadKind } from "../world/types";

export interface Block {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minCx: number;
  maxCx: number;
  minCz: number;
  maxCz: number;
}

export interface StreetStand {
  x: number;
  z: number;
  heading: number;
}

const DRIVABLE: ReadonlySet<RoadKind> = new Set([
  "primary",
  "secondary",
  "residential",
  "cobble",
  "service",
]);

/** Four chunks: the spawn tile, plus east, north, and northeast. */
export function paradeBlock(spawnX: number, spawnZ: number, chunkSize: number): Block {
  const cx = Math.floor(spawnX / chunkSize);
  const cz = Math.floor(spawnZ / chunkSize);
  const minCx = cx;
  const maxCx = cx + 1;
  const minCz = cz - 1;
  const maxCz = cz;
  return {
    minCx,
    maxCx,
    minCz,
    maxCz,
    minX: minCx * chunkSize,
    maxX: (maxCx + 1) * chunkSize,
    minZ: minCz * chunkSize,
    maxZ: (maxCz + 1) * chunkSize,
  };
}

export function insideBlock(x: number, z: number, block: Block): boolean {
  return x >= block.minX && x < block.maxX && z >= block.minZ && z < block.maxZ;
}

export function headingBetween(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(bx - ax, -(bz - az));
}

interface EdgeMid {
  x: number;
  z: number;
  heading: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  length: number;
}

function drivableEdges(graph: RoadGraphFile, block: Block): EdgeMid[] {
  const edges: EdgeMid[] = [];
  for (const edge of graph.edges) {
    if (!DRIVABLE.has(edge.kind)) continue;
    const a = graph.nodes[edge.a];
    const b = graph.nodes[edge.b];
    if (!a || !b) continue;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 8) continue;
    const x = (a.x + b.x) / 2;
    const z = (a.z + b.z) / 2;
    if (!insideBlock(x, z, block)) continue;
    edges.push({
      x,
      z,
      heading: headingBetween(a.x, a.z, b.x, b.z),
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      length,
    });
  }
  return edges;
}

function along(edge: EdgeMid, t: number): StreetStand {
  return {
    x: edge.ax + (edge.bx - edge.ax) * t,
    z: edge.az + (edge.bz - edge.az) * t,
    heading: edge.heading,
  };
}

/** Stand on the nearest street, looking toward the far end of that edge. */
export function standOnStreet(
  graph: RoadGraphFile,
  x: number,
  z: number,
  block: Block,
): StreetStand {
  const edges = drivableEdges(graph, block);
  let best: EdgeMid | null = null;
  let bestDistance = Infinity;
  for (const edge of edges) {
    const distance = Math.hypot(edge.x - x, edge.z - z);
    if (distance < bestDistance) {
      best = edge;
      bestDistance = distance;
    }
  }
  if (!best) return { x, z, heading: 0 };
  return along(best, 0.22);
}

/** Two cars on the street the player is facing, then another nearby curb. */
export function parkSpots(graph: RoadGraphFile, stand: StreetStand, block: Block): StreetStand[] {
  const edges = drivableEdges(graph, block);
  let home: EdgeMid | null = null;
  let homeDistance = Infinity;
  for (const edge of edges) {
    const distance = Math.hypot(edge.x - stand.x, edge.z - stand.z);
    if (distance < homeDistance) {
      home = edge;
      homeDistance = distance;
    }
  }
  const spots: StreetStand[] = [];
  if (home) spots.push(along(home, 0.68));
  for (const edge of edges) {
    if (spots.length >= 3) break;
    const spot = along(edge, 0.5);
    const clear = spots.every((kept) => Math.hypot(kept.x - spot.x, kept.z - spot.z) > 14);
    const clearOfPlayer = Math.hypot(spot.x - stand.x, spot.z - stand.z) > 10;
    if (clear && clearOfPlayer) spots.push(spot);
  }
  return spots;
}

/** Start marker down the street, then checkpoints spread across the block. */
export function missionRoute(
  graph: RoadGraphFile,
  stand: StreetStand,
  block: Block,
  count: number,
  gap: number,
): StreetStand[] {
  const edges = drivableEdges(graph, block);
  const ahead = {
    x: stand.x + Math.sin(stand.heading) * 22,
    z: stand.z - Math.cos(stand.heading) * 22,
  };
  const ranked = [...edges].sort((left, right) => {
    const leftDistance = Math.hypot(left.x - ahead.x, left.z - ahead.z);
    const rightDistance = Math.hypot(right.x - ahead.x, right.z - ahead.z);
    return leftDistance - rightDistance;
  });
  const picked: StreetStand[] = [];
  for (const edge of ranked) {
    const spot = along(edge, 0.5);
    if (Math.hypot(spot.x - stand.x, spot.z - stand.z) < 12) continue;
    if (picked.some((kept) => Math.hypot(kept.x - spot.x, kept.z - spot.z) < gap)) continue;
    picked.push(spot);
    if (picked.length >= count) break;
  }
  return picked;
}

export function pointAbout(
  graph: RoadGraphFile,
  x: number,
  z: number,
  block: Block,
  distance: number,
): StreetStand | null {
  const edges = drivableEdges(graph, block);
  let best: StreetStand | null = null;
  let bestGap = Infinity;
  for (const edge of edges) {
    const gap = Math.abs(Math.hypot(edge.x - x, edge.z - z) - distance);
    if (gap < bestGap) {
      bestGap = gap;
      best = { x: edge.x, z: edge.z, heading: edge.heading };
    }
  }
  return best;
}

/** Positive steer turns right. `diff` is wrapped to -pi..pi. */
export function chaseSteer(heading: number, targetHeading: number): number {
  const diff = Math.atan2(Math.sin(targetHeading - heading), Math.cos(targetHeading - heading));
  return Math.max(-1, Math.min(1, diff / 0.55));
}
