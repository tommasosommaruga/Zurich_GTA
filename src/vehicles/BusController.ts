import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { createRaycastVehicle, suspensionOf, type RaycastSpec } from "./RaycastVehicle";
import { spawnClearance } from "./suspension";
import type { VehicleHandle } from "./types";

const BUS_SPEC: RaycastSpec = {
  id: "bus",
  kind: "bus",
  half: { x: 1.25, y: 1.35, z: 5.8 },
  mass: 6400,
  color: "#f4f7fb",
  accent: "#0b3d91",
  engineForce: 9000,
  brakeForce: 160,
  maxSteer: 0.36,
  restLength: 0.62,
  hardpointY: -1.15,
  stiffness: 12,
  travel: 0.48,
  compression: 1.6,
  relaxation: 2.4,
  frictionSlip: 3.2,
  sideFriction: 1.2,
  wheels: [
    { x: -1.02, z: -3.8, radius: 0.48, steer: true, drive: true },
    { x: 1.02, z: -3.8, radius: 0.48, steer: true, drive: true },
    { x: -1.02, z: 0.2, radius: 0.48, steer: false, drive: true },
    { x: 1.02, z: 0.2, radius: 0.48, steer: false, drive: true },
    { x: -1.02, z: 3.9, radius: 0.48, steer: false, drive: true },
    { x: 1.02, z: 3.9, radius: 0.48, steer: false, drive: true },
  ],
};

export function busGroundClearance(): number {
  return spawnClearance(suspensionOf(BUS_SPEC));
}

export function createBus(
  world: RAPIER.World,
  scene: THREE.Scene,
  index: number,
  x: number,
  y: number,
  z: number,
  heading: number,
): VehicleHandle {
  const spec: RaycastSpec = { ...BUS_SPEC, id: `bus-${index}` };
  const vehicle = createRaycastVehicle(world, scene, spec, x, y, z, heading);
  const doors = busDoors();
  vehicle.group.add(doors.left, doors.right);
  let open = false;
  const original = vehicle.update.bind(vehicle);
  vehicle.update = (dt, input, ctx) => {
    if (input?.action && Math.abs(vehicle.pose().speed) < 1.4) open = !open;
    const slide = open ? 0.85 : 0;
    doors.left.position.x = -1.28 - slide;
    doors.right.position.x = 1.28 + slide;
    original(dt, input, ctx);
  };
  return vehicle;
}

function busDoors(): { left: THREE.Mesh; right: THREE.Mesh } {
  const material = new THREE.MeshStandardMaterial({ color: "#d6ecff", roughness: 0.2, metalness: 0.1 });
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.8, 1.3), material);
  const right = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.8, 1.3), material);
  left.position.set(-1.28, 0.2, -1.2);
  right.position.set(1.28, 0.2, -1.2);
  return { left, right };
}
