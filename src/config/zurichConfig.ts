import type { LandmarkId, ProviderKind } from "../world/types";

/** Paradeplatz / Bürkliplatz. Local world origin, meters, lake datum 406 m. */
export const ORIGIN = {
  lat: 47.3697,
  lon: 8.5392,
  lakeElevationM: 406,
  /** Lake bed below the visual water plane, shallow enough that a car does not tunnel. */
  waterBedM: -1.2,
} as const;

/** Half-size of the baked city. 1800 m keeps Prime Tower inside the grid. */
export const PLAYABLE_HALF_EXTENT_M = 1800;
export const CHUNK_SIZE_M = 250;
export const TERRAIN_CELLS = 25;
/** Largest step between neighboring 10 m terrain vertices. Steeper faces drop cars. */
export const MAX_TERRAIN_STEP_M = 4.5;

export const PHYSICS = {
  fixedDt: 1 / 60,
  gravity: 9.81,
  walkSpeed: 3.6,
  sprintSpeed: 7.4,
  jumpSpeed: 6.1,
  swimSpeed: 3.2,
  playerRadius: 0.32,
  playerHalfHeight: 0.46,
  autostepHeight: 0.45,
  maxSubsteps: 4,
} as const;

export const CAMERA = {
  footDistance: 6.2,
  footHeight: 1.7,
  vehicleDistance: 9.5,
  vehicleHeight: 3.1,
  planeDistance: 16,
  planeHeight: 5,
  minPitch: -0.35,
  maxPitch: 1.15,
  lookSensitivity: 0.0022,
} as const;

/** Chunk radius around the player. 1 stays inside the Paradeplatz window. */
export const STREAM = {
  footRadius: 1,
  fastRadius: 1,
  airRadius: 1,
} as const;

/**
 * swisstopo 3D Tiles. ReorientationPlugin recenters this lat/lon on the origin.
 * Azimuth PI turns their west/north frame into our east/south frame.
 */
export const SWISSTOPO_TILESETS = {
  buildings: "https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json",
  vegetation: "https://3d.geo.admin.ch/ch.swisstopo.vegetation.3d/v1/tileset.json",
  structures: "https://3d.geo.admin.ch/ch.swisstopo.swisstlm3d.3d/v1/tileset.json",
} as const;

/** WMTS swissIMAGE in Web Mercator, zoom 15 is about 3 m per pixel here. */
export const IMAGERY = {
  template:
    "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg",
  zoom: 15,
} as const;

export const HEIGHT_PROFILE_URL = "https://api3.geo.admin.ch/rest/services/profile.json";

export const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
] as const;

/** Niederdorf / old town, used to pick sandstone and cobble materials. */
export const OLD_TOWN = {
  minLat: 47.3702,
  maxLat: 47.3748,
  minLon: 8.5396,
  maxLon: 8.5476,
} as const;

export interface LandmarkDef {
  id: LandmarkId;
  name: string;
  lat: number;
  lon: number;
}

export const LANDMARKS: readonly LandmarkDef[] = [
  { id: "paradeplatz", name: "Paradeplatz", lat: 47.3696, lon: 8.5389 },
  { id: "burkliplatz", name: "Bürkliplatz", lat: 47.3671, lon: 8.5411 },
  { id: "bellevue", name: "Bellevue", lat: 47.3672, lon: 8.5451 },
  { id: "grossmuenster", name: "Grossmünster", lat: 47.3703, lon: 8.5441 },
  { id: "fraumunster", name: "Fraumünster", lat: 47.3696, lon: 8.5413 },
  { id: "hb", name: "Zürich HB", lat: 47.37818, lon: 8.54019 },
  { id: "oper", name: "Opernhaus", lat: 47.3649, lon: 8.5468 },
  { id: "eth", name: "ETH / Polyterrasse", lat: 47.3763, lon: 8.5484 },
  { id: "prime", name: "Prime Tower", lat: 47.3855, lon: 8.5175 },
];

/** Published runway thresholds (airport-data / LSZH). Elevations are feet converted below. */
export const RUNWAYS = [
  {
    name: "16/34",
    width: 60,
    a: { lat: 47.475601, lon: 8.53595, elevMsl: 423.7 },
    b: { lat: 47.4454, lon: 8.55673, elevMsl: 423.1 },
  },
  {
    name: "14/32",
    width: 60,
    a: { lat: 47.483101, lon: 8.53473, elevMsl: 427.3 },
    b: { lat: 47.4613, lon: 8.56446, elevMsl: 427.3 },
  },
] as const;

export const FOUNTAIN_SITES = [
  { name: "Münsterhof", lat: 47.3699, lon: 8.5410 },
  { name: "Lindenhof", lat: 47.3730, lon: 8.5411 },
  { name: "Bürkliplatz", lat: 47.3672, lon: 8.5413 },
  { name: "Paradeplatz", lat: 47.3696, lon: 8.5392 },
] as const;

export const PROVIDER_LABEL: Record<ProviderKind, string> = {
  baked: "Baked Zurich chunks",
  "live-swisstopo": "Live swisstopo 3D Tiles",
  external: "Custom tileset (REA adapter)",
};

export const STORAGE_KEYS = {
  provider: "zurich-gta-provider",
  externalUrl: "zurich-gta-external-url",
  settings: "zurich-gta-settings-v1",
} as const;
