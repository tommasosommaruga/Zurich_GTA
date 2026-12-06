import { clamp } from "../utils/assertNever";
import type { ProviderKind } from "../world/types";
import { STORAGE_KEYS } from "./zurichConfig";

export type ShadowQuality = "off" | "low" | "med" | "high";
export type HandlingPreset = "arcade" | "realistic";

export interface GameSettings {
  // Map & Streaming
  provider: ProviderKind;
  externalUrl: string;
  streamRadius: number;
  paradeplatzLock: boolean;
  tilesErrorTarget: number;
  tilesCacheMb: number;
  aerialDrape: boolean;
  showBakedBuildings: boolean;

  // Graphics & Performance
  dpr: number;
  shadowQuality: ShadowQuality;
  viewDistance: number;
  fogDensity: number;
  timeOfDay: number;
  exposure: number;
  showPerfHud: boolean;

  // Vehicles & Physics
  handlingPreset: HandlingPreset;
  topSpeedMult: number;
  accelMult: number;
  gripMult: number;
  steerMult: number;
  gravityMult: number;

  // World Life & GTA Loop
  trafficDensity: number;
  pedDensity: number;
  policeEnabled: boolean;
  policeAggression: number;
  walkSpeedMult: number;
  sprintSpeedMult: number;
  jumpMult: number;
  missionsEnabled: boolean;
  rewardMult: number;

  // Camera & Audio
  fov: number;
  chaseDistance: number;
  chaseHeight: number;
  mouseSensitivity: number;
  invertY: boolean;
  masterVolume: number;
  sfxVolume: number;
  engineVolume: number;
  sirenVolume: number;
}

export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  provider: "live-swisstopo",
  externalUrl: "",
  streamRadius: 1,
  paradeplatzLock: true,
  tilesErrorTarget: 16,
  tilesCacheMb: 160,
  aerialDrape: false,
  showBakedBuildings: false,

  dpr: 1.25,
  shadowQuality: "med",
  viewDistance: 1400,
  fogDensity: 0.35,
  timeOfDay: 14.5,
  exposure: 1.08,
  showPerfHud: true,

  handlingPreset: "arcade",
  topSpeedMult: 1.0,
  accelMult: 1.15,
  gripMult: 1.15,
  steerMult: 1.0,
  gravityMult: 1.0,

  trafficDensity: 0.65,
  pedDensity: 0.75,
  policeEnabled: true,
  policeAggression: 1.0,
  walkSpeedMult: 1.0,
  sprintSpeedMult: 1.1,
  jumpMult: 1.0,
  missionsEnabled: true,
  rewardMult: 1.0,

  fov: 68,
  chaseDistance: 8.5,
  chaseHeight: 2.8,
  mouseSensitivity: 1.0,
  invertY: false,
  masterVolume: 0.8,
  sfxVolume: 0.8,
  engineVolume: 0.6,
  sirenVolume: 0.7,
};

function isProviderKind(value: unknown): value is ProviderKind {
  return value === "baked" || value === "live-swisstopo" || value === "external";
}

function isShadowQuality(value: unknown): value is ShadowQuality {
  return value === "off" || value === "low" || value === "med" || value === "high";
}

