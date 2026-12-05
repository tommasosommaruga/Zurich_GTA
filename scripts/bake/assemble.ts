import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import {
  CHUNK_SIZE_M,
  FOUNTAIN_SITES,
  IMAGERY,
  LANDMARKS,
  MAX_TERRAIN_STEP_M,
  ORIGIN,
  PLAYABLE_HALF_EXTENT_M,
  TERRAIN_CELLS,
} from "../../src/config/zurichConfig";
import { classifyBuilding, nearestLandmark } from "../../src/world/classifyBuilding";
import { maxNeighborDelta, relaxHeightfield, TERRAIN_KIND } from "../../src/world/geo/heightfield";
import { clipPolyline, clipRingToRect, pointInRing, pointSegmentDistance, ringArea, sanitizeRing, simplifyRing, bboxOf } from "../../src/world/geo/polygon";
import { chunkOf, project } from "../../src/world/geo/projection";
import type {
  BakedChunk,
  BakedProp,
  BakedRoad,
  LandmarkId,
  PropKind,
  RailFile,
  RoadGraphFile,
  RoadKind,
  WaterFile,
  WaterPolygon,
  WorldManifest,
  XYZ,
} from "../../src/world/types";
import type { OsmElement } from "./overpass";
import { round1, round2 } from "../../src/utils/assertNever";

export interface BakeInput {
  roads: OsmElement[];
  rails: OsmElement[];
  areas: OsmElement[];
  stops: OsmElement[];
  buildings: OsmElement[];
  elevation: (x: number, z: number) => number;
}

interface WorldRoad {
  points: XYZ[];
  width: number;
  kind: RoadKind;
  bridge: boolean;
}

const MIN_CX = Math.floor(-PLAYABLE_HALF_EXTENT_M / CHUNK_SIZE_M);
const MAX_CX = Math.floor((PLAYABLE_HALF_EXTENT_M - 0.01) / CHUNK_SIZE_M);
const MIN_CZ = MIN_CX;
const MAX_CZ = MAX_CX;

function worldPoints(element: OsmElement): XYZ[] {
  const geometry = element.geometry ?? [];
  const points: XYZ[] = [];
  for (const point of geometry) {
    const projected = project(point.lat, point.lon);
    if (Math.abs(projected.x) > PLAYABLE_HALF_EXTENT_M + 40 || Math.abs(projected.z) > PLAYABLE_HALF_EXTENT_M + 40) {
      points.push({ x: projected.x, y: 3.2, z: projected.z });
    } else {
      points.push({ x: projected.x, y: 3.2, z: projected.z });
    }
  }
  return points;
}

function insidePlay(x: number, z: number): boolean {
  return Math.abs(x) <= PLAYABLE_HALF_EXTENT_M && Math.abs(z) <= PLAYABLE_HALF_EXTENT_M;
}

function roadStyle(tags: Record<string, string> | undefined): { kind: RoadKind; width: number } | null {
  const highway = tags?.highway ?? "";
  switch (highway) {
    case "motorway":
    case "motorway_link":
    case "trunk":
    case "trunk_link":
      return { kind: "motorway", width: 14 };
    case "primary":
    case "primary_link":
      return { kind: "primary", width: 12 };
    case "secondary":
    case "secondary_link":
      return { kind: "secondary", width: 9 };
    case "tertiary":
    case "tertiary_link":
    case "unclassified":
      return { kind: "residential", width: 7.5 };
    case "residential":
      return { kind: "residential", width: 6.5 };
    case "living_street":
    case "pedestrian":
      return { kind: "cobble", width: 5.5 };
    case "service":
      return { kind: "service", width: 4 };
    default:
      return null;
  }
}

