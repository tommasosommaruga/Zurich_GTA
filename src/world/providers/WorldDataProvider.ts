import type { BakedChunk, ProviderKind, RailFile, RoadGraphFile, WaterFile, WorldManifest } from "../types";

/**
 * City geometry source. Baked chunks are the default. Live swisstopo tiles and a
 * custom tileset URL (for a future REA-extracted viewer pipeline) are optional visuals:
 * gameplay collision keeps using the baked chunks.
 *
 * To point the external adapter at a tileset found with REA, pass the tileset.json
 * URL from the viewer's network log. Query string `?provider=external&tileset=`
 * or the in-game settings panel both call {@link WorldDataProvider.setExternalUrl}.
 */
export interface WorldDataProvider {
  readonly kind: ProviderKind;
  readonly label: string;
  loadManifest(): Promise<WorldManifest>;
  loadChunk(cx: number, cz: number): Promise<BakedChunk | null>;
  loadRoads(): Promise<RoadGraphFile>;
  loadRails(): Promise<RailFile>;
  loadWater(): Promise<WaterFile>;
  tilesetUrls(): string[];
  setExternalUrl(url: string): void;
}
