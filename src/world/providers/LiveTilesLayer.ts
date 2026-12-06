import * as THREE from "three";
import { TilesRenderer } from "3d-tiles-renderer";
import { GLTFExtensionsPlugin, ReorientationPlugin } from "3d-tiles-renderer/plugins";
import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { ORIGIN } from "../../config/zurichConfig";

const DRACO_DECODER_PATH = "https://www.gstatic.com/draco/versioned/decoders/1.5.7/";
const ERROR_THROTTLE_MS = 5000;
const BYTES_PER_MB = 1024 * 1024;
/** Fine vertical seat so swisstopo 3D building bases sit flush with the Paradeplatz street level. */
const TILES_GROUND_SEAT_M = 1.8;

let sharedDraco: DRACOLoader | null = null;

export function getSharedDracoLoader(): DRACOLoader {
  if (!sharedDraco) {
    sharedDraco = new DRACOLoader();
    sharedDraco.setDecoderPath(DRACO_DECODER_PATH);
  }
  return sharedDraco;
}

export interface TilesBudget {
  errorTarget: number;
  cacheMb: number;
}

/**
 * Primary live 3D Zurich overlay (swisstopo 3D Tiles or external tileset).
 * Tiles are visuals only; driving and walking stay on baked physics.
 * ReorientationPlugin expects lat/lon in radians and puts that ellipsoid point at the origin.
 */
export class LiveTilesLayer {
  private tiles: TilesRenderer[] = [];
  private shown = false;
  private errorCount = 0;
  private lastErrorAt = 0;
  private budget: TilesBudget;
  status = "idle";

  constructor(
    private readonly urls: string[],
    budget: TilesBudget = { errorTarget: 12, cacheMb: 160 },
  ) {
    this.budget = { ...budget };
  }

  get visible(): boolean {
    return this.shown;
  }

  attach(scene: Scene, camera: PerspectiveCamera, renderer: WebGLRenderer): void {
    this.dispose();
    if (this.urls.length === 0) {
      this.status = "no tileset";
      return;
    }
    const dracoLoader = getSharedDracoLoader();
    for (const url of this.urls) {
      const tiles = new TilesRenderer(url);
      tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader }));
      tiles.registerPlugin(
        new ReorientationPlugin({
          lat: (ORIGIN.lat * Math.PI) / 180,
          lon: (ORIGIN.lon * Math.PI) / 180,
          height: ORIGIN.lakeElevationM + TILES_GROUND_SEAT_M,
          azimuth: Math.PI,
          recenter: true,
        }),
      );
      tiles.parseQueue.maxJobs = 2;
      this.configureRenderer(tiles);
      tiles.setCamera(camera);
      tiles.setResolutionFromRenderer(camera, renderer);
      tiles.group.visible = this.shown;
      scene.add(tiles.group);
      tiles.addEventListener("load-error", (event: unknown) => {
        this.errorCount += 1;
        const now = performance.now();
        if (now - this.lastErrorAt >= ERROR_THROTTLE_MS) {
          this.lastErrorAt = now;
          this.status = `tile warning (${this.errorCount})`;
        }
        if (this.errorCount <= 3) console.warn("3D tile load-error", event);
      });
      tiles.addEventListener("load-root-tileset", () => {
        this.status = "streaming 3D";
      });
      this.tiles.push(tiles);
    }
    this.status = "connecting 3D…";
  }

  applyBudget(budget: TilesBudget): void {
    this.budget = { ...budget };
    for (const tiles of this.tiles) this.configureRenderer(tiles);
  }

  setVisible(visible: boolean): void {
    this.shown = visible;
    for (const tiles of this.tiles) tiles.group.visible = visible;
  }

  update(): void {
    if (!this.shown) return;
    for (const tiles of this.tiles) tiles.update();
  }

  debugSummary(): Array<{ url: string; meshes: number; minY: number; maxY: number; nearMeshes: number; samplePos: number[] | null }> {
    const out: Array<{ url: string; meshes: number; minY: number; maxY: number; nearMeshes: number; samplePos: number[] | null }> = [];
    const box = new THREE.Box3();
    for (let i = 0; i < this.tiles.length; i += 1) {
      const tiles = this.tiles[i];
      if (!tiles) continue;
      let meshes = 0;
      let nearMeshes = 0;
      let minY = Infinity;
      let maxY = -Infinity;
      let bestDist = Infinity;
      let samplePos: number[] | null = null;
      tiles.group.updateMatrixWorld(true);
      tiles.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.visible) {
          meshes += 1;
          box.setFromObject(obj);
          if (!box.isEmpty()) {
            const cx = (box.min.x + box.max.x) / 2;
            const cz = (box.min.z + box.max.z) / 2;
            const dist = Math.hypot(cx, cz);
            const containsOrigin =
              box.min.x <= 50 && box.max.x >= -50 && box.min.z <= 50 && box.max.z >= -50;
            if (dist < 200 || containsOrigin) nearMeshes += 1;
            if (dist < bestDist) {
              bestDist = dist;
              minY = box.min.y;
              maxY = box.max.y;
              samplePos = [
                Math.round(box.min.x),
                Math.round(box.max.x),
                Math.round(box.min.y * 10) / 10,
                Math.round(box.max.y * 10) / 10,
                Math.round(box.min.z),
                Math.round(box.max.z),
              ];
            }
          }
        }
      });
      out.push({
        url: this.urls[i] ?? "",
        meshes,
        nearMeshes,
        minY: Number.isFinite(minY) ? Math.round(minY * 10) / 10 : -999,
        maxY: Number.isFinite(maxY) ? Math.round(maxY * 10) / 10 : -999,
        samplePos,
      });
    }
    return out;
  }

  dispose(): void {
    for (const tiles of this.tiles) {
      tiles.group.removeFromParent();
      tiles.dispose();
    }
    this.tiles = [];
    this.errorCount = 0;
  }

  private configureRenderer(tiles: TilesRenderer): void {
    tiles.errorTarget = this.budget.errorTarget;
    const perTilesetMb = Math.max(48, Math.floor(this.budget.cacheMb / Math.max(1, this.urls.length)));
    tiles.lruCache.minSize = 100;
    tiles.lruCache.maxSize = Math.min(360, Math.round(perTilesetMb * 2.2));
    tiles.lruCache.maxBytesSize = perTilesetMb * BYTES_PER_MB;
  }
}
