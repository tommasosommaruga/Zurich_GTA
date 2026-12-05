import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { ControlState } from "../engine/Input";
import { VEHICLE_FILTER } from "../physics/groups";
import { clamp } from "../utils/assertNever";
import { headingFromTangent, quaternionFromHeading, sampleSpline, type RailSpline } from "./spline";
import type { VehicleContext, VehicleHandle, VehiclePose } from "./types";

interface Choice {
  index: number;
  reverse: boolean;
}

export function createTrain(
  world: RAPIER.World,
  scene: THREE.Scene,
  rails: RailSpline[],
  index: number,
): VehicleHandle | null {
  if (rails.length === 0) return null;
  const cars = 3;
  const gap = 18;
  const groups: THREE.Group[] = [];
  const bodies: RAPIER.RigidBody[] = [];
  for (let car = 0; car < cars; car += 1) {
    const group = trainCar(car === 0);
    scene.add(group);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 3, 0));
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(1.55, 1.7, 7.4).setFriction(0.4).setCollisionGroups(VEHICLE_FILTER),
      body,
    );
    groups.push(group);
    bodies.push(body);
  }
  let splineIndex = longestNearStation(rails);
  let distance = 20;
  let reverse = false;
  let speed = 0;
  const quaternion = new THREE.Quaternion();

  const place = (dtContext: VehicleContext) => {
    const spline = dtContext.rails[splineIndex] ?? rails[splineIndex];
    if (!spline) return;
    for (let car = 0; car < cars; car += 1) {
      const along = reverse ? distance + car * gap : distance - car * gap;
      const sample = sampleSpline(spline, clamp(along, 0, spline.length));
      const tangent = reverse ? sample.tangent.clone().multiplyScalar(-1) : sample.tangent;
      const heading = headingFromTangent(tangent);
      quaternionFromHeading(heading, quaternion);
      const y = sample.point.y + 2.1;
      const body = bodies[car];
      const group = groups[car];
      if (!body || !group) continue;
      body.setNextKinematicTranslation({ x: sample.point.x, y, z: sample.point.z });
      body.setNextKinematicRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w });
      group.position.set(sample.point.x, y, sample.point.z);
      group.quaternion.copy(quaternion);
    }
  };

  const handle: VehicleHandle = {
    id: `train-${index}`,
    kind: "train",
    group: groups[0] ?? new THREE.Group(),
    body: bodies[0] ?? world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()),
    enter() {},
    exitPoint() {
      const pose = handle.pose();
      return { x: pose.x + 3.2, y: pose.y, z: pose.z };
    },
    update(dt, input, ctx) {
      const spline = ctx.rails[splineIndex];
      if (!spline) return;
      const accel = input ? input.forward * 7.5 : 0;
      const brake = input?.jump ? 14 : input ? 0.4 : 1.2;
      speed += accel * dt;
      if (Math.abs(accel) < 0.1) speed -= Math.sign(speed) * Math.min(Math.abs(speed), brake * dt);
      speed = clamp(speed, -16, 28);
      distance += (reverse ? -speed : speed) * dt;
      if (distance >= spline.length - 0.2 || distance <= 0.2) {
        const atEnd = distance >= spline.length * 0.5;
        const options = links(ctx.rails, splineIndex, atEnd);
        const choice = pickLink(options, input);
        if (choice) {
          const overflow = atEnd ? distance - spline.length : distance;
          splineIndex = choice.index;
          reverse = choice.reverse;
          const next = ctx.rails[choice.index];
          distance = choice.reverse ? (next?.length ?? 0) - Math.abs(overflow) : Math.abs(overflow);
        } else {
          distance = clamp(distance, 0, spline.length);
          speed = 0;
        }
      }
      place(ctx);
    },
    pose(): VehiclePose {
      const group = groups[0];
      const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(group?.quaternion ?? new THREE.Quaternion());
      return {
        x: group?.position.x ?? 0,
        y: group?.position.y ?? 0,
        z: group?.position.z ?? 0,
        heading: headingFromTangent(nose),
        speed,
        nose,
      };
    },
    prompt() {
      return "W/S throttle   Space brake   A/D switch junction";
    },
    resetUpright() {
      speed = 0;
    },
    dispose() {
      for (const body of bodies) world.removeRigidBody(body);
      for (const group of groups) group.removeFromParent();
    },
  };
  return handle;
}

function trainCar(lead: boolean): THREE.Group {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(3.1, 3.3, 15.2),
    new THREE.MeshStandardMaterial({ color: "#d52b1e", roughness: 0.45, metalness: 0.15 }),
  );
  body.castShadow = true;
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(3.15, 0.35, 15.2),
    new THREE.MeshStandardMaterial({ color: "#f4f4f4" }),
  );
  stripe.position.y = 0.4;
  const cab = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 1.1, 0.12),
    new THREE.MeshStandardMaterial({ color: lead ? "#b9e0f5" : "#222", roughness: 0.15 }),
  );
  cab.position.set(0, 0.5, -7.5);
  group.add(body, stripe, cab);
  return group;
}

function longestNearStation(rails: RailSpline[]): number {
  let best = 0;
  let score = -1;
  rails.forEach((spline, index) => {
    const start = spline.points[0];
    const near = start ? Math.max(0, 800 - Math.hypot(start.x + 40, start.z + 400)) : 0;
    const value = spline.length + near;
    if (value > score) {
      score = value;
      best = index;
    }
  });
  return best;
}

function endpoint(spline: RailSpline, atEnd: boolean): THREE.Vector3 {
  return (atEnd ? spline.points[spline.points.length - 1] : spline.points[0]) ?? new THREE.Vector3();
}

function links(rails: RailSpline[], index: number, atEnd: boolean): Choice[] {
  const spline = rails[index];
  if (!spline) return [];
  const point = endpoint(spline, atEnd);
  const choices: Choice[] = [];
  rails.forEach((other, otherIndex) => {
    if (otherIndex === index) return;
    const start = other.points[0];
    const end = other.points[other.points.length - 1];
    if (start && start.distanceTo(point) < 10) choices.push({ index: otherIndex, reverse: false });
    if (end && end.distanceTo(point) < 10) choices.push({ index: otherIndex, reverse: true });
  });
  return choices;
}

function pickLink(choices: Choice[], input: ControlState | null): Choice | null {
  if (choices.length === 0) return null;
  if (choices.length === 1) return choices[0] ?? null;
  const steer = input?.strafe ?? 0;
  if (steer > 0.4) return choices[choices.length - 1] ?? null;
  if (steer < -0.4) return choices[0] ?? null;
  return choices[Math.floor(choices.length / 2)] ?? null;
}
