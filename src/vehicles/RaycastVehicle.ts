import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { createVehicleChassisMesh, type PoliceLightbar } from "../assets/ModelLibrary";
import { CHASSIS_FILTER, VEHICLE_WHEEL_FILTER } from "../physics/groups";
import { headingFromTangent, quaternionFromHeading } from "./spline";
import { rayReach, rideHeight, SUSPENSION_GRAVITY, type SuspensionGeometry } from "./suspension";
import type { VehicleHandle, VehiclePose } from "./types";

interface WheelSpec {
  x: number;
  z: number;
  radius: number;
  steer: boolean;
  drive: boolean;
}

export interface RaycastSpec {
  id: string;
  kind: "car" | "bus";
  half: { x: number; y: number; z: number };
  mass: number;
  color: string;
  accent: string;
  wheels: WheelSpec[];
  engineForce: number;
  brakeForce: number;
  maxSteer: number;
  restLength: number;
  /** Chassis-space Y of the suspension mount. Negative hangs the wheel below the body. */
  hardpointY: number;
  stiffness: number;
  travel: number;
  compression: number;
  relaxation: number;
  frictionSlip: number;
  sideFriction: number;
  isPolice?: boolean;
}

export function suspensionOf(spec: RaycastSpec): SuspensionGeometry {
  const radius = spec.wheels[0]?.radius ?? 0.3;
  return {
    hardpointY: spec.hardpointY,
    restLength: spec.restLength,
    radius,
    stiffness: spec.stiffness,
    wheelCount: spec.wheels.length,
  };
}

/** Nose is local -Z. Rapier's forward axis is +Z, so engine force is negated. */
const ENGINE_SIGN = -1;