function toPolygons(elements: OsmElement[], waterish: boolean): WaterPolygon[] {
  const polygons: WaterPolygon[] = [];
  for (const element of elements) {
    const tags = element.tags ?? {};
    const isWater = tags.natural === "water" || Boolean(tags.water) || tags.waterway === "riverbank";
    if (waterish !== isWater) continue;
    const ring = sanitizeRing(worldPoints(element).map((point) => [point.x, point.z]));
    if (ring.length < 3) continue;
    const closed = Math.hypot((ring[0]?.[0] ?? 0) - (ring[ring.length - 1]?.[0] ?? 0), (ring[0]?.[1] ?? 0) - (ring[ring.length - 1]?.[1] ?? 1)) < 3;
    let shape = closed ? ring : [];
    if (!closed && waterish && ring.length > 4) {
      const widened: number[][] = [];
      for (const point of ring) widened.push([point[0] + 14, point[1]]);
      for (let i = ring.length - 1; i >= 0; i -= 1) {
        const point = ring[i];
        if (point) widened.push([point[0] - 14, point[1]]);
      }
      shape = widened;
    }
    if (!waterish && !closed) continue;
    if (shape.length < 3 || ringArea(shape) < 40) continue;
    const simple = simplifyRing(shape, waterish ? 6 : 4);
    const box = bboxOf(simple);
    polygons.push({ ring: simple.map((point) => [round1(point[0] ?? 0), round1(point[1] ?? 0)]), ...box });
  }
  return polygons;
}

function fallbackWater(): WaterPolygon[] {
  const ring = [
    [-PLAYABLE_HALF_EXTENT_M, 80],
    [PLAYABLE_HALF_EXTENT_M, 70],
    [PLAYABLE_HALF_EXTENT_M, PLAYABLE_HALF_EXTENT_M],
    [-PLAYABLE_HALF_EXTENT_M, PLAYABLE_HALF_EXTENT_M],
  ];
  const channel = [
    [10, 80], [40, 40], [36, -80], [20, -220], [-10, -420], [-40, -700],
    [-90, -700], [-40, -400], [0, -80], [-10, 80],
  ];
  return [ring, channel].map((shape) => ({ ring: shape, ...bboxOf(shape) }));
}

function contains(x: number, z: number, polygons: WaterPolygon[]): boolean {
  for (const polygon of polygons) {
    if (x < polygon.minX || x > polygon.maxX || z < polygon.minZ || z > polygon.maxZ) continue;
    if (pointInRing(x, z, polygon.ring)) return true;
  }
  return false;
}

function smooth(points: XYZ[]): void {
  const original = points.map((point) => point.y);
  for (let i = 0; i < points.length; i += 1) {
    let sum = 0;
    let count = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(points.length - 1, i + 2); k += 1) {
      sum += original[k] ?? 0;
      count += 1;
    }
    const point = points[i];
    if (point && count > 0) point.y = sum / count;
  }
}

function buildRoads(elements: OsmElement[], water: WaterPolygon[], elevation: BakeInput["elevation"]): WorldRoad[] {
  const roads: WorldRoad[] = [];
  for (const element of elements) {
    if (element.tags?.tunnel === "yes") continue;
    const style = roadStyle(element.tags);
    if (!style) continue;
    const points = worldPoints(element).filter((point) => insidePlay(point.x, point.z) || true).slice();
    if (points.length < 2) continue;
    const bridgeTag = element.tags?.bridge === "yes" || element.tags?.bridge === "viaduct";
    let overWater = bridgeTag;
    for (const point of points) {
      const wet = contains(point.x, point.z, water);
      if (wet) overWater = true;
      const dem = Math.max(0.4, elevation(point.x, point.z));
      point.y = wet || bridgeTag ? Math.max(dem, 5.5) : dem;
    }
    smooth(points);
    roads.push({ points, width: style.width, kind: style.kind, bridge: overWater });
  }
  return roads;
}

interface RoadSegment {
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  limit: number;
  bridge: boolean;
}

const SEGMENT_CELL_M = 32;

function segmentKey(ix: number, iz: number): string {
  return `${ix}_${iz}`;
}

