import { TilesRenderer } from "3d-tiles-renderer";
import { GLTFExtensionsPlugin, ReorientationPlugin } from "3d-tiles-renderer/plugins";
import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { ORIGIN } from "../../config/zurichConfig";

const DRACO_DECODER_PATH = "https://www.gstatic.com/draco/versioned/decoders/1.5.7/";

/**
 * Optional live overlay. Tiles are visuals only; driving and walking stay on baked physics.
 * The plugin expects latitude and longitude in radians and puts that ellipsoid point at the origin.
 */
export class LiveTilesLayer {
  private tiles: TilesRenderer[] = [];
  private shown = false;
  status = "idle";

  constructor(private readonly urls: string[]) {}

  get visible(): boolean {
    return this.shown;
  }

  attach(scene: Scene, camera: PerspectiveCamera, renderer: WebGLRenderer): void {
    this.dispose();
    if (this.urls.length === 0) {
      this.status = "no tileset";
      return;
    }
    for (const url of this.urls) {
      const tiles = new TilesRenderer(url);
      const dracoLoader = new DRACOLoader();
      dracoLoader.setDecoderPath(DRACO_DECODER_PATH);
      tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader }));
      tiles.registerPlugin(
        new ReorientationPlugin({
          lat: (ORIGIN.lat * Math.PI) / 180,
          lon: (ORIGIN.lon * Math.PI) / 180,
          height: ORIGIN.lakeElevationM,
          azimuth: Math.PI,
          recenter: true,
        }),
      );
      tiles.setCamera(camera);
      tiles.setResolutionFromRenderer(camera, renderer);
      tiles.group.visible = this.shown;
      scene.add(tiles.group);
      tiles.addEventListener("load-error", () => {
        this.status = "tile load error";
      });
      tiles.addEventListener("load-root-tileset", () => {
        this.status = "streaming";
      });
      this.tiles.push(tiles);
    }
    this.status = "connecting";
  }

  setVisible(visible: boolean): void {
    this.shown = visible;
    for (const tiles of this.tiles) tiles.group.visible = visible;
  }

  update(): void {
    if (!this.shown) return;
    for (const tiles of this.tiles) tiles.update();
  }

  dispose(): void {
    for (const tiles of this.tiles) {
      tiles.group.removeFromParent();
      tiles.dispose();
    }
    this.tiles = [];
  }
}
