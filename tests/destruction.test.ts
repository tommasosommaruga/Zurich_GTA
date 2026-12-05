import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  DestructionSystem,
  inBlastRadius,
} from "../src/gameplay/destruction/DestructionSystem";
import { MAX_RUBBLE_CHUNKS, createRubblePile } from "../src/gameplay/destruction/rubble";
import { blastRadius } from "../src/gameplay/weapons/catalog";

describe("destruction blast", () => {
  it("includes targets inside nuke radius and excludes outside", () => {
    const r = blastRadius("nuke");
    expect(inBlastRadius(0, 0, 100, 0, r)).toBe(true);
    expect(inBlastRadius(0, 0, 400, 0, r)).toBe(false);
  });

  it("destroys buildings registered in world space near the blast", () => {
    const scene = new THREE.Scene();
    const system = new DestructionSystem();
    let removed = false;
    // Chunk -1,0 origin (-250,0) + local (219.96, -1.78) ≈ world (-30, -1.78)
    system.registerBuilding({
      id: "-1_0:0",
      x: -30,
      y: 4,
      z: -2,
      remove: () => {
        removed = true;
      },
    });
    const hit = system.applyBlast(-22, 6, 23, "nuke", scene);
    expect(hit).toBe(1);
    expect(removed).toBe(true);
  });

  it("keeps rubble on a single capped instanced mesh", () => {
    const scene = new THREE.Scene();
    for (let i = 0; i < 50; i += 1) createRubblePile(scene, i, 0, 0, 1);
    const field = scene.getObjectByName("macerie-field");
    expect(field).toBeInstanceOf(THREE.InstancedMesh);
    const mesh = field as THREE.InstancedMesh;
    expect(mesh.count).toBeLessThanOrEqual(MAX_RUBBLE_CHUNKS);
    expect(mesh.castShadow).toBe(false);
  });
});