function indexSegments(roads: WorldRoad[]): Map<string, RoadSegment[]> {
  const buckets = new Map<string, RoadSegment[]>();
  for (const road of roads) {
    const limit = road.width / 2 + (road.bridge ? 3 : 2);
    for (let i = 0; i < road.points.length - 1; i += 1) {
      const a = road.points[i];
      const b = road.points[i + 1];
      if (!a || !b) continue;
      const segment: RoadSegment = {
        ax: a.x, az: a.z, ay: a.y, bx: b.x, bz: b.z, by: b.y, limit, bridge: road.bridge,
      };
      const minX = Math.min(a.x, b.x) - limit;
      const maxX = Math.max(a.x, b.x) + limit;
      const minZ = Math.min(a.z, b.z) - limit;
      const maxZ = Math.max(a.z, b.z) + limit;
      for (let gz = Math.floor(minZ / SEGMENT_CELL_M); gz <= Math.floor(maxZ / SEGMENT_CELL_M); gz += 1) {
        for (let gx = Math.floor(minX / SEGMENT_CELL_M); gx <= Math.floor(maxX / SEGMENT_CELL_M); gx += 1) {
          const key = segmentKey(gx, gz);
          const list = buckets.get(key);
          if (list) list.push(segment);
          else buckets.set(key, [segment]);
        }
      }
    }
  }
  return buckets;
}

function roadsByChunk(roads: WorldRoad[]): Map<string, WorldRoad[]> {
  const buckets = new Map<string, WorldRoad[]>();
  const seen = new Map<string, Set<WorldRoad>>();
  const touch = (cx: number, cz: number, road: WorldRoad) => {
    if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CZ || cz > MAX_CZ) return;
    const key = `${cx}_${cz}`;
    const members = seen.get(key) ?? new Set<WorldRoad>();
    if (members.has(road)) return;
    members.add(road);
    seen.set(key, members);
    const list = buckets.get(key) ?? [];
    list.push(road);
    buckets.set(key, list);
  };
  for (const road of roads) {
    for (let i = 0; i < road.points.length - 1; i += 1) {
      const a = road.points[i];
      const b = road.points[i + 1];
      if (!a || !b) continue;
      const minX = Math.min(a.x, b.x);
      const maxX = Math.max(a.x, b.x);
      const minZ = Math.min(a.z, b.z);
      const maxZ = Math.max(a.z, b.z);
      for (let cz = Math.floor(minZ / CHUNK_SIZE_M); cz <= Math.floor(maxZ / CHUNK_SIZE_M); cz += 1) {
        for (let cx = Math.floor(minX / CHUNK_SIZE_M); cx <= Math.floor(maxX / CHUNK_SIZE_M); cx += 1) {
          touch(cx, cz, road);
        }
      }
    }
  }
  return buckets;
}

function segmentY(index: Map<string, RoadSegment[]>, x: number, z: number): { y: number; bridge: boolean } | null {
  const list = index.get(segmentKey(Math.floor(x / SEGMENT_CELL_M), Math.floor(z / SEGMENT_CELL_M))) ?? [];
  let best = 4;
  let found: { y: number; bridge: boolean } | null = null;
  for (const segment of list) {
    const distance = pointSegmentDistance(x, z, segment.ax, segment.az, segment.bx, segment.bz);
    if (distance >= segment.limit || distance >= best) continue;
    best = distance;
    const length = Math.hypot(segment.bx - segment.ax, segment.bz - segment.az) || 1;
    const t = Math.max(0, Math.min(1, ((x - segment.ax) * (segment.bx - segment.ax) + (z - segment.az) * (segment.bz - segment.az)) / (length * length)));
    found = { y: segment.ay + (segment.by - segment.ay) * t, bridge: segment.bridge };
  }
  return found;
}

