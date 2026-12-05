import { PROVIDER_LABEL, SWISSTOPO_TILESETS } from "../../config/zurichConfig";
import {
  createFallbackChunk,
  createFallbackManifest,
  createFallbackRails,
  createFallbackRoads,
  createFallbackWater,
} from "../fallbackWorld";
import type { BakedChunk, ProviderKind, RailFile, RoadGraphFile, WaterFile, WorldManifest } from "../types";
import type { WorldDataProvider } from "./WorldDataProvider";

async function readJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  return (await response.json()) as T;
}

/**
 * Loads baked files from /world when they exist, and falls back to the built-in
 * Paradeplatz block so the game still runs before `npm run bake`.
 */
export class ChunkWorldProvider implements WorldDataProvider {
  private useFallback = false;
  private externalUrl = "";

  constructor(readonly kind: ProviderKind) {}

  get label(): string {
    return PROVIDER_LABEL[this.kind];
  }

  setExternalUrl(url: string): void {
    this.externalUrl = url.trim();
  }

  tilesetUrls(): string[] {
    if (this.kind === "live-swisstopo") {
      return [SWISSTOPO_TILESETS.buildings, SWISSTOPO_TILESETS.vegetation, SWISSTOPO_TILESETS.structures];
    }
    if (this.kind === "external" && this.externalUrl) return [this.externalUrl];
    return [];
  }

  async loadManifest(): Promise<WorldManifest> {
    const manifest = await readJson<WorldManifest>("/world/manifest.json");
    if (!manifest) {
      this.useFallback = true;
      return createFallbackManifest();
    }
    this.useFallback = false;
    return manifest;
  }

  async loadChunk(cx: number, cz: number): Promise<BakedChunk | null> {
    if (this.useFallback) return createFallbackChunk(cx, cz);
    return readJson<BakedChunk>(`/world/chunk_${cx}_${cz}.json`);
  }

  async loadRoads(): Promise<RoadGraphFile> {
    if (this.useFallback) return createFallbackRoads();
    return (await readJson<RoadGraphFile>("/world/roads.json")) ?? { nodes: [], edges: [] };
  }

  async loadRails(): Promise<RailFile> {
    if (this.useFallback) return createFallbackRails();
    return (await readJson<RailFile>("/world/rails.json")) ?? { splines: [] };
  }

  async loadWater(): Promise<WaterFile> {
    if (this.useFallback) return createFallbackWater();
    return (await readJson<WaterFile>("/world/water.json")) ?? { polygons: [] };
  }
}

export function createProvider(kind: ProviderKind, externalUrl = ""): WorldDataProvider {
  const provider = new ChunkWorldProvider(kind);
  provider.setExternalUrl(externalUrl);
  return provider;
}
