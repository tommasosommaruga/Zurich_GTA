import { describe, expect, it } from "vitest";
import { inBlastRadius } from "../src/gameplay/destruction/DestructionSystem";
import { blastRadius } from "../src/gameplay/weapons/catalog";

describe("destruction blast", () => {
  it("includes targets inside nuke radius and excludes outside", () => {
    const r = blastRadius("nuke");
    expect(inBlastRadius(0, 0, 100, 0, r)).toBe(true);
    expect(inBlastRadius(0, 0, 300, 0, r)).toBe(false);
  });
});