export function assemble(input: BakeInput): { manifest: WorldManifest; roads: RoadGraphFile; rails: RailFile; water: WaterFile; chunks: BakedChunk[] } {
  let water = toPolygons(input.areas, true);
  const parks = toPolygons(input.areas, false);
  if (water.reduce((sum, polygon) => sum + ringArea(polygon.ring), 0) < 20000) water = water.concat(fallbackWater());
  const worldRoads = buildRoads(input.roads, water, input.elevation);
  const railLines = input.rails
    .filter((element) => element.tags?.tunnel !== "yes")
    .map((element) => ({
      kind: element.tags?.railway === "tram" ? "tram" as const : "rail" as const,
      points: worldPoints(element).map((point) => ({ ...point, y: Math.max(0.5, input.elevation(point.x, point.z)) })),
    }))
    .filter((rail) => rail.points.length > 1);
  const chained = chain(railLines.filter((rail) => rail.kind === "rail").map((rail) => rail.points));

  const landmarkUse = new Set<LandmarkId>();
  const chunkBuildings = new Map<string, BakedChunk["buildings"]>();
  for (const element of input.buildings) {
    if (!element.geometry || element.geometry.length < 3) continue;
    const world = sanitizeRing(worldPoints(element).map((point) => [point.x, point.z]));
    if (ringArea(world) < 18) continue;
    let sx = 0;
    let sz = 0;
    for (const point of world) {
      sx += point[0] ?? 0;
      sz += point[1] ?? 0;
    }
    const cxw = sx / world.length;
    const czw = sz / world.length;
    if (!insidePlay(cxw, czw)) continue;
    const center = element.geometry[Math.floor(element.geometry.length / 2)];
    if (!center) continue;
    const classified = classifyBuilding(element.tags ?? {}, center.lat, center.lon);
    const landmark = nearestLandmark(center.lat, center.lon, 55);
    const claim = landmark && !landmarkUse.has(landmark) ? landmark : undefined;
    if (claim) landmarkUse.add(claim);
    const chunk = chunkOf(cxw, czw, CHUNK_SIZE_M);
    const originX = chunk.cx * CHUNK_SIZE_M;
    const originZ = chunk.cz * CHUNK_SIZE_M;
    const key = `${chunk.cx}_${chunk.cz}`;
    const list = chunkBuildings.get(key) ?? [];
    const base = Math.max(0.3, input.elevation(cxw, czw));
    list.push({
      footprint: simplifyRing(world, 0.6).map((point) => [round2((point[0] ?? 0) - originX), round2((point[1] ?? 0) - originZ)]),
      height: round1(classified.height),
      base: round1(base),
      facade: classified.facade,
      roof: classified.roof,
      ...(classified.name ? { name: classified.name } : {}),
      ...(claim ? { landmark: claim } : {}),
    });
    chunkBuildings.set(key, list);
  }

  const segmentIndex = indexSegments(worldRoads);
  const chunkRoads = roadsByChunk(worldRoads);
  const shared = buildSharedTerrain(water, segmentIndex, input.elevation);
  const chunks: BakedChunk[] = [];
  for (let cz = MIN_CZ; cz <= MAX_CZ; cz += 1) {
    for (let cx = MIN_CX; cx <= MAX_CX; cx += 1) {
      const originX = cx * CHUNK_SIZE_M;
      const originZ = cz * CHUNK_SIZE_M;
      const rect = { minX: originX, minZ: originZ, maxX: originX + CHUNK_SIZE_M, maxZ: originZ + CHUNK_SIZE_M };
      const localRoads = chunkRoads.get(`${cx}_${cz}`) ?? [];
      const roads: BakedRoad[] = [];
      for (const road of localRoads) {
        for (const piece of clipPolyline(road.points, rect)) {
          roads.push({
            kind: road.kind,
            width: road.width,
            bridge: road.bridge,
            points: road.bridge
              ? piece.map((point) => ({
                x: round2(point.x - originX),
                y: round2(point.y),
                z: round2(point.z - originZ),
              }))
              : drapeOnTerrain(piece, originX, originZ, shared),
          });
        }
      }
      const rails = railLines.flatMap((rail) =>
        clipPolyline(rail.points, rect).map((piece) => ({
          kind: rail.kind,
          points: piece.map((point) => ({ x: round2(point.x - originX), y: round2(point.y), z: round2(point.z - originZ) })),
        })),
      );
      const waterRings = water
        .map((polygon) => clipRingToRect(polygon.ring, rect))
        .filter((ring) => ring.length >= 3)
        .map((ring) => ring.map((point) => [round1((point[0] ?? 0) - originX), round1((point[1] ?? 0) - originZ)]));
      const rows = TERRAIN_CELLS + 1;
      const cols = TERRAIN_CELLS + 1;
      const heights = sliceTerrain(shared, cx, cz);
      const trees: number[][] = [];
      for (const park of parks) {
        if (park.maxX < originX || park.minX > originX + CHUNK_SIZE_M || park.maxZ < originZ || park.minZ > originZ + CHUNK_SIZE_M) continue;
        for (let i = 0; i < 12; i += 1) {
          const x = originX + ((i * 47) % CHUNK_SIZE_M);
          const z = originZ + ((i * 83) % CHUNK_SIZE_M);
          if (!contains(x, z, [park])) continue;
          trees.push([round1(x - originX), round1(z - originZ)]);
        }
      }
      chunks.push({
        cx,
        cz,
        buildings: (chunkBuildings.get(`${cx}_${cz}`) ?? []).slice(0, 280),
        roads,
        rails,
        water: waterRings,
        terrain: { rows, cols, heights },
        props: propsFor(cx, cz, localRoads, input.stops),
        trees,
      });
    }
  }

  return {
    manifest: manifest(input.stops, water),
    roads: graph(worldRoads),
    rails: { splines: chained.map((points) => ({ points: points.map(roundPoint) })) },
    water: { polygons: water },
    chunks,
  };
}

