export interface OsmElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number }>;
}

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.openstreetmap.fr/api/interpreter",
];

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function overpass(query: string): Promise<OsmElement[]> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const endpoint = ENDPOINTS[attempt % ENDPOINTS.length] ?? ENDPOINTS[0];
    if (!endpoint) break;
    if (attempt > 0) await wait(5000 * attempt);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": "ZurichGTA/0.1 (local open-data bake)",
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      const text = await response.text();
      if (!response.ok || text.trimStart().startsWith("<")) {
        lastError = new Error(`${endpoint} ${response.status} ${text.slice(0, 140)}`);
        continue;
      }
      const payload = JSON.parse(text) as { elements?: OsmElement[] };
      return payload.elements ?? [];
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Overpass failed");
}

export function quadrants(box: BBox): BBox[] {
  const midLat = (box.south + box.north) / 2;
  const midLon = (box.west + box.east) / 2;
  return [
    { south: box.south, west: box.west, north: midLat, east: midLon },
    { south: box.south, west: midLon, north: midLat, east: box.east },
    { south: midLat, west: box.west, north: box.north, east: midLon },
    { south: midLat, west: midLon, north: box.north, east: box.east },
  ];
}

export function boxQuery(kind: "roads" | "rails" | "areas" | "stops" | "buildings", box: BBox): string {
  const bbox = `${box.south},${box.west},${box.north},${box.east}`;
  switch (kind) {
    case "roads":
      return `[out:json][timeout:90];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|service)$"](${bbox});out geom;`;
    case "rails":
      return `[out:json][timeout:90];way["railway"~"^(rail|tram)$"](${bbox});out geom;`;
    case "areas":
      return `[out:json][timeout:90];(way["natural"="water"](${bbox});way["water"](${bbox});way["waterway"="riverbank"](${bbox});way["leisure"="park"](${bbox});way["landuse"="forest"](${bbox}););out geom;`;
    case "stops":
      return `[out:json][timeout:60];node["highway"="bus_stop"](${bbox});out body;`;
    case "buildings":
      return `[out:json][timeout:120];way["building"](${bbox});out geom;`;
    default: {
      const unhandled: never = kind;
      throw new Error(String(unhandled));
    }
  }
}
