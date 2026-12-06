import * as THREE from "three";
import { IMAGERY, ORIGIN } from "../config/zurichConfig";
import { project, unproject } from "./geo/projection";

export interface DrapeRect {
  minX: number;
  minZ: number;
  spanX: number;
  spanZ: number;
}

export function playableDrapeRect(
  chunkSize: number,
  minCx: number,
  maxCx: number,
  minCz: number,
  maxCz: number,
): DrapeRect {
  return {
    minX: minCx * chunkSize,
    minZ: minCz * chunkSize,
    spanX: (maxCx - minCx + 1) * chunkSize,
    spanZ: (maxCz - minCz + 1) * chunkSize,
  };
}

function mercatorTile(lon: number, lat: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

function tileLatLon(x: number, y: number, zoom: number): { lat: number; lon: number } {
  const n = 2 ** zoom;
  const lon = (x / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  return { lat: (latRad * 180) / Math.PI, lon };
}

const CHUNK_AERIAL_ZOOM = 18;
const MAX_CHUNK_TILES = 25;

/**
 * Stitches high-resolution (zoom 18, ~0.4 m/px) swissIMAGE aerial orthophotos for a single
 * 250 m × 250 m chunk. Uses ClampToEdgeWrapping so neighboring chunks meet seamlessly.
 */
export async function loadChunkSwissImage(
  originX: number,
  originZ: number,
  chunkSize: number,
  zoom = CHUNK_AERIAL_ZOOM,
): Promise<THREE.CanvasTexture | null> {
  if (chunkSize <= 0) return null;
  const corners = [
    unproject(originX, originZ, ORIGIN),
    unproject(originX + chunkSize, originZ, ORIGIN),
    unproject(originX, originZ + chunkSize, ORIGIN),
    unproject(originX + chunkSize, originZ + chunkSize, ORIGIN),
  ];
  const fracs = corners.map((corner) => mercatorTile(corner.lon, corner.lat, zoom));
  const minTileX = Math.floor(Math.min(...fracs.map((frac) => frac.x)));
  const maxTileX = Math.floor(Math.max(...fracs.map((frac) => frac.x)));
  const minTileY = Math.floor(Math.min(...fracs.map((frac) => frac.y)));
  const maxTileY = Math.floor(Math.max(...fracs.map((frac) => frac.y)));
  const tileCount = (maxTileX - minTileX + 1) * (maxTileY - minTileY + 1);
  if (tileCount > MAX_CHUNK_TILES) return null;

  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#8a8a84";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let painted = 0;
  const jobs: Array<Promise<void>> = [];
  for (let ty = minTileY; ty <= maxTileY; ty += 1) {
    for (let tx = minTileX; tx <= maxTileX; tx += 1) {
      const url = IMAGERY.template
        .replace("{z}", String(zoom))
        .replace("{x}", String(tx))
        .replace("{y}", String(ty));
      const nwGeo = tileLatLon(tx, ty, zoom);
      const seGeo = tileLatLon(tx + 1, ty + 1, zoom);
      const nw = project(nwGeo.lat, nwGeo.lon, ORIGIN);
      const se = project(seGeo.lat, seGeo.lon, ORIGIN);
      const dx = ((nw.x - originX) / chunkSize) * canvas.width;
      const dy = ((nw.z - originZ) / chunkSize) * canvas.height;
      const dw = ((se.x - nw.x) / chunkSize) * canvas.width;
      const dh = ((se.z - nw.z) / chunkSize) * canvas.height;
      jobs.push(
        new Promise((resolve) => {
          const image = new Image();
          image.crossOrigin = "anonymous";
          image.onload = () => {
            ctx.drawImage(image, dx - 0.5, dy - 0.5, dw + 1, dh + 1);
            painted += 1;
            resolve();
          };
          image.onerror = () => resolve();
          image.src = url;
        }),
      );
    }
  }
  await Promise.all(jobs);
  if (painted < tileCount * 0.5) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  return texture;
}

/**
 * Stitches swissIMAGE for one ground rectangle. The canvas is that rectangle in local
 * meters, and each tile is drawn where its corners project, so the photo matches the roads.
 * Returns false without touching the material when too few tiles load.
 */
export async function loadSwissImage(
  material: THREE.MeshStandardMaterial,
  drape: DrapeRect,
  applyImmediately = true,
): Promise<THREE.CanvasTexture | null> {
  const zoom = IMAGERY.zoom;
  if (drape.spanX <= 0 || drape.spanZ <= 0) return null;
  const corners = [
    unproject(drape.minX, drape.minZ, ORIGIN),
    unproject(drape.minX + drape.spanX, drape.minZ, ORIGIN),
    unproject(drape.minX, drape.minZ + drape.spanZ, ORIGIN),
    unproject(drape.minX + drape.spanX, drape.minZ + drape.spanZ, ORIGIN),
  ];
  const fracs = corners.map((corner) => mercatorTile(corner.lon, corner.lat, zoom));
  const minTileX = Math.floor(Math.min(...fracs.map((frac) => frac.x)));
  const maxTileX = Math.floor(Math.max(...fracs.map((frac) => frac.x)));
  const minTileY = Math.floor(Math.min(...fracs.map((frac) => frac.y)));
  const maxTileY = Math.floor(Math.max(...fracs.map((frac) => frac.y)));
  const tileCount = (maxTileX - minTileX + 1) * (maxTileY - minTileY + 1);
  if (tileCount > 64) return null;

  const northGeo = tileLatLon(minTileX, minTileY, zoom);
  const eastGeo = tileLatLon(minTileX + 1, minTileY, zoom);
  const southGeo = tileLatLon(minTileX, minTileY + 1, zoom);
  const north = project(northGeo.lat, northGeo.lon, ORIGIN);
  const east = project(eastGeo.lat, eastGeo.lon, ORIGIN);
  const south = project(southGeo.lat, southGeo.lon, ORIGIN);
  const metersPerPixelX = Math.abs(east.x - north.x) / 256;
  const metersPerPixelZ = Math.abs(south.z - north.z) / 256;
  if (metersPerPixelX <= 0 || metersPerPixelZ <= 0) return null;

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(drape.spanX / metersPerPixelX));
  canvas.height = Math.max(1, Math.round(drape.spanZ / metersPerPixelZ));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  let painted = 0;
  const jobs: Array<Promise<void>> = [];
  for (let ty = minTileY; ty <= maxTileY; ty += 1) {
    for (let tx = minTileX; tx <= maxTileX; tx += 1) {
      const url = IMAGERY.template
        .replace("{z}", String(zoom))
        .replace("{x}", String(tx))
        .replace("{y}", String(ty));
      const nwGeo = tileLatLon(tx, ty, zoom);
      const seGeo = tileLatLon(tx + 1, ty + 1, zoom);
      const nw = project(nwGeo.lat, nwGeo.lon, ORIGIN);
      const se = project(seGeo.lat, seGeo.lon, ORIGIN);
      const dx = ((nw.x - drape.minX) / drape.spanX) * canvas.width;
      const dy = ((nw.z - drape.minZ) / drape.spanZ) * canvas.height;
      const dw = ((se.x - nw.x) / drape.spanX) * canvas.width;
      const dh = ((se.z - nw.z) / drape.spanZ) * canvas.height;
      jobs.push(
        new Promise((resolve) => {
          const image = new Image();
          image.crossOrigin = "anonymous";
          image.onload = () => {
            ctx.drawImage(image, dx, dy, dw, dh);
            painted += 1;
            resolve();
          };
          image.onerror = () => resolve();
          image.src = url;
        }),
      );
    }
  }
  await Promise.all(jobs);
  if (painted < tileCount * 0.5) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (applyImmediately) {
    material.map = texture;
    material.vertexColors = false;
    material.needsUpdate = true;
  }
  return texture;
}
