import type RAPIER from "@dimforge/rapier3d-compat";
import type * as THREE from "three";
import { createRaycastVehicle, suspensionOf, type RaycastSpec } from "./RaycastVehicle";
import { spawnClearance } from "./suspension";
import type { VehicleHandle } from "./types";

const COLORS = ["#d7dde3", "#1f2933", "#8c1d18", "#f4f1ea", "#245c3a"];

function carSpec(index: number): RaycastSpec {
  return {
    id: `car-${index}`,
    kind: "car",
    half: { x: 0.86, y: 0.48, z: 2.15 },
    mass: 1280,
    color: COLORS[index % COLORS.length] ?? "#d7dde3",
    accent: "#9ec9ef",
    engineForce: 6500,
    brakeForce: 80,
    maxSteer: 0.48,
    restLength: 0.34,
    hardpointY: -0.36,
    stiffness: 22,
    travel: 0.28,
    compression: 2.4,
    relaxation: 3.4,
    frictionSlip: 2.4,
    sideFriction: 1.4,
    wheels: [
      { x: -0.78, z: -1.35, radius: 0.34, steer: true, drive: true },
      { x: 0.78, z: -1.35, radius: 0.34, steer: true, drive: true },
      { x: -0.78, z: 1.25, radius: 0.34, steer: false, drive: true },
      { x: 0.78, z: 1.25, radius: 0.34, steer: false, drive: true },
    ],
  };
}

export function carGroundClearance(): number {
  return spawnClearance(suspensionOf(carSpec(0)));
}

export function createCar(
  world: RAPIER.World,
  scene: THREE.Scene,
  index: number,
  x: number,
  y: number,
  z: number,
  heading: number,
  paint?: { color: string; accent: string; isPolice?: boolean },
): VehicleHandle {
  const spec = carSpec(index);
  if (paint) {
    spec.color = paint.color;
    spec.accent = paint.accent;
    spec.isPolice = paint.isPolice;
  }
  return createRaycastVehicle(world, scene, spec, x, y, z, heading);
}