const ROAD_MESH_LIFT_M = 0.04;

interface SharedTerrain {
  verts: number;
  heights: number[];
}

function buildSharedTerrain(
  water: WaterPolygon[],
  segmentIndex: Map<string, RoadSegment[]>,
  elevation: BakeInput["elevation"],
): SharedTerrain {
  const chunks = MAX_CX - MIN_CX + 1;
  const verts = chunks * TERRAIN_CELLS + 1;
  const originX = MIN_CX * CHUNK_SIZE_M;
  const originZ = MIN_CZ * CHUNK_SIZE_M;
  const cell = CHUNK_SIZE_M / TERRAIN_CELLS;
  const heights = new Array<number>(verts * verts);
  const kinds = new Array<number>(verts * verts);
  for (let iz = 0; iz < verts; iz += 1) {
    const z = originZ + iz * cell;
    for (let ix = 0; ix < verts; ix += 1) {
      const x = originX + ix * cell;
      const index = iz * verts + ix;
      const road = segmentY(segmentIndex, x, z);
      if (contains(x, z, water) && !road?.bridge) {
        heights[index] = ORIGIN.waterBedM;
        kinds[index] = TERRAIN_KIND.water;
      } else if (road && !road.bridge) {
        heights[index] = road.y;
        kinds[index] = TERRAIN_KIND.road;
      } else {
        heights[index] = Math.max(0.35, elevation(x, z));
        kinds[index] = TERRAIN_KIND.ground;
      }
    }
  }
  const relaxed = relaxHeightfield(heights, verts, verts, MAX_TERRAIN_STEP_M, kinds, ORIGIN.waterBedM);
  console.log(`terrain max step ${maxNeighborDelta(relaxed, verts, verts).toFixed(2)} m over ${verts} vertices`);
  return { verts, heights: relaxed };
}

