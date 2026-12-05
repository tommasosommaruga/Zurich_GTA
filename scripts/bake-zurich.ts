import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { HEIGHT_PROFILE_URL, ORIGIN, PLAYABLE_HALF_EXTENT_M } from "../src/config/zurichConfig";
import { unproject, wgs84ToLv95 } from "../src/world/geo/projection";
import { assemble, writeWorld } from "./bake/assemble";
import { boxQuery, overpass, quadrants, type BBox, type OsmElement } from "./bake/overpass";

const CACHE_DIR = path.join(process.cwd(), "scripts", "bake", ".cache");

function bbox(): BBox {
  const southWest = unproject(-PLAYABLE_HALF_EXTENT_M, PLAYABLE_HALF_EXTENT_M, ORIGIN);
  const northEast = unproject(PLAYABLE_HALF_EXTENT_M, -PLAYABLE_HALF_EXTENT_M, ORIGIN);
  return {
    south: Math.min(southWest.lat, northEast.lat),
    north: Math.max(southWest.lat, northEast.lat),
    west: Math.min(southWest.lon, northEast.lon),
    east: Math.max(southWest.lon, northEast.lon),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const ELEVATION_LINES = 12;
const ELEVATION_POINTS = 16;
const ELEVATION_CACHE = path.join(CACHE_DIR, "elevation.json");

async function elevationSampler(): Promise<(x: number, z: number) => number> {
  const lines = ELEVATION_LINES;
  const pointsPerLine = ELEVATION_POINTS;
  let grid: number[][] | null = null;
  try {
    const cached = JSON.parse(await readFile(ELEVATION_CACHE, "utf8")) as number[][];
    if (cached.length === lines && cached.every((row) => row.length === pointsPerLine && row.every((value) => Number.isFinite(value)))) {
      grid = cached;
      console.log("elevation cache");
    }
  } catch {
    grid = null;
  }
  if (!grid) {
    grid = [];
    for (let i = 0; i < lines; i += 1) {
      const z = -PLAYABLE_HALF_EXTENT_M + (i / (lines - 1)) * PLAYABLE_HALF_EXTENT_M * 2;
      const start = unproject(-PLAYABLE_HALF_EXTENT_M, z, ORIGIN);
      const end = unproject(PLAYABLE_HALF_EXTENT_M, z, ORIGIN);
      const a = wgs84ToLv95(start.lat, start.lon);
      const b = wgs84ToLv95(end.lat, end.lon);
      const geom = JSON.stringify({ type: "LineString", coordinates: [[a.e, a.n], [b.e, b.n]] });
      const url = `${HEIGHT_PROFILE_URL}?sr=2056&nb_points=${pointsPerLine}&geom=${encodeURIComponent(geom)}`;
      const row = new Array<number>(pointsPerLine).fill(Number.NaN);
      try {
        const response = await fetch(url);
        if (response.ok) {
          const points = (await response.json()) as Array<{ alts?: { DTM2?: number; COMB?: number } }>;
          points.forEach((point, index) => {
            const height = point.alts?.DTM2 ?? point.alts?.COMB;
            if (typeof height === "number" && index < pointsPerLine) row[index] = height - ORIGIN.lakeElevationM;
          });
        }
      } catch (error) {
        console.warn("elevation profile failed", error);
      }
      const previous = grid[grid.length - 1];
      for (let index = 0; index < row.length; index += 1) {
        if (!Number.isFinite(row[index])) row[index] = previous?.[index] ?? 2.4;
      }
      grid.push(row);
      console.log(`elevation line ${i + 1}/${lines}`);
      await delay(350);
    }
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(ELEVATION_CACHE, JSON.stringify(grid));
  }
  const span = PLAYABLE_HALF_EXTENT_M * 2;
  return (x, z) => {
    const fx = ((x + PLAYABLE_HALF_EXTENT_M) / span) * (pointsPerLine - 1);
    const fz = ((z + PLAYABLE_HALF_EXTENT_M) / span) * (lines - 1);
    const x0 = Math.max(0, Math.min(pointsPerLine - 2, Math.floor(fx)));
    const z0 = Math.max(0, Math.min(lines - 2, Math.floor(fz)));
    const tx = fx - x0;
    const tz = fz - z0;
    const h00 = grid[z0]?.[x0] ?? 2.4;
    const h10 = grid[z0]?.[x0 + 1] ?? h00;
    const h01 = grid[z0 + 1]?.[x0] ?? h00;
    const h11 = grid[z0 + 1]?.[x0 + 1] ?? h10;
    return h00 * (1 - tx) * (1 - tz) + h10 * tx * (1 - tz) + h01 * (1 - tx) * tz + h11 * tx * tz;
  };
}

async function cachedOverpass(name: string, query: string): Promise<OsmElement[]> {
  const file = path.join(CACHE_DIR, `${name}.json`);
  try {
    const cached = JSON.parse(await readFile(file, "utf8")) as OsmElement[];
    console.log(`${name} cache ${cached.length}`);
    return cached;
  } catch {
    const elements = await overpass(query);
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(file, JSON.stringify(elements));
    console.log(`${name} ${elements.length}`);
    return elements;
  }
}

async function fetchBuildings(box: BBox, name: string, depth = 0): Promise<OsmElement[]> {
  try {
    return await cachedOverpass(name, boxQuery("buildings", box));
  } catch (error) {
    if (depth >= 2) throw error;
    console.warn(`splitting ${name}`, error instanceof Error ? error.message.slice(0, 160) : error);
    const parts: OsmElement[] = [];
    for (const [index, quadrant] of quadrants(box).entries()) {
      await delay(1200);
      parts.push(...await fetchBuildings(quadrant, `${name}-${index + 1}`, depth + 1));
    }
    return parts;
  }
}

async function main(): Promise<void> {
  const box = bbox();
  console.log("Zurich bake bbox", box);
  const roads = await cachedOverpass("roads", boxQuery("roads", box));
  await delay(400);
  const rails = await cachedOverpass("rails", boxQuery("rails", box));
  await delay(400);
  const areas = await cachedOverpass("areas", boxQuery("areas", box));
  await delay(400);
  const stops = await cachedOverpass("stops", boxQuery("stops", box));
  const buildings = [];
  for (const [index, quadrant] of quadrants(box).entries()) {
    await delay(800);
    buildings.push(...await fetchBuildings(quadrant, `buildings-${index + 1}`));
  }
  const elevation = await elevationSampler();
  console.log("assembling chunks");
  const baked = assemble({ roads, rails, areas, stops, buildings, elevation });
  const outDir = path.join(process.cwd(), "public", "world");
  await writeWorld(outDir, baked);
  console.log(`wrote ${baked.chunks.length} chunks, ${baked.roads.edges.length} road edges, ${baked.rails.splines.length} rail splines`);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