export function createRaycastVehicle(
  world: RAPIER.World,
  scene: THREE.Scene,
  spec: RaycastSpec,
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
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setLinearDamping(0.18)
      .setAngularDamping(0.55),
  );
  const volume = 8 * spec.half.x * spec.half.y * spec.half.z;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(spec.half.x, spec.half.y, spec.half.z)
      .setDensity(spec.mass / volume)
      .setFriction(0.4)
      .setCollisionGroups(CHASSIS_FILTER),
    body,
  );
  const vehicle = world.createVehicleController(body);
  vehicle.indexUpAxis = 1;
  vehicle.setIndexForwardAxis = 2;
  const group = new THREE.Group();
  const builtChassis = createVehicleChassisMesh({
    half: spec.half,
    color: spec.color,
    accent: spec.accent,
    kind: spec.kind,
    plate: spec.isPolice ? "ZH 117" : spec.kind === "bus" ? "ZH VBZ" : "ZH 420",
    isPolice: spec.isPolice,
  });
  group.add(builtChassis.group);
  const lightbar: PoliceLightbar | undefined = builtChassis.lightbar;
  const wheelPivots: THREE.Group[] = [];
  const wheelSpins: THREE.Group[] = [];
  const direction = new RAPIER.Vector3(0, -1, 0);
  const axle = new RAPIER.Vector3(-1, 0, 0);
  const tireMat = new THREE.MeshStandardMaterial({ color: "#191c20", roughness: 0.78 });
  const rimMat = new THREE.MeshStandardMaterial({ color: "#c2c9d1", roughness: 0.32, metalness: 0.55 });
  spec.wheels.forEach((wheel, index) => {
    vehicle.addWheel(
      new RAPIER.Vector3(wheel.x, spec.hardpointY, wheel.z),
      direction,
      axle,
      spec.restLength,
      wheel.radius,
    );
    vehicle.setWheelSuspensionStiffness(index, spec.stiffness);
    vehicle.setWheelSuspensionCompression(index, spec.compression);
    vehicle.setWheelSuspensionRelaxation(index, spec.relaxation);
    vehicle.setWheelMaxSuspensionTravel(index, spec.travel);
    // Stay above the spring force so the clamp does not flatten the ride height.
    vehicle.setWheelMaxSuspensionForce(index, spec.mass * SUSPENSION_GRAVITY * 4);
    vehicle.setWheelFrictionSlip(index, spec.frictionSlip);
    vehicle.setWheelSideFrictionStiffness(index, spec.sideFriction);
    const pivot = new THREE.Group();
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(wheel.radius, wheel.radius, 0.25, 14),
      tireMat,
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(wheel.radius * 0.58, wheel.radius * 0.58, 0.27, 10),
      rimMat,
    );
    rim.rotation.z = Math.PI / 2;
    spin.add(tire, rim);
    pivot.add(spin);
    group.add(pivot);
    wheelPivots.push(pivot);
    wheelSpins.push(spin);
  });
  scene.add(group);
  let steer = 0;

  const handle: VehicleHandle = {
    id: spec.id,
    kind: spec.kind,
    group,
    body,
    enter() {
      body.wakeUp();
    },
    exitPoint() {
      const pose = handle.pose();
      const side = pose.nose.clone().cross(new THREE.Vector3(0, 1, 0)).normalize();
      const door = spec.half.x + 1.3;
      return { x: pose.x + side.x * door, y: pose.y, z: pose.z + side.z * door };
    },
    update(dt, input, ctx) {
      const tuning = ctx.tuning;
      const accelMult = tuning?.accelMult ?? 1;
      const gripMult = tuning?.gripMult ?? 1;
      const steerMult = tuning?.steerMult ?? 1;
      const topSpeedMult = tuning?.topSpeedMult ?? 1;
      const arcade = tuning?.arcade ?? true;
      const maxSpeed = (spec.kind === "bus" ? 24 : 38) * topSpeedMult;
      const currentSpeed = Math.abs(poseOf(body).speed);
      const rawThrottle = input?.forward ?? 0;
      const throttle = currentSpeed >= maxSpeed && rawThrottle > 0 ? 0 : rawThrottle;
      const targetSteer = (input?.strafe ?? 0) * spec.maxSteer * steerMult;
      steer = THREE.MathUtils.damp(steer, targetSteer, arcade ? 10 : 6, dt);
      const coasting = throttle === 0 ? spec.brakeForce * (arcade ? 0.2 : 0.1) : 0;
      const braking = input ? (input.jump ? spec.brakeForce : coasting) : spec.brakeForce;
      const handbrake = Boolean(input?.jump);
      const baseGrip = spec.frictionSlip * gripMult * (arcade ? 1.15 : 0.9);
      const engine = spec.engineForce * accelMult;
      spec.wheels.forEach((wheel, index) => {
        vehicle.setWheelSteering(index, wheel.steer ? steer : 0);
        vehicle.setWheelEngineForce(index, wheel.drive ? throttle * engine * ENGINE_SIGN : 0);
        vehicle.setWheelBrake(index, wheel.drive && handbrake ? spec.brakeForce : braking);
        vehicle.setWheelFrictionSlip(index, handbrake && wheel.drive ? 0.45 : baseGrip);
      });
      vehicle.updateVehicle(dt, undefined, VEHICLE_WHEEL_FILTER);
      if (lightbar) {
        const flash = Math.sin(performance.now() / 80) > 0;
        lightbar.red.emissiveIntensity = flash ? 3.2 : 0.15;
        lightbar.blue.emissiveIntensity = flash ? 0.15 : 3.2;
      }
      let planted = 0;
      spec.wheels.forEach((_, index) => {
        if (vehicle.wheelIsInContact(index)) planted += 1;
      });
      handle.wheelContacts = planted;
      // The ray is only restLength + radius long. Once the belly is under the
      // sampled road the cast starts inside the heightfield and never hits again.
      const translation = body.translation();
      const ground = ctx.sampleHeight(translation.x, translation.z);
      const ride = rideHeight(suspensionOf(spec));
      const belly = translation.y - spec.half.y;
      const dropped = planted < 2 && translation.y < ground + ride - 0.45;
      if (dropped || belly < ground - 0.15) {
        const velocity = body.linvel();
        // ride + 0.12 is past a car's wheel ray, so a rescued car never touches down again.
        const reach = rayReach(suspensionOf(spec));
        const lifted = Math.min(ground + ride + 0.12, ground + reach - 0.05);
        body.setTranslation({ x: translation.x, y: lifted, z: translation.z }, true);
        body.setLinvel({ x: velocity.x, y: 0, z: velocity.z }, true);
      }
      syncPose(body, group);
      spec.wheels.forEach((wheel, index) => {
        const pivot = wheelPivots[index];
        const spin = wheelSpins[index];
        if (!pivot || !spin) return;
        const length = vehicle.wheelSuspensionLength(index) ?? spec.restLength;
        pivot.position.set(wheel.x, spec.hardpointY - length, wheel.z);
        pivot.rotation.y = vehicle.wheelSteering(index) ?? 0;
        spin.rotation.x = vehicle.wheelRotation(index) ?? 0;
      });
    },
    pose() {
      return poseOf(body);
    },
    prompt(ctx) {
      if (spec.kind === "bus") {
        const pose = handle.pose();
        return Math.abs(pose.speed) < 1.4
          ? ctx.nearBusStop(pose.x, pose.z) ? "E  doors at VBZ stop" : "E  doors"
          : "F  exit   Space  brake";
      }
      return "WASD drive   Space  handbrake   R  horn";
    },
    resetUpright() {
      const translation = body.translation();
      const heading = handle.pose().heading;
      const upright = quaternionFromHeading(heading);
      body.setTranslation({ x: translation.x, y: translation.y + 1.4, z: translation.z }, true);
      body.setRotation({ x: upright.x, y: upright.y, z: upright.z, w: upright.w }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    },
    dispose() {
      vehicle.free();
      world.removeRigidBody(body);
      group.removeFromParent();
    },
  };
  syncPose(body, group);
  return handle;
}

export function syncPose(body: RAPIER.RigidBody, group: THREE.Group): void {
  const translation = body.translation();
  const rotation = body.rotation();
  group.position.set(translation.x, translation.y, translation.z);
  group.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
}

export function poseOf(body: RAPIER.RigidBody): VehiclePose {
  const translation = body.translation();
  const rotation = body.rotation();
  const quaternion = new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w);
  const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(quaternion);
  const velocity = body.linvel();
  const speed = velocity.x * nose.x + velocity.y * nose.y + velocity.z * nose.z;
  return {
    x: translation.x,
    y: translation.y,
    z: translation.z,
    heading: headingFromTangent(nose),
    speed,
    nose,
  };
}

export function uprightness(body: RAPIER.RigidBody): number {
  const rotation = body.rotation();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w));
  return up.y;
}

