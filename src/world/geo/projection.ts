import { ORIGIN } from "../../config/zurichConfig";

const METERS_PER_DEG_LAT = 111_320;

export interface GeoOrigin {
  lat: number;
  lon: number;
}

/** Meters east and south of the origin. North is negative Z so the frame stays right-handed. */
export function project(lat: number, lon: number, origin: GeoOrigin = ORIGIN): { x: number; z: number } {
  const latRad = (origin.lat * Math.PI) / 180;
  const metersPerDegLon = METERS_PER_DEG_LAT * Math.cos(latRad);
  return {
    x: (lon - origin.lon) * metersPerDegLon,
    z: -(lat - origin.lat) * METERS_PER_DEG_LAT,
  };
}

export function unproject(x: number, z: number, origin: GeoOrigin = ORIGIN): { lat: number; lon: number } {
  const latRad = (origin.lat * Math.PI) / 180;
  const metersPerDegLon = METERS_PER_DEG_LAT * Math.cos(latRad);
  return {
    lat: origin.lat - z / METERS_PER_DEG_LAT,
    lon: origin.lon + x / metersPerDegLon,
  };
}

/**
 * swisstopo approximate WGS84 → LV95 (EPSG:2056).
 * Accurate to about a meter, which is enough to query the height service.
 * Constants follow the published NAVREF series.
 */
export function wgs84ToLv95(lat: number, lon: number): { e: number; n: number } {
  const phi = (lat * 3600 - 169028.66) / 10000;
  const lam = (lon * 3600 - 26782.5) / 10000;
  const e =
    2_600_072.37 +
    211_455.93 * lam -
    10_938.51 * lam * phi -
    0.36 * lam * phi * phi -
    44.54 * lam * lam * lam;
  const n =
    1_200_147.07 +
    308_807.95 * phi +
    3_745.25 * lam * lam +
    76.63 * phi * phi -
    194.56 * lam * lam * phi +
    119.79 * phi * phi * phi;
  return { e, n };
}

/** Inverse of {@link wgs84ToLv95}. Output is decimal degrees. */
export function lv95ToWgs84(e: number, n: number): { lat: number; lon: number } {
  const y1 = (e - 2_600_000) / 1_000_000;
  const x1 = (n - 1_200_000) / 1_000_000;
  const lonSec =
    2.6779094 +
    4.728982 * y1 +
    0.791484 * y1 * x1 +
    0.1306 * y1 * x1 * x1 -
    0.0436 * y1 * y1 * y1;
  const latSec =
    16.9023892 +
    3.238272 * x1 -
    0.270978 * y1 * y1 -
    0.002528 * x1 * x1 -
    0.0447 * y1 * y1 * x1 -
    0.014 * x1 * x1 * x1;
  return { lon: (lonSec * 100) / 36, lat: (latSec * 100) / 36 };
}

export function chunkOf(x: number, z: number, chunkSize: number): { cx: number; cz: number } {
  return { cx: Math.floor(x / chunkSize), cz: Math.floor(z / chunkSize) };
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx}_${cz}`;
}

export function chunkOrigin(cx: number, cz: number, chunkSize: number): { x: number; z: number } {
  return { x: cx * chunkSize, z: cz * chunkSize };
}
