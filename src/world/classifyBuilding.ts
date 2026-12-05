import { LANDMARKS, OLD_TOWN } from "../config/zurichConfig";
import { project } from "./geo/projection";
import type { FacadeKind, LandmarkId, OsmTags, RoofKind } from "./types";

export interface BuildingClass {
  height: number;
  facade: FacadeKind;
  roof: RoofKind;
  name?: string;
}

function parseMeters(value: string | undefined): number | null {
  if (!value) return null;
  const match = value.replace(",", ".").match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const parsed = Number.parseFloat(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function defaultHeight(tags: OsmTags): number {
  const kind = tags.building ?? "yes";
  switch (kind) {
    case "church":
    case "cathedral":
    case "chapel":
      return 18;
    case "train_station":
    case "transportation":
      return 16;
    case "house":
    case "detached":
    case "semidetached_house":
    case "terrace":
      return 8;
    case "apartments":
    case "residential":
      return 15;
    case "retail":
    case "commercial":
    case "supermarket":
      return 12;
    case "office":
      return 28;
    case "industrial":
    case "warehouse":
      return 9;
    case "hotel":
      return 22;
    case "garage":
    case "garages":
    case "shed":
    case "roof":
      return 3.2;
    default:
      return 12;
  }
}

export function classifyBuilding(tags: OsmTags, lat: number, lon: number): BuildingClass {
  const levels = parseMeters(tags["building:levels"]);
  const explicit = parseMeters(tags.height) ?? parseMeters(tags["building:height"]);
  let height = explicit ?? (levels !== null ? levels * 3.15 : defaultHeight(tags));
  height = Math.max(3, Math.min(160, height));

  const roofTag = tags["roof:shape"] ?? "";
  let roof: RoofKind = "flat";
  if (roofTag.includes("gabled") || roofTag === "half-hipped" || roofTag === "gambrel") roof = "gabled";
  else if (roofTag.includes("hip") || roofTag === "pyramidal") roof = "hipped";
  else if (roofTag === "flat" || roofTag === "skillion") roof = "flat";
  else if ((tags.building === "house" || tags.building === "detached" || tags.building === "residential") && height < 16) {
    roof = "gabled";
  }

  const inOldTown =
    lat >= OLD_TOWN.minLat &&
    lat <= OLD_TOWN.maxLat &&
    lon >= OLD_TOWN.minLon &&
    lon <= OLD_TOWN.maxLon;

  let facade: FacadeKind = "plaster";
  if (tags.building === "office" || height >= 34) facade = "glass";
  else if (tags.building === "retail" || tags.shop || tags.building === "commercial") facade = "retail";
  else if (inOldTown && height < 24) facade = "oldtown";
  else if (height < 14) facade = "sandstone";

  const name = tags.name;
  if (name && /grossm[uü]nster|fraum[uü]nster|oper|hauptbahnhof|prime tower/i.test(name)) {
    const point = project(lat, lon);
    let nearest: LandmarkId | null = null;
    let best = 80;
    for (const landmark of LANDMARKS) {
      const placed = project(landmark.lat, landmark.lon);
      const dist = Math.hypot(placed.x - point.x, placed.z - point.z);
      if (dist < best) {
        best = dist;
        nearest = landmark.id;
      }
    }
    if (nearest === "grossmuenster" || nearest === "fraumunster" || nearest === "oper") {
      facade = "sandstone";
      roof = "gabled";
    } else if (nearest === "prime") facade = "glass";
    else if (nearest === "hb") facade = "retail";
  }

  return name ? { height, facade, roof, name } : { height, facade, roof };
}

export function nearestLandmark(lat: number, lon: number, maxMeters: number): LandmarkId | null {
  const point = project(lat, lon);
  let nearest: LandmarkId | null = null;
  let best = maxMeters;
  for (const landmark of LANDMARKS) {
    const placed = project(landmark.lat, landmark.lon);
    const dist = Math.hypot(placed.x - point.x, placed.z - point.z);
    if (dist < best) {
      best = dist;
      nearest = landmark.id;
    }
  }
  return nearest;
}
