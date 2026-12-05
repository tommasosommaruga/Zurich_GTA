import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { BOAT_FLOAT_FILTER, VEHICLE_FILTER } from "../physics/groups";
import { quaternionFromHeading } from "./spline";
import { poseOf, syncPose } from "./RaycastVehicle";
import type { VehicleHandle } from "./types";

export function createBoat(
  world: RAPIER.World,
  scene: THREE.Scene,
  index: number,
  x: number,
  y: number,
  z: number,
  heading: number,
): VehicleHandle {
  const rotation = quaternionFromHeading(heading);
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w })
      .setLinearDamping(0.4)
      .setAngularDamping(1.6)
      .setCanSleep(false)
      .setCcdEnabled(true),
  );
  const collider = world.createCollider(
    RAPIER.ColliderDesc.cuboid(1.15, 0.45, 3.1)
      .setDensity(160)
      .setFriction(0.35)
      .setCollisionGroups(BOAT_FLOAT_FILTER),
    body,
  );
  const group = boatMesh();
  scene.add(group);
  const samples = [
    new THREE.Vector3(-0.9, -0.35, -2.2),
    new THREE.Vector3(0.9, -0.35, -2.2),
    new THREE.Vector3(-0.9, -0.35, 2.2),
    new THREE.Vector3(0.9, -0.35, 2.2),
  ];
  const worldPoint = new THREE.Vector3();
  return {
    id: `boat-${index}`,
    kind: "boat",
    group,
    body,
    enter() {
      body.wakeUp();
    },
    exitPoint() {
      const pose = poseOf(body);
      return { x: pose.x + 2.4, y: Math.max(pose.y, 1.2), z: pose.z };
    },
    update(dt, input, ctx) {
      syncPose(body, group);
      const pose = poseOf(body);
      const water = ctx.waterAt(pose.x, pose.z);
      const quaternion = group.quaternion;
      if (water !== null) {
        for (const sample of samples) {
          worldPoint.copy(sample).applyQuaternion(quaternion).add(group.position);
          const depth = water - worldPoint.y;
          if (depth > 0) {
            body.applyImpulseAtPoint(
              { x: 0, y: depth * 16000 * dt, z: 0 },
              { x: worldPoint.x, y: worldPoint.y, z: worldPoint.z },
              true,
            );
          }
        }
        collider.setCollisionGroups(BOAT_FLOAT_FILTER);
      } else {
        collider.setCollisionGroups(VEHICLE_FILTER);
      }
      const velocity = body.linvel();
      body.applyImpulse({ x: -velocity.x * 1400 * dt, y: -velocity.y * 500 * dt, z: -velocity.z * 1400 * dt }, true);
      if (input) {
        const nose = pose.nose;
        const thrust = input.forward * 9000 * dt;
        body.applyImpulse({ x: nose.x * thrust, y: 0, z: nose.z * thrust }, true);
        body.applyTorqueImpulse({ x: 0, y: input.strafe * -2600 * dt, z: 0 }, true);
      }
      syncPose(body, group);
    },
    pose() {
      return poseOf(body);
    },
    prompt() {
      return "WASD sail";
    },
    resetUpright() {
      const translation = body.translation();
      const heading = poseOf(body).heading;
      const upright = quaternionFromHeading(heading);
      body.setTranslation({ x: translation.x, y: 0.8, z: translation.z }, true);
      body.setRotation({ x: upright.x, y: upright.y, z: upright.z, w: upright.w }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    },
    dispose() {
      world.removeRigidBody(body);
      group.removeFromParent();
    },
  };
}

function boatMesh(): THREE.Group {
  const group = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 0.7, 6.2),
    new THREE.MeshStandardMaterial({ color: "#f7f7f5", roughness: 0.45 }),
  );
  hull.position.y = 0.1;
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(2.34, 0.16, 6.2),
    new THREE.MeshStandardMaterial({ color: "#0b6ea8" }),
  );
  stripe.position.y = 0.28;
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.9, 2.2),
    new THREE.MeshStandardMaterial({ color: "#f4f7fb", roughness: 0.3 }),
  );
  cabin.position.set(0, 0.75, 0.4);
  hull.castShadow = true;
  group.add(hull, stripe, cabin);
  return group;
}
