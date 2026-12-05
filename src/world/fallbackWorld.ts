import { CHUNK_SIZE_M, IMAGERY, LANDMARKS, ORIGIN } from "../config/zurichConfig";
import { clipPolyline, clipRingToRect, type PolyPoint, type Rect } from "./geo/polygon";
import { project } from "./geo/projection";
import type {
  BakedBuilding,
  BakedChunk,
  BakedProp,
  BakedRoad,
  RailFile,
  RoadGraphFile,
  RoadKind,
  WaterFile,
  WorldManifest,
} from "./types";

const MIN_CX = -1;
const MAX_CX = 1;
const MIN_CZ = -2;
const MAX_CZ = 1;

function localRing(world: number[][], originX: number, originZ: number): number[][] {
  return world.map((point) => [point[0] - originX, point[1] - originZ]);
}

function road(points: PolyPoint[], width: number, kind: RoadKind, bridge = false): BakedRoad {
  return { points, width, kind, bridge };
}

/** A small playable Zurich-like block used when public/world has not been baked yet. */
export function createFallbackManifest(): WorldManifest {
  return {
    origin: { lat: ORIGIN.lat, lon: ORIGIN.lon, lakeElevationM: ORIGIN.lakeElevationM },
    chunkSizeM: CHUNK_SIZE_M,
    minCx: MIN_CX,
    maxCx: MAX_CX,
    minCz: MIN_CZ,
    maxCz: MAX_CZ,
    imagery: { template: IMAGERY.template, zoom: IMAGERY.zoom },
    landmarks: LANDMARKS.map((landmark) => {
      const placed = project(landmark.lat, landmark.lon);
      return { id: landmark.id, name: landmark.name, x: placed.x, z: placed.z };
    }),
    busStops: [
      { x: 18, z: -12, name: "Paradeplatz" },
      { x: 24, z: -80, name: "Bürkliplatz" },
    ],
    spawns: {
      player: { x: 0, y: 6, z: 18 },
      cars: [
        { x: 8, z: 24, heading: 0 },
        { x: -16, z: -36, heading: Math.PI },
      ],
      buses: [{ x: 22, z: -8, heading: Math.PI / 2 }],
      boats: [{ x: 16, z: 130, heading: 0.4, onWater: true }],
      planes: [{ x: 48, z: 150, heading: 0.2, onWater: true }],
    },
    fallback: true,
  };
}

function lakeRing(): number[][] {
  return [
    [-380, 78],
    [380, 78],
    [420, 520],
    [-420, 520],
    [-80, 520],
    [-40, 90],
    [20, 86],
    [36, 40],
    [34, -120],
    [10, -280],
    [-20, -420],
    [-70, -560],
    [-110, -560],
    [-80, -300],
    [-20, -40],
    [-60, 78],
  ];
}

function worldRoads(): BakedRoad[] {
  const ns: PolyPoint[] = [];
  for (let z = -680; z <= 220; z += 20) ns.push({ x: 0, y: 3.2, z });
  const ew: PolyPoint[] = [];
  for (let x = -240; x <= 240; x += 20) ew.push({ x, y: 3.2, z: 0 });
  const quay: PolyPoint[] = [];
  for (let x = -200; x <= 220; x += 20) quay.push({ x, y: 3.4, z: 62 });
  const bridge: PolyPoint[] = [
    { x: -20, y: 3.2, z: 20 },
    { x: 10, y: 5.6, z: 10 },
    { x: 40, y: 5.8, z: -10 },
    { x: 70, y: 3.4, z: -30 },
  ];
  return [
    road(ns, 16, "primary"),
    road(ew, 14, "primary"),
    road(quay, 10, "cobble"),
    road(bridge, 12, "primary", true),
  ];
}

function worldRail(): PolyPoint[] {
  const points: PolyPoint[] = [];
  for (let z = -80; z >= -620; z -= 20) points.push({ x: -48, y: 3.3, z });
  return points;
}

function buildingAt(
  _cx: number,
  _cz: number,
  originX: number,
  originZ: number,
  x: number,
  z: number,
  w: number,
  d: number,
  height: number,
  facade: BakedBuilding["facade"],
  roof: BakedBuilding["roof"],
  landmark?: BakedBuilding["landmark"],
  name?: string,
): BakedBuilding | null {
  const footprint = [
    [x - w / 2, z - d / 2],
    [x + w / 2, z - d / 2],
    [x + w / 2, z + d / 2],
    [x - w / 2, z + d / 2],
  ];
  if (x < originX - 20 || x > originX + CHUNK_SIZE_M + 20) return null;
  if (z < originZ - 20 || z > originZ + CHUNK_SIZE_M + 20) return null;
  const local = footprint.map((point) => [point[0] - originX, point[1] - originZ]);
  return {
    footprint: local,
    height,
    base: 3.2,
    facade,
    roof,
    ...(landmark ? { landmark } : {}),
    ...(name ? { name } : {}),
  };
}

