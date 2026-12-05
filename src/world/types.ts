export type ProviderKind = "baked" | "live-swisstopo" | "external";

export type VehicleKind = "car" | "bus" | "train" | "boat" | "plane";

export type FacadeKind = "sandstone" | "plaster" | "retail" | "glass" | "oldtown";

export type RoofKind = "flat" | "gabled" | "hipped";

export type RoadKind =
  | "motorway"
  | "primary"
  | "secondary"
  | "residential"
  | "cobble"
  | "service"
  | "tram"
  | "rail";

export type LandmarkId =
  | "paradeplatz"
  | "burkliplatz"
  | "bellevue"
  | "grossmuenster"
  | "fraumunster"
  | "hb"
  | "oper"
  | "eth"
  | "prime";

export type PropKind =
  | "streetlamp"
  | "bench"
  | "bin"
  | "sign"
  | "cone"
  | "cafe-table"
  | "cafe-chair"
  | "fountain"
  | "atm"
  | "ticket-machine"
  | "traffic-light"
  | "ramp"
  | "cash"
  | "star";

export interface XZ {
  x: number;
  z: number;
}

export interface XYZ {
  x: number;
  y: number;
  z: number;
}

export interface BakedBuilding {
  footprint: number[][];
  height: number;
  base: number;
  facade: FacadeKind;
  roof: RoofKind;
  name?: string;
  landmark?: LandmarkId;
}

export interface BakedRoad {
  points: XYZ[];
  width: number;
  kind: RoadKind;
  bridge: boolean;
}

export interface BakedRail {
  points: XYZ[];
  kind: "rail" | "tram";
}

export interface BakedProp {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  rot: number;
  phase?: number;
}

export interface BakedTerrain {
  rows: number;
  cols: number;
  /** Row-major meters above the lake: index = iz * cols + ix. */
  heights: number[];
}

export interface BakedChunk {
  cx: number;
  cz: number;
  buildings: BakedBuilding[];
  roads: BakedRoad[];
  rails: BakedRail[];
  water: number[][][];
  terrain: BakedTerrain;
  props: BakedProp[];
  trees: number[][];
}

export interface LandmarkMarker {
  id: LandmarkId;
  name: string;
  x: number;
  z: number;
}

export interface SpawnPoint {
  x: number;
  z: number;
  heading: number;
  onWater?: boolean;
}

export interface WorldManifest {
  origin: { lat: number; lon: number; lakeElevationM: number };
  chunkSizeM: number;
  minCx: number;
  maxCx: number;
  minCz: number;
  maxCz: number;
  imagery: { template: string; zoom: number };
  landmarks: LandmarkMarker[];
  busStops: Array<{ x: number; z: number; name: string }>;
  spawns: {
    player: XYZ;
    cars: SpawnPoint[];
    buses: SpawnPoint[];
    boats: SpawnPoint[];
    planes: SpawnPoint[];
  };
  fallback?: boolean;
}

export interface RoadGraphFile {
  nodes: XYZ[];
  edges: Array<{ a: number; b: number; kind: RoadKind; width: number; bridge: boolean }>;
}

export interface RailFile {
  splines: Array<{ points: XYZ[] }>;
}

export interface WaterPolygon {
  ring: number[][];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface WaterFile {
  polygons: WaterPolygon[];
}

export interface OsmTags {
  [key: string]: string | undefined;
}