function sampleShared(shared: SharedTerrain, x: number, z: number): number {
  const originX = MIN_CX * CHUNK_SIZE_M;
  const originZ = MIN_CZ * CHUNK_SIZE_M;
  const cell = CHUNK_SIZE_M / TERRAIN_CELLS;
  const fx = Math.max(0, Math.min(shared.verts - 1.001, (x - originX) / cell));
  const fz = Math.max(0, Math.min(shared.verts - 1.001, (z - originZ) / cell));
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const tx = fx - x0;
  const tz = fz - z0;
  const x1 = Math.min(shared.verts - 1, x0 + 1);
  const z1 = Math.min(shared.verts - 1, z0 + 1);
  const h00 = shared.heights[z0 * shared.verts + x0] ?? 0;
  const h10 = shared.heights[z0 * shared.verts + x1] ?? h00;
  const h01 = shared.heights[z1 * shared.verts + x0] ?? h00;
  const h11 = shared.heights[z1 * shared.verts + x1] ?? h10;
  return h00 * (1 - tx) * (1 - tz) + h10 * tx * (1 - tz) + h01 * (1 - tx) * tz + h11 * tx * tz;
}

function drapeOnTerrain(points: XYZ[], originX: number, originZ: number, shared: SharedTerrain): XYZ[] {
  const spacing = CHUNK_SIZE_M / TERRAIN_CELLS;
  const draped: XYZ[] = [];
  const push = (x: number, z: number): void => {
    draped.push({
      x: round2(x - originX),
      y: round2(sampleShared(shared, x, z) + ROAD_MESH_LIFT_M),
      z: round2(z - originZ),
    });
  };
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (!a || !b) continue;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(length / spacing));
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      push(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    }
  }
  const last = points[points.length - 1];
  if (last) push(last.x, last.z);
  return draped;
}

function sliceTerrain(shared: SharedTerrain, cx: number, cz: number): number[] {
  const baseIx = (cx - MIN_CX) * TERRAIN_CELLS;
  const baseIz = (cz - MIN_CZ) * TERRAIN_CELLS;
  const rows = TERRAIN_CELLS + 1;
  const heights: number[] = [];
  for (let iz = 0; iz < rows; iz += 1) {
    for (let ix = 0; ix < rows; ix += 1) {
      heights.push(round2(shared.heights[(baseIz + iz) * shared.verts + (baseIx + ix)] ?? 0));
    }
  }
  return heights;
}

function roundPoint(point: XYZ): XYZ {
  return { x: round1(point.x), y: round1(point.y), z: round1(point.z) };
}

