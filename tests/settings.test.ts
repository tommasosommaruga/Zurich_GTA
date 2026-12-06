import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, SettingsStore, sanitizeSettings, type StorageLike } from "../src/config/SettingsStore";

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe("SettingsStore", () => {
  it("defaults to live-swisstopo and Paradeplatz lock", () => {
    const store = new SettingsStore(memoryStorage(), null);
    const s = store.get();
    expect(s.provider).toBe("live-swisstopo");
    expect(s.paradeplatzLock).toBe(true);
    expect(s.streamRadius).toBe(1);
    expect(s.tilesErrorTarget).toBe(16);
  });

  it("clamps out-of-range values and falls back on invalid enums", () => {
    const clean = sanitizeSettings({
      provider: "bogus",
      shadowQuality: "ultra-mega",
      streamRadius: 99,
      dpr: 0.1,
      fov: 180,
      gravityMult: -5,
      tilesErrorTarget: 1,
    });
    expect(clean.provider).toBe(DEFAULT_SETTINGS.provider);
    expect(clean.shadowQuality).toBe(DEFAULT_SETTINGS.shadowQuality);
    expect(clean.streamRadius).toBe(4);
    expect(clean.dpr).toBe(0.75);
    expect(clean.fov).toBe(95);
    expect(clean.gravityMult).toBe(0.2);
    expect(clean.tilesErrorTarget).toBe(4);
  });

  it("persists updates, notifies listeners, and resets cleanly", () => {
    const storage = memoryStorage();
    const store = new SettingsStore(storage, null);
    const seen: string[] = [];
    store.subscribe((_settings, changed) => {
      seen.push(...changed);
    });

    store.update({ fov: 82, handlingPreset: "realistic", timeOfDay: 20 });
    expect(seen).toContain("fov");
    expect(seen).toContain("handlingPreset");
    expect(seen).toContain("timeOfDay");

    // Reload from same storage
    const reloaded = new SettingsStore(storage, null);
    expect(reloaded.get().fov).toBe(82);
    expect(reloaded.get().handlingPreset).toBe("realistic");
    expect(reloaded.get().timeOfDay).toBe(20);

    // Reset restores defaults and clears storage
    reloaded.reset();
    expect(reloaded.get().fov).toBe(DEFAULT_SETTINGS.fov);
    expect(reloaded.get().handlingPreset).toBe("arcade");
  });

  it("lets query parameters override stored provider", () => {
    const storage = memoryStorage();
    const first = new SettingsStore(storage, null);
    first.update({ provider: "live-swisstopo" });

    const params = new URLSearchParams("provider=baked");
    const overridden = new SettingsStore(storage, params);
    expect(overridden.get().provider).toBe("baked");
  });
});
