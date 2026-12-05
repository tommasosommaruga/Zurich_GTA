import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { CHASSIS_FILTER, PLANE_HOP_FILTER } from "../physics/groups";
import {
  flightImpulse,
  PLANE_DENSITY,
  PLANE_HALF,
  planeInertia,
  planeMass,
  type FlightSample,
} from "./flight";
import { poseOf, syncPose } from "./RaycastVehicle";
import { quaternionFromHeading } from "./spline";
import type { VehicleHandle } from "./types";

export function createPlane(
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
      .setLinearDamping(0.02)
      .setAngularDamping(0.35)
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setGravityScale(1),
  );
  // The fuselage ignores the street. Gear height is scripted so the body
  // does not fight the heightfield and refuse to rotate for takeoff.
  const collider = world.createCollider(
    RAPIER.ColliderDesc.cuboid(PLANE_HALF.x, PLANE_HALF.y, PLANE_HALF.z)
      .setDensity(PLANE_DENSITY)
      .setFriction(0.35)
      .setCollisionGroups(CHASSIS_FILTER),
    body,
  );
  const mass = body.mass() || planeMass();
  const principal = body.principalInertia();
  const solved = planeInertia(mass);
  const inertiaPitch = principal.x > 0 ? principal.x : solved.pitch;
  const inertiaYaw = principal.y > 0 ? principal.y : solved.yaw;
  const inertiaRoll = principal.z > 0 ? principal.z : solved.roll;
  const group = planeMesh();
  const prop = group.getObjectByName("prop");
  scene.add(group);
  let gearDown = true;
  const home = quaternionFromHeading(heading);
  const restoreHome = () => {
    gearDown = true;
    body.setTranslation({ x, y, z }, true);
    body.setRotation({ x: home.x, y: home.y, z: home.z, w: home.w }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    body.wakeUp();
    syncPose(body, group);
  };
  const nose = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const side = new THREE.Vector3();
  const drive = new THREE.Vector3();
  const localAng = new THREE.Vector3();
  const inverse = new THREE.Quaternion();
  const plane: VehicleHandle = {
    id: `plane-${index}`,
    kind: "plane",
    group,
    body,
    enter() {
      body.wakeUp();
    },
    exitPoint() {
      const pose = poseOf(body);
      return { x: pose.x + 2.5, y: pose.y, z: pose.z };
    },
    update(dt, input, ctx) {
      if (input?.gear) gearDown = !gearDown;
      const wheels = group.getObjectByName("gear");
      if (wheels) wheels.visible = gearDown;
      const rotation = body.rotation();
      const quaternion = group.quaternion;
      quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      nose.set(0, 0, -1).applyQuaternion(quaternion);
      right.set(1, 0, 0).applyQuaternion(quaternion);
      up.set(0, 1, 0).applyQuaternion(quaternion);
      const translation = body.translation();
      const velocity = body.linvel();
      const ang = body.angvel();
      inverse.copy(quaternion).invert();
      localAng.set(ang.x, ang.y, ang.z).applyQuaternion(inverse);
      const water = ctx.waterAt(translation.x, translation.z);
      const ground = ctx.sampleHeight(translation.x, translation.z);
      const skimming = water !== null && translation.y < 3;
      const surface = skimming ? Math.max(ground, 0) : ground;
      // The fuselage does not collide with the street. Once the body is under it, bring it back.
      const underMap = !Number.isFinite(translation.y)
        || translation.y < -8
        || translation.y < surface - 1.2;
      if (underMap) {
        plane.recovered = true;
        restoreHome();
        return;
      }
      plane.recovered = false;
      const hopping = input !== null && input.forward > 0 && gearDown && translation.y - surface < 18;
      collider.setCollisionGroups(hopping ? PLANE_HOP_FILTER : CHASSIS_FILTER);
      const forwardSpeed = velocity.x * nose.x + velocity.y * nose.y + velocity.z * nose.z;
      side.set(right.x, 0, right.z);
      if (side.lengthSq() > 1e-6) side.normalize();
      const sample: FlightSample = {
        mass: body.mass() || mass,
        inertiaPitch,
        inertiaYaw,
        inertiaRoll,
        forwardSpeed,
        speed: Math.hypot(velocity.x, velocity.y, velocity.z),
        verticalSpeed: velocity.y,
        lateralSpeed: velocity.x * side.x + velocity.z * side.z,
        clearance: translation.y - surface,
        noseY: nose.y,
        rightY: right.y,
        pitchRate: localAng.x,
        yawRate: localAng.y,
        rollRate: localAng.z,
        gearDown,
        onWater: skimming,
        piloted: input !== null,
        dt,
        throttle: input?.forward ?? 0,
        rudder: input?.strafe ?? 0,
        keyPitch: input?.pitch ?? 0,
        keyRoll: input?.roll ?? 0,
        lookDx: input?.lookDx ?? 0,
        lookDy: input?.lookDy ?? 0,
      };
      const step = flightImpulse(sample);
      if (step.airborne) drive.copy(nose);
      else drive.set(nose.x, 0, nose.z);
      if (drive.lengthSq() > 1e-6) drive.normalize();
      const slip = sample.lateralSpeed * step.grip;
      const verticalDrag = velocity.y * step.drag * 0.35;
      body.applyImpulse({
        x: drive.x * step.thrust + up.x * step.lift - velocity.x * step.drag - side.x * slip,
        y: drive.y * step.thrust + up.y * step.lift - verticalDrag + step.gear + step.water,
        z: drive.z * step.thrust + up.z * step.lift - velocity.z * step.drag - side.z * slip,
      }, true);
      // Roll is about local +Z. The nose is local -Z, so the roll axis is -nose.
      body.applyTorqueImpulse({
        x: right.x * step.pitch + up.x * step.yaw - nose.x * step.roll,
        y: right.y * step.pitch + up.y * step.yaw - nose.y * step.roll,
        z: right.z * step.pitch + up.z * step.yaw - nose.z * step.roll,
      }, true);
      if (prop) prop.rotation.z += (input ? 0.6 + Math.max(0, input.forward) : 0.15) * dt * 36;
      syncPose(body, group);
    },
    pose() {
      return poseOf(body);
    },
    bombBay() {
      const translation = body.translation();
      const velocity = body.linvel();
      const rotation = body.rotation();
      const quaternion = new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w);
      const down = new THREE.Vector3(0, -1, 0).applyQuaternion(quaternion);
      return {
        x: translation.x + down.x * 1.2,
        y: translation.y + down.y * 1.2,
        z: translation.z + down.z * 1.2,
        vx: velocity.x,
        vy: velocity.y,
        vz: velocity.z,
      };
    },
    prompt() {
      return gearDown
        ? "W thrust  S brake  A/D steer  mouse or arrows fly  G raise gear  LMB bombs"
        : "W thrust  mouse or arrows fly  G lower gear  LMB bombs";
    },
    resetUpright() {
      const translation = body.translation();
      const heading = poseOf(body).heading;
      const upright = quaternionFromHeading(heading);
      body.setTranslation({ x: translation.x, y: translation.y + 2, z: translation.z }, true);
      body.setRotation({ x: upright.x, y: upright.y, z: upright.z, w: upright.w }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    },
    dispose() {
      world.removeRigidBody(body);
      group.removeFromParent();
    },
  };
  return plane;
}

function planeMesh(): THREE.Group {
  const group = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: "#f4f7fb", roughness: 0.4, metalness: 0.1 });
  const red = new THREE.MeshStandardMaterial({ color: "#c0392b" });
  const fuselage = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 5.6), white);
  fuselage.castShadow = true;
  const wing = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.12, 1.1), white);
  wing.position.set(0, 0.15, -0.2);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.7), white);
  tail.position.set(0, 0.2, 2.3);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 0.8), red);
  fin.position.set(0, 0.7, 2.3);
  const floatL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 2.4), white);
  floatL.position.set(-0.7, -0.7, 0.2);
  const floatR = floatL.clone();
  floatR.position.x = 0.7;
  const gear = new THREE.Group();
  gear.name = "gear";
  const wheelMat = new THREE.MeshStandardMaterial({ color: "#222" });
  for (const side of [-0.5, 0.5]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 10), wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side, -0.85, -0.4);
    gear.add(wheel);
  }
  const prop = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.08), red);
  prop.name = "prop";
  prop.position.set(0, 0, -2.9);
  group.add(fuselage, wing, tail, fin, floatL, floatR, gear, prop);
  return group;
}