function propsFor(cx: number, cz: number, roads: WorldRoad[], stops: OsmElement[]): BakedProp[] {
  const originX = cx * CHUNK_SIZE_M;
  const originZ = cz * CHUNK_SIZE_M;
  const props: BakedProp[] = [];
  const add = (kind: PropKind, x: number, z: number, y: number, rot = 0, phase = 0) => {
    if (x < originX || x >= originX + CHUNK_SIZE_M || z < originZ || z >= originZ + CHUNK_SIZE_M) return;
    props.push({ kind, x: round1(x - originX), y: round1(y), z: round1(z - originZ), rot, phase });
  };
  const furniture: BakedProp[] = [];
  const placeFurniture: typeof add = (kind, x, z, y, rot = 0, phase = 0) => {
    if (x < originX || x >= originX + CHUNK_SIZE_M || z < originZ || z >= originZ + CHUNK_SIZE_M) return;
    furniture.push({ kind, x: round1(x - originX), y: round1(y), z: round1(z - originZ), rot, phase });
  };
  for (const road of roads) {
    if (road.kind === "service") continue;
    let walked = 0;
    for (let i = 1; i < road.points.length; i += 1) {
      const a = road.points[i - 1];
      const b = road.points[i];
      if (!a || !b) continue;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const dx = (b.x - a.x) / (length || 1);
      const dz = (b.z - a.z) / (length || 1);
      walked += length;
      if (walked < 42) continue;
      walked = 0;
      const side = road.width / 2 + 1.4;
      placeFurniture("streetlamp", b.x - dz * side, b.z + dx * side, b.y);
      if (i % 2 === 0) placeFurniture("bin", b.x + dz * side, b.z - dx * side, b.y);
      if (road.kind === "primary" && i % 5 === 0) placeFurniture("traffic-light", b.x, b.z, b.y, 0, (b.x + b.z) * 0.001);
      if (road.kind === "cobble" && i % 4 === 0) {
        placeFurniture("cafe-table", b.x + dz * (side + 0.8), b.z - dx * (side + 0.8), b.y);
        placeFurniture("cafe-chair", b.x + dz * (side + 1.6), b.z - dx * (side + 1.6), b.y, 0.4);
      }
    }
  }
  for (const fountain of FOUNTAIN_SITES) {
    const point = project(fountain.lat, fountain.lon);
    add("fountain", point.x, point.z, 3.2);
  }
  for (const landmark of LANDMARKS) {
    const point = project(landmark.lat, landmark.lon);
    add("star", point.x + 6, point.z + 4, 3.4);
  }
  for (const stop of stops) {
    if (stop.lat === undefined || stop.lon === undefined) continue;
    const point = project(stop.lat, stop.lon);
    add("ticket-machine", point.x + 2, point.z, 3.2);
  }
  const parade = project(47.3696, 8.5389);
  add("atm", parade.x - 8, parade.z + 4, 3.2);
  add("cash", parade.x - 6, parade.z + 8, 3.3);
  add("bench", parade.x + 10, parade.z - 4, 3.2);
  add("ramp", parade.x + 40, parade.z - 30, 3.2, 0.3);
  return props.concat(furniture).slice(0, 80);
}

function graph(roads: WorldRoad[]): RoadGraphFile {
  const nodes: XYZ[] = [];
  const edges: RoadGraphFile["edges"] = [];
  const buckets = new Map<string, number[]>();
  const adopt = (point: XYZ): number => {
    const gx = Math.round(point.x / 8);
    const gz = Math.round(point.z / 8);
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        for (const index of buckets.get(`${gx + dx}_${gz + dz}`) ?? []) {
          const node = nodes[index];
          if (node && Math.hypot(node.x - point.x, node.z - point.z) < 7) return index;
        }
      }
    }
    const index = nodes.length;
    nodes.push(roundPoint(point));
    const key = `${gx}_${gz}`;
    const list = buckets.get(key) ?? [];
    list.push(index);
    buckets.set(key, list);
    return index;
  };
  for (const road of roads) {
    if (road.kind === "service") continue;
    let previous: number | null = null;
    let distance = 0;
    for (let i = 1; i < road.points.length; i += 1) {
      const a = road.points[i - 1];
      const b = road.points[i];
      if (!a || !b) continue;
      distance += Math.hypot(b.x - a.x, b.z - a.z);
      if (distance < 24 && i !== road.points.length - 1) continue;
      distance = 0;
      const index = adopt(b);
      if (previous !== null && previous !== index) {
        edges.push({ a: previous, b: index, kind: road.kind, width: road.width, bridge: road.bridge });
      }
      previous = index;
    }
  }
  return { nodes, edges };
}

function chain(lines: XYZ[][]): XYZ[][] {
  const pending = lines.map((line) => line.slice());
  const output: XYZ[][] = [];
  while (pending.length > 0) {
    let current = pending.pop();
    if (!current) break;
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < pending.length; i += 1) {
        const other = pending[i];
        if (!other || other.length === 0 || current.length === 0) continue;
        const joined = join(current, other);
        if (!joined) continue;
        current = joined;
        pending.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (current.length > 2) output.push(current);
  }
  return output;
}

