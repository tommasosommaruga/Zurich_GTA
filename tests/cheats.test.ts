import { describe, expect, it } from "vitest";
import { parseSpawn } from "../src/engine/Cheats";

describe("spawn cheats", () => {
  it("reads spawn commands and bare names", () => {
    expect(parseSpawn("spawn car")).toBe("car");
    expect(parseSpawn("  SPAWN   plane ")).toBe("plane");
    expect(parseSpawn("bus")).toBe("bus");
    expect(parseSpawn("boat")).toBe("boat");
  });

  it("rejects anything that is not a vehicle", () => {
    expect(parseSpawn("")).toBeNull();
    expect(parseSpawn("spawn")).toBeNull();
    expect(parseSpawn("spawn train")).toBeNull();
    expect(parseSpawn("heal")).toBeNull();
  });
});
