import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { CAMERA } from "../config/zurichConfig";
import { clamp } from "../utils/assertNever";

export class CameraRig {
  yaw = 0;
  pitch = 0.28;
  distance: number = CAMERA.footDistance;
  freeLook = false;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly world: RAPIER.World,
  ) {}

  applyLook(dx: number, dy: number, wheel: number, drivePlane: boolean): void {
    this.distance = clamp(this.distance + wheel * 0.8, 3.5, 28);
    if (drivePlane && !this.freeLook) return;
    this.yaw += dx * CAMERA.lookSensitivity;
    this.pitch = clamp(this.pitch - dy * CAMERA.lookSensitivity, CAMERA.minPitch, CAMERA.maxPitch);
  }

  update(
    target: THREE.Vector3,
    mode: "foot" | "car" | "bus" | "train" | "boat" | "plane",
    speed: number,
    nose: THREE.Vector3 | null,
    exclude: RAPIER.RigidBody | null,
  ): void {
    const chase = mode !== "foot";
    const plane = mode === "plane";
    let yaw = this.yaw;
    let pitch = this.pitch;
    let distance: number = chase ? CAMERA.vehicleDistance : this.distance;
    let height: number = chase ? CAMERA.vehicleHeight : CAMERA.footHeight;
    if (plane) {
      distance = CAMERA.planeDistance;
      height = CAMERA.planeHeight;
    }
    if ((plane && !this.freeLook) || (mode === "train" && nose)) {
      if (nose) {
        yaw = Math.atan2(nose.x, -nose.z);
        pitch = plane ? clamp(-nose.y * 0.8 + 0.2, -0.2, 0.6) : 0.25;
      }
    }
    distance += Math.min(8, Math.abs(speed) * (plane ? 0.08 : 0.12));
    const cosPitch = Math.cos(pitch);
    const look = new THREE.Vector3(Math.sin(yaw) * cosPitch, Math.sin(pitch), -Math.cos(yaw) * cosPitch);
    const desired = target.clone().addScaledVector(look, -distance);
    desired.y += height;
    const direction = desired.clone().sub(target);
    const length = direction.length() || 1;
    direction.multiplyScalar(1 / length);
    const hit = this.world.castRay(
      new RAPIER.Ray({ x: target.x, y: target.y, z: target.z }, { x: direction.x, y: direction.y, z: direction.z }),
      length,
      true,
      undefined,
      undefined,
      undefined,
      exclude ?? undefined,
    );
    const toi = hit ? Math.max(0.6, hit.timeOfImpact * 0.85) : length;
    this.camera.position.copy(target).addScaledVector(direction, toi);
    this.camera.position.y = Math.max(this.camera.position.y, target.y - 1);
    this.camera.lookAt(target.x, target.y + 0.8, target.z);
    const fov = 68 + Math.min(16, Math.abs(speed) * (plane ? 0.18 : 0.35));
    if (Math.abs(this.camera.fov - fov) > 0.2) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