function isHandlingPreset(value: unknown): value is HandlingPreset {
  return value === "arcade" || value === "realistic";
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return clamp(value, min, max);
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function sanitizeSettings(raw: Partial<Record<keyof GameSettings, unknown>>): GameSettings {
  const d = DEFAULT_SETTINGS;
  return {
    provider: isProviderKind(raw.provider) ? raw.provider : d.provider,
    externalUrl: typeof raw.externalUrl === "string" ? raw.externalUrl.trim() : d.externalUrl,
    streamRadius: Math.round(num(raw.streamRadius, d.streamRadius, 1, 4)),
    paradeplatzLock: bool(raw.paradeplatzLock, d.paradeplatzLock),
    tilesErrorTarget: Math.round(num(raw.tilesErrorTarget, d.tilesErrorTarget, 4, 32)),
    tilesCacheMb: Math.round(num(raw.tilesCacheMb, d.tilesCacheMb, 64, 512)),
    aerialDrape: bool(raw.aerialDrape, d.aerialDrape),
    showBakedBuildings: bool(raw.showBakedBuildings, d.showBakedBuildings),

    dpr: num(raw.dpr, d.dpr, 0.75, 2.0),
    shadowQuality: isShadowQuality(raw.shadowQuality) ? raw.shadowQuality : d.shadowQuality,
    viewDistance: Math.round(num(raw.viewDistance, d.viewDistance, 400, 3000)),
    fogDensity: num(raw.fogDensity, d.fogDensity, 0, 1),
    timeOfDay: num(raw.timeOfDay, d.timeOfDay, 0, 24),
    exposure: num(raw.exposure, d.exposure, 0.6, 1.8),
    showPerfHud: bool(raw.showPerfHud, d.showPerfHud),

    handlingPreset: isHandlingPreset(raw.handlingPreset) ? raw.handlingPreset : d.handlingPreset,
    topSpeedMult: num(raw.topSpeedMult, d.topSpeedMult, 0.5, 2.5),
    accelMult: num(raw.accelMult, d.accelMult, 0.5, 2.5),
    gripMult: num(raw.gripMult, d.gripMult, 0.4, 2.0),
    steerMult: num(raw.steerMult, d.steerMult, 0.5, 2.0),
    gravityMult: num(raw.gravityMult, d.gravityMult, 0.2, 2.0),

    trafficDensity: num(raw.trafficDensity, d.trafficDensity, 0, 1),
    pedDensity: num(raw.pedDensity, d.pedDensity, 0, 1),
    policeEnabled: bool(raw.policeEnabled, d.policeEnabled),
    policeAggression: num(raw.policeAggression, d.policeAggression, 0.5, 2.0),
    walkSpeedMult: num(raw.walkSpeedMult, d.walkSpeedMult, 0.5, 2.5),
    sprintSpeedMult: num(raw.sprintSpeedMult, d.sprintSpeedMult, 0.5, 2.5),
    jumpMult: num(raw.jumpMult, d.jumpMult, 0.5, 2.5),
    missionsEnabled: bool(raw.missionsEnabled, d.missionsEnabled),
    rewardMult: num(raw.rewardMult, d.rewardMult, 0.5, 5.0),

    fov: Math.round(num(raw.fov, d.fov, 50, 95)),
    chaseDistance: num(raw.chaseDistance, d.chaseDistance, 4, 16),
    chaseHeight: num(raw.chaseHeight, d.chaseHeight, 1.2, 6.0),
    mouseSensitivity: num(raw.mouseSensitivity, d.mouseSensitivity, 0.3, 2.5),
    invertY: bool(raw.invertY, d.invertY),
    masterVolume: num(raw.masterVolume, d.masterVolume, 0, 1),
    sfxVolume: num(raw.sfxVolume, d.sfxVolume, 0, 1),
    engineVolume: num(raw.engineVolume, d.engineVolume, 0, 1),
    sirenVolume: num(raw.sirenVolume, d.sirenVolume, 0, 1),
  };
}

export type SettingsListener = (
  settings: Readonly<GameSettings>,
  changed: ReadonlySet<keyof GameSettings>,
) => void;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class SettingsStore {
  private current: GameSettings;
  private readonly listeners = new Set<SettingsListener>();

  constructor(
    private readonly storage: StorageLike | null = typeof window !== "undefined"
      ? window.localStorage
      : null,
    query: URLSearchParams | null = typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : null,
  ) {
    this.current = this.load(query);
  }

  get(): Readonly<GameSettings> {
    return this.current;
  }

  update(patch: Partial<GameSettings>): void {
    const next = sanitizeSettings({ ...this.current, ...patch });
    const changed = new Set<keyof GameSettings>();
    for (const key of Object.keys(next) as Array<keyof GameSettings>) {
      if (next[key] !== this.current[key]) changed.add(key);
    }
    if (changed.size === 0) return;
    this.current = next;
    this.persist();
    for (const listener of this.listeners) listener(this.current, changed);
  }

  reset(): void {
    const previous = this.current;
    this.current = { ...DEFAULT_SETTINGS };
    const changed = new Set<keyof GameSettings>();
    for (const key of Object.keys(this.current) as Array<keyof GameSettings>) {
      if (this.current[key] !== previous[key]) changed.add(key);
    }
    this.storage?.removeItem(STORAGE_KEYS.settings);
    this.storage?.removeItem(STORAGE_KEYS.provider);
    this.storage?.removeItem(STORAGE_KEYS.externalUrl);
    if (changed.size > 0) {
      for (const listener of this.listeners) listener(this.current, changed);
    }
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private load(query: URLSearchParams | null): GameSettings {
    let stored: Partial<Record<keyof GameSettings, unknown>> = {};
    try {
      const raw = this.storage?.getItem(STORAGE_KEYS.settings);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          stored = parsed as Partial<Record<keyof GameSettings, unknown>>;
        }
      }
    } catch {
      stored = {};
    }
    // Honor legacy provider/url keys if the new settings key wasn't written yet.
    const legacyProvider = this.storage?.getItem(STORAGE_KEYS.provider);
    const legacyUrl = this.storage?.getItem(STORAGE_KEYS.externalUrl);
    if (stored.provider === undefined && legacyProvider) stored.provider = legacyProvider;
    if (stored.externalUrl === undefined && legacyUrl) stored.externalUrl = legacyUrl;

    // Query parameters override persisted values for quick testing.
    const queryProvider = query?.get("provider");
    const queryTileset = query?.get("tileset");
    if (queryProvider) stored.provider = queryProvider;
    if (queryTileset) stored.externalUrl = queryTileset;

    return sanitizeSettings(stored);
  }

  private persist(): void {
    try {
      this.storage?.setItem(STORAGE_KEYS.settings, JSON.stringify(this.current));
      this.storage?.setItem(STORAGE_KEYS.provider, this.current.provider);
      this.storage?.setItem(STORAGE_KEYS.externalUrl, this.current.externalUrl);
    } catch {
      // Ignore storage quota / private mode failures.
    }
  }
}
