import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ControlState } from "../src/engine/Input";
import { createPlane } from "../src/vehicles/PlaneController";
import type { VehicleContext } from "../src/vehicles/types";

const ctx: VehicleContext = {
  waterAt: () => null,
  sampleHeight: () => 0,
  nearBusStop: () => false,
  rails: [],
};

function stick(patch: Partial<ControlState> = {}): ControlState {
  return {
    forward: 0,
    strafe: 0,
    jump: false,
    sprint: false,
    action: false,
    enter: false,
    punch: false,
    fire: false,
    altFire: false,
    weaponWheel: false,
    horn: false,
    gear: false,
    cameraToggle: false,
    helpToggle: false,
    settingsToggle: false,
    lookDx: 0,
    lookDy: 0,
    pitch: 0,
    roll: 0,
    wheel: 0,
    pointerLocked: true,
    ...patch,
  };
}

describe("plane body", () => {
  it("returns to its parking spot after falling through the ground", async () => {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const scene = new THREE.Scene();
    const plane = createPlane(world, scene, 0, 4, 1.15, -6, 0.4);
    const body = plane.body as RAPIER.RigidBody;
    body.setTranslation({ x: 80, y: -40, z: 20 }, true);
    body.setLinvel({ x: 4, y: -50, z: -3 }, true);
    plane.update(1 / 60, null, ctx);
    const pose = plane.pose();
    expect(pose.x).toBeCloseTo(4, 5);
    expect(pose.y).toBeCloseTo(1.15, 5);
    expect(pose.z).toBeCloseTo(-6, 5);
    expect(pose.speed).toBeCloseTo(0, 5);
    expect(plane.recovered).toBe(true);
    plane.dispose();

    const parked = createPlane(world, scene, 1, 0, 1.15, 0, 0);
    parked.update(1 / 60, null, ctx);
    expect(parked.pose().y).toBeGreaterThan(0.4);
    expect(parked.recovered).toBe(false);
    const buried = parked.body as RAPIER.RigidBody;
    buried.setTranslation({ x: 0, y: -2, z: 0 }, true);
    parked.update(1 / 60, null, ctx);
    expect(parked.pose().y).toBeCloseTo(1.15, 5);
    expect(parked.recovered).toBe(true);
    parked.dispose();
  });

  it("steers on the ground, pitches with the mouse, and lifts off under thrust", async () => {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const scene = new THREE.Scene();
    const plane = createPlane(world, scene, 0, 0, 1.15, 0, 0);
    const step = (input: ControlState | null) => {
      plane.update(1 / 60, input, ctx);
      world.step();
    };
    for (let i = 0; i < 20; i += 1) step(null);
    const parked = plane.pose();
    expect(parked.y).toBeGreaterThan(0.7);
    expect(parked.y).toBeLessThan(1.6);

    for (let i = 0; i < 40; i += 1) step(stick({ strafe: 1 }));
    expect(plane.pose().heading).toBeGreaterThan(0.2);

    const levelNose = plane.pose().nose.y;
    step(stick({ lookDy: -80 }));
    for (let i = 0; i < 5; i += 1) step(stick());
    expect(plane.pose().nose.y).toBeGreaterThan(levelNose + 0.15);

    for (let i = 0; i < 360; i += 1) step(stick({ forward: 1 }));
    expect(plane.pose().y).toBeGreaterThan(6);
    expect(plane.pose().speed).toBeGreaterThan(20);
    plane.dispose();
  });
});