function propsFor(originX: number, originZ: number): BakedProp[] {
  const props: BakedProp[] = [];
  const place = (kind: BakedProp["kind"], x: number, z: number, rot = 0, phase = 0) => {
    if (x < originX || x >= originX + CHUNK_SIZE_M || z < originZ || z >= originZ + CHUNK_SIZE_M) return;
    props.push({ kind, x: x - originX, y: 3.2, z: z - originZ, rot, phase });
  };
  for (let z = -200; z <= 80; z += 42) {
    place("streetlamp", 12, z, 0);
    place("streetlamp", -12, z, Math.PI);
  }
  place("fountain", 22, 16);
  place("atm", -10, 20);
  place("ticket-machine", 16, -6);
  place("traffic-light", 10, 8, 0, (originX + originZ) * 0.01);
  place("bench", 24, 30);
  place("bin", -18, 14);
  place("cafe-table", 30, -20);
  place("cafe-chair", 34, -18, 0.6);
  place("cone", 6, 40);
  place("sign", -8, 36);
  place("ramp", 70, -40, 0.4);
  place("cash", -14, 28);
  place("star", 90, -30);
  return props;
}

export function createFallbackChunk(cx: number, cz: number): BakedChunk | null {
  if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CZ || cz > MAX_CZ) return null;
  const originX = cx * CHUNK_SIZE_M;
  const originZ = cz * CHUNK_SIZE_M;
  const rect: Rect = {
    minX: originX,
    minZ: originZ,
    maxX: originX + CHUNK_SIZE_M,
    maxZ: originZ + CHUNK_SIZE_M,
  };
  const roads = worldRoads().flatMap((entry) => {
    const pieces = clipPolyline(entry.points, rect);
    return pieces.map((points) =>
      road(
        points.map((point) => ({ x: point.x - originX, y: point.y, z: point.z - originZ })),
        entry.width,
        entry.kind,
        entry.bridge,
      ),
    );
  });
  const rails = clipPolyline(worldRail(), rect).map((points) => ({
    kind: "rail" as const,
    points: points.map((point) => ({ x: point.x - originX, y: point.y, z: point.z - originZ })),
  }));
  const waterClip = clipRingToRect(lakeRing(), rect);
  const water = waterClip.length >= 3 ? [localRing(waterClip, originX, originZ)] : [];
  const rows = 26;
  const cols = 26;
  const heights: number[] = [];
  for (let iz = 0; iz < rows; iz += 1) {
    for (let ix = 0; ix < cols; ix += 1) {
      const x = originX + (ix / (cols - 1)) * CHUNK_SIZE_M;
      const z = originZ + (iz / (rows - 1)) * CHUNK_SIZE_M;
      const inWater = z > 78 || (x > 0 && x < 70 && z > -80 && z < 90 && Math.abs(x - 30) < 24);
      heights.push(inWater ? ORIGIN.waterBedM : 3.2);
    }
  }
  const buildings: BakedBuilding[] = [];
  const specs: Array<Parameters<typeof buildingAt>> = [];
  for (let i = -2; i <= 2; i += 1) {
    specs.push([cx, cz, originX, originZ, -40, i * 48 - 20, 22, 28, 16, "plaster", "flat"]);
    specs.push([cx, cz, originX, originZ, 42, i * 48 + 10, 18, 24, 14, "sandstone", "gabled"]);
  }
  specs.push([
    cx, cz, originX, originZ, 96, -36, 28, 40, 22, "sandstone", "gabled", "grossmuenster", "Grossmünster",
  ]);
  specs.push([
    cx, cz, originX, originZ, 55, 8, 24, 30, 18, "sandstone", "gabled", "fraumunster", "Fraumünster",
  ]);
  specs.push([cx, cz, originX, originZ, -30, -420, 80, 36, 18, "retail", "flat", "hb", "Zürich HB"]);
  for (const spec of specs) {
    const built = buildingAt(...spec);
    if (built) buildings.push(built);
  }
  const trees: number[][] = [];
  for (let i = 0; i < 6; i += 1) {
    const x = 80 + ((i * 37) % 50);
    const z = -10 - i * 18;
    if (x >= originX && x < originX + CHUNK_SIZE_M && z >= originZ && z < originZ + CHUNK_SIZE_M) {
      trees.push([x - originX, z - originZ]);
    }
  }
  return {
    cx,
    cz,
    buildings,
    roads,
    rails,
    water,
    terrain: { rows, cols, heights },
    props: propsFor(originX, originZ),
    trees,
  };
}

export function createFallbackRoads(): RoadGraphFile {
  const nodes = [
    { x: 0, y: 3.2, z: 180 },
    { x: 0, y: 3.2, z: 0 },
    { x: 0, y: 3.2, z: -180 },
    { x: 0, y: 3.2, z: -420 },
    { x: -160, y: 3.2, z: 0 },
    { x: 160, y: 3.2, z: 0 },
  ];
  return {
    nodes,
    edges: [
      { a: 0, b: 1, kind: "primary", width: 16, bridge: false },
      { a: 1, b: 2, kind: "primary", width: 16, bridge: false },
      { a: 2, b: 3, kind: "primary", width: 16, bridge: false },
      { a: 4, b: 1, kind: "primary", width: 14, bridge: false },
      { a: 1, b: 5, kind: "primary", width: 14, bridge: false },
    ],
  };
}

export function createFallbackRails(): RailFile {
  return { splines: [{ points: worldRail() }] };
}

export function createFallbackWater(): WaterFile {
  const ring = lakeRing();
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const point of ring) {
    minX = Math.min(minX, point[0]);
    maxX = Math.max(maxX, point[0]);
    minZ = Math.min(minZ, point[1]);
    maxZ = Math.max(maxZ, point[1]);
  }
  return { polygons: [{ ring, minX, maxX, minZ, maxZ }] };
}
