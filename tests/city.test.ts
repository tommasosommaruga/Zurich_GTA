import { describe, expect, it } from "vitest";
import { lv95ToWgs84, project, unproject, wgs84ToLv95 } from "../src/world/geo/projection";
import { clipPolyline, pointInRing } from "../src/world/geo/polygon";
import { packHeightfield, sampleRowMajor } from "../src/world/geo/heightfield";
import { classifyBuilding } from "../src/world/classifyBuilding";
import { buildRoads } from "../src/world/builders/RoadNetworkBuilder";

describe("zurich projection", () => {
  it("moves north toward negative Z and east toward positive X", () => {
    const north = project(47.37, 8.5392);
    const east = project(47.3697, 8.54);
    expect(north.z).toBeLessThan(0);
    expect(east.x).toBeGreaterThan(0);
  });

  it("round-trips a Paradeplatz offset", () => {
    const world = project(47.376, 8.55);
    const back = unproject(world.x, world.z);
    expect(back.lat).toBeCloseTo(47.376, 4);
    expect(back.lon).toBeCloseTo(8.55, 4);
  });

  it("maps the Bern auxiliary origin near LV95 2 600 000 / 1 200 000", () => {
    const lv = wgs84ToLv95(46.951081, 7.438637);
    expect(lv.e).toBeGreaterThan(2_599_000);
    expect(lv.e).toBeLessThan(2_601_000);
    expect(lv.n).toBeGreaterThan(1_199_000);
    expect(lv.n).toBeLessThan(1_201_000);
    const back = lv95ToWgs84(lv.e, lv.n);
    expect(Math.abs(back.lat - 46.951081)).toBeLessThan(0.002);
    expect(Math.abs(back.lon - 7.438637)).toBeLessThan(0.002);
  });
});

describe("city geometry", () => {
  it("detects a point inside a ring", () => {
    const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(pointInRing(5, 5, ring)).toBe(true);
    expect(pointInRing(15, 5, ring)).toBe(false);
  });

  it("clips a road to a chunk rectangle", () => {
    const pieces = clipPolyline(
      [
        { x: -10, y: 1, z: 5 },
        { x: 30, y: 3, z: 5 },
      ],
      { minX: 0, minZ: 0, maxX: 20, maxZ: 20 },
    );
    expect(pieces).toHaveLength(1);
    expect(pieces[0]?.[0]?.x).toBeCloseTo(0);
    expect(pieces[0]?.[1]?.x).toBeCloseTo(20);
    expect(pieces[0]?.[1]?.y).toBeCloseTo(2.5, 1);
  });

  it("packs row-major heights into rapier column-major order", () => {
    const packed = packHeightfield(2, 3, [1, 2, 3, 4, 5, 6]);
    expect(packed[0 * 2 + 0]).toBe(1);
    expect(packed[1 * 2 + 0]).toBe(2);
    expect(packed[0 * 2 + 1]).toBe(4);
    expect(sampleRowMajor(2, 3, [1, 2, 3, 4, 5, 6], 1, 0)).toBeCloseTo(2);
  });

  it("reads explicit building height and old-town facades", () => {
    const oldTown = classifyBuilding({ building: "house", height: "14" }, 47.372, 8.543);
    expect(oldTown.height).toBe(14);
    expect(oldTown.facade).toBe("oldtown");
    const tower = classifyBuilding({ building: "office", "building:levels": "20" }, 47.385, 8.52);
    expect(tower.height).toBeCloseTo(63);
    expect(tower.facade).toBe("glass");
  });

  it("seats dry-land roads directly on the terrain even if baked as bridge", () => {
    const built = buildRoads(
      [
        {
          kind: "primary",
          width: 8,
          bridge: true,
          points: [
            { x: 0, y: 5.5, z: 0 },
            { x: 20, y: 5.5, z: 0 },
          ],
        },
      ],
      (x) => 1.5 + x * 0.05,
    );
    const pos = built.geometry.getAttribute("position");
    expect(pos.count).toBeGreaterThan(0);
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const groundY = 1.5 + x * 0.05;
      expect(y - groundY).toBeGreaterThanOrEqual(0.04);
      expect(y - groundY).toBeLessThanOrEqual(0.25);
    }
    expect(built.bridgeBoxes.length).toBe(0);
  });
});
