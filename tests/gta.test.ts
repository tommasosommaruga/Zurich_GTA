import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nextCheckpoint } from "../src/gameplay/MissionSystem";
import {
  chaseSteer,
  headingBetween,
  missionRoute,
  paradeBlock,
  standOnStreet,
} from "../src/gameplay/paradeplatz";
import type { RoadGraphFile } from "../src/world/types";

describe("paradeplatz block", () => {
  it("keeps the play window to four chunks around the spawn", () => {
    const block = paradeBlock(-22.6, 23.1, 250);
    const chunks = (block.maxCx - block.minCx + 1) * (block.maxCz - block.minCz + 1);
    expect(chunks).toBe(4);
    expect(block.minX).toBe(-250);
    expect(block.maxX).toBe(250);
    expect(block.minZ).toBe(-250);
    expect(block.maxZ).toBe(250);
  });

  it("faces north along a south-to-north street", () => {
    expect(headingBetween(0, 10, 0, -10)).toBeCloseTo(0, 5);
  });

  it("steers right when the target heading is to the right", () => {
    expect(chaseSteer(0, 0.4)).toBeGreaterThan(0);
    expect(chaseSteer(0, -0.4)).toBeLessThan(0);
    expect(chaseSteer(0, 0)).toBe(0);
  });

  it("finishes a run on the last checkpoint", () => {
    expect(nextCheckpoint(0, 4)).toEqual({ done: false, index: 1 });
    expect(nextCheckpoint(3, 4)).toEqual({ done: true, index: 0 });
  });

  it("finds a street and a route inside the baked Paradeplatz block", () => {
    const roads = JSON.parse(readFileSync("public/world/roads.json", "utf8")) as RoadGraphFile;
    const block = paradeBlock(-22.6, 23.1, 250);
    const stand = standOnStreet(roads, -22.6, 23.1, block);
    expect(Math.hypot(stand.x + 22.6, stand.z - 23.1)).toBeLessThan(80);
    const route = missionRoute(roads, stand, block, 4, 42);
    expect(route.length).toBeGreaterThanOrEqual(3);
  });
});
