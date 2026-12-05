import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { MAX_TERRAIN_STEP_M, ORIGIN } from "../src/config/zurichConfig";
import { maxNeighborDelta, packHeightfield, relaxHeightfield, TERRAIN_KIND } from "../src/world/geo/heightfield";

beforeAll(async () => {
  await RAPIER.init();
});

describe("rapier heightfield layout", () => {
  it("places a column-major peak at the north-east corner of a centered field", () => {
    const rows = 4;
    const cols = 4;
    const rowMajor = new Array<number>(rows * cols).fill(1);
    rowMajor[0 * cols + (cols - 1)] = 8;
    const heights = packHeightfield(rows, cols, rowMajor);
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(
      RAPIER.ColliderDesc.heightfield(rows - 1, cols - 1, heights, new RAPIER.Vector3(30, 1, 30)).setFriction(1),
      body,
    );
    world.step();
    const hit = world.castRay(
      new RAPIER.Ray({ x: 15, y: 20, z: -15 }, { x: 0, y: -1, z: 0 }),
      30,
      true,
    );
    expect(hit).not.toBeNull();
    const y = 20 - (hit?.timeOfImpact ?? 0);
    expect(y).toBeGreaterThan(6);
    expect(y).toBeLessThan(10);
  });
});

describe("drivable banks", () => {
  it("holds the quay at road height and ramps the lake bed up to it", () => {
    const rows = 8;
    const cols = 4;
    const heights = new Array<number>(rows * cols).fill(ORIGIN.waterBedM);
    const kind = new Array<number>(rows * cols).fill(TERRAIN_KIND.water);
    for (let ix = 0; ix < cols; ix += 1) {
      heights[ix] = 4;
      kind[ix] = TERRAIN_KIND.road;
    }
    const relaxed = relaxHeightfield(heights, rows, cols, MAX_TERRAIN_STEP_M, kind, ORIGIN.waterBedM);
    for (let ix = 0; ix < cols; ix += 1) expect(relaxed[ix]).toBeCloseTo(4, 5);
    expect(relaxed[(rows - 1) * cols]).toBeCloseTo(ORIGIN.waterBedM, 1);
    expect(maxNeighborDelta(relaxed, rows, cols)).toBeLessThanOrEqual(MAX_TERRAIN_STEP_M + 0.001);
  });

  it("cuts a ground cliff without dropping the low bank", () => {
    const rows = 6;
    const cols = 2;
    const heights = [4, 4, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40];
    const kind = new Array<number>(rows * cols).fill(TERRAIN_KIND.ground);
    const relaxed = relaxHeightfield(heights, rows, cols, MAX_TERRAIN_STEP_M, kind, ORIGIN.waterBedM);
    expect(relaxed[0]).toBeCloseTo(4, 5);
    expect(relaxed[1]).toBeCloseTo(4, 5);
    expect(maxNeighborDelta(relaxed, rows, cols)).toBeLessThanOrEqual(MAX_TERRAIN_STEP_M + 0.001);
  });

  it("ramps two shores that meet across a narrow channel", () => {
    const heights = [4, ORIGIN.waterBedM, 25];
    const kind = [TERRAIN_KIND.ground, TERRAIN_KIND.water, TERRAIN_KIND.ground];
    const relaxed = relaxHeightfield(heights, 1, 3, MAX_TERRAIN_STEP_M, kind, ORIGIN.waterBedM);
    expect(relaxed[0]).toBeGreaterThanOrEqual(4);
    expect(maxNeighborDelta(relaxed, 1, 3)).toBeLessThanOrEqual(MAX_TERRAIN_STEP_M + 0.001);
  });

  it("pulls a road spike down onto the bank beside it", () => {
    const heights = [40, 4];
    const kind = [TERRAIN_KIND.road, TERRAIN_KIND.ground];
    const relaxed = relaxHeightfield(heights, 1, 2, MAX_TERRAIN_STEP_M, kind, ORIGIN.waterBedM);
    expect(maxNeighborDelta(relaxed, 1, 2)).toBeLessThanOrEqual(MAX_TERRAIN_STEP_M + 0.001);
    expect(relaxed[1]).toBeGreaterThanOrEqual(4);
  });
});