function join(current: XYZ[], other: XYZ[]): XYZ[] | null {
  const start = current[0];
  const end = current[current.length - 1];
  const otherStart = other[0];
  const otherEnd = other[other.length - 1];
  if (!start || !end || !otherStart || !otherEnd) return null;
  if (Math.hypot(end.x - otherStart.x, end.z - otherStart.z) < 8) return current.concat(other.slice(1));
  if (Math.hypot(end.x - otherEnd.x, end.z - otherEnd.z) < 8) return current.concat(other.slice().reverse().slice(1));
  if (Math.hypot(start.x - otherEnd.x, start.z - otherEnd.z) < 8) return other.concat(current.slice(1));
  if (Math.hypot(start.x - otherStart.x, start.z - otherStart.z) < 8) return other.slice().reverse().concat(current.slice(1));
  return null;
}

function dryLand(x: number, z: number, water: WaterPolygon[]): { x: number; z: number } {
  if (!contains(x, z, water)) return { x, z };
  for (let radius = 8; radius <= 120; radius += 8) {
    const offsets = [[0, -radius], [radius, 0], [-radius, 0], [0, radius]];
    for (const offset of offsets) {
      const dx = offset[0] ?? 0;
      const dz = offset[1] ?? 0;
      if (!contains(x + dx, z + dz, water)) return { x: x + dx, z: z + dz };
    }
  }
  return { x, z };
}

function manifest(stops: OsmElement[], water: WaterPolygon[]): WorldManifest {
  const parade = dryLand(project(47.3696, 8.5389).x, project(47.3696, 8.5389).z, water);
  const bellevue = dryLand(project(47.3672, 8.5451).x, project(47.3672, 8.5451).z, water);
  const lake = project(47.3662, 8.5415);
  return {
    origin: { lat: ORIGIN.lat, lon: ORIGIN.lon, lakeElevationM: ORIGIN.lakeElevationM },
    chunkSizeM: CHUNK_SIZE_M,
    minCx: MIN_CX,
    maxCx: MAX_CX,
    minCz: MIN_CZ,
    maxCz: MAX_CZ,
    imagery: { template: IMAGERY.template, zoom: IMAGERY.zoom },
    landmarks: LANDMARKS.map((landmark) => {
      const point = project(landmark.lat, landmark.lon);
      return { id: landmark.id, name: landmark.name, x: round1(point.x), z: round1(point.z) };
    }),
    busStops: stops.flatMap((stop) => {
      if (stop.lat === undefined || stop.lon === undefined) return [];
      const point = project(stop.lat, stop.lon);
      if (!insidePlay(point.x, point.z)) return [];
      return [{ x: round1(point.x), z: round1(point.z), name: stop.tags?.name ?? "VBZ" }];
    }).slice(0, 80),
    spawns: {
      player: { x: parade.x, y: 6, z: parade.z + 12 },
      cars: [
        { x: parade.x + 8, z: parade.z + 20, heading: 0 },
        { x: parade.x - 14, z: parade.z - 24, heading: Math.PI },
        { x: parade.x + 18, z: parade.z - 10, heading: Math.PI / 2 },
      ],
      buses: [{ x: bellevue.x, z: bellevue.z + 8, heading: Math.PI / 2 }],
      boats: [{ x: lake.x + 10, z: lake.z + 40, heading: 0.6, onWater: true }],
      planes: [{ x: lake.x + 30, z: lake.z + 70, heading: 0.4, onWater: true }],
    },
  };
}

export async function writeWorld(outDir: string, baked: ReturnType<typeof assemble>): Promise<void> {
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "manifest.json"), JSON.stringify(baked.manifest));
  await writeFile(path.join(outDir, "roads.json"), JSON.stringify(baked.roads));
  await writeFile(path.join(outDir, "rails.json"), JSON.stringify(baked.rails));
  await writeFile(path.join(outDir, "water.json"), JSON.stringify(baked.water));
  for (const chunk of baked.chunks) {
    await writeFile(path.join(outDir, `chunk_${chunk.cx}_${chunk.cz}.json`), JSON.stringify(chunk));
  }
}
