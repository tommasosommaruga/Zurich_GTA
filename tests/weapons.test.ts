import { describe, expect, it } from "vitest";
import { blastRadius, WEAPON_CATALOG, weaponById } from "../src/gameplay/weapons/catalog";
import { bombReleaseVelocity } from "../src/gameplay/weapons/WeaponSystem";

describe("weapon catalog", () => {
  it("includes the GTA-style loadout ending in nuke", () => {
    const ids = WEAPON_CATALOG.map((w) => w.id);
    expect(ids).toEqual([
      "fists",
      "pistol",
      "smg",
      "assault_rifle",
      "shotgun",
      "sniper",
      "rocket",
      "grenade",
      "sticky",
      "bomb_he",
      "bomb_cluster",
      "nuke",
    ]);
  });

  it("gives nuke a district blast and grenades no building flatten", () => {
    expect(blastRadius("nuke")).toBe(320);
    expect(blastRadius("bomb_he")).toBe(28);
    expect(blastRadius("grenade")).toBe(8);
    expect(weaponById("grenade").flattensBuildings).toBe(false);
    expect(weaponById("nuke").flattensBuildings).toBe(true);
  });

  it("inherits plane forward speed when dropped", () => {
    const v = bombReleaseVelocity({ x: 10, y: 0, z: 0 }, 0.15);
    expect(v.x).toBeCloseTo(10);
    expect(v.y).toBeCloseTo(-0.15);
  });
});
