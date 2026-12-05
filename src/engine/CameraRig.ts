import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { CAMERA } from "../config/zurichConfig";
import { clamp } from "../utils/assertNever";

export interface CameraTuning {
  fov: number;
  chaseDistance: number;
  chaseHeight: number;
  mouseSensitivity: number;
  invertY: boolean;
}

export class CameraRig {
  yaw = 0;
  pitch = 0.28;
  distance: number = CAMERA.footDistance;
  freeLook = false;

  private baseFov = 68;
  private chaseDistance: number = CAMERA.vehicleDistance;
  private chaseHeight: number = CAMERA.vehicleHeight;
  private sensitivity = 1;
  private invertY = false;
  private shake = 0;

  // Scratch vectors to avoid per-frame GC allocations.
  private readonly lookVec = new THREE.Vector3();
  private readonly desiredVec = new THREE.Vector3();
  private readonly dirVec = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly world: RAPIER.World,
  ) {}

  applyTuning(tuning: CameraTuning): void {
    this.baseFov = tuning.fov;
    this.chaseDistance = tuning.chaseDistance;
    this.chaseHeight = tuning.chaseHeight;
    this.sensitivity = tuning.mouseSensitivity;
    this.invertY = tuning.invertY;
  }

  applyLook(dx: number, dy: number, wheel: number, drivePlane: boolean): void {
    this.distance = clamp(this.distance + wheel * 0.8, 3.5, 28);
    if (drivePlane && !this.freeLook) return;
    const sens = CAMERA.lookSensitivity * this.sensitivity;
    this.yaw += dx * sens;
    const pitchDelta = this.invertY ? dy * sens : -dy * sens;
    this.pitch = clamp(this.pitch + pitchDelta, CAMERA.minPitch, CAMERA.maxPitch);
  }

  addShake(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  update(
    target: THREE.Vector3,
    mode: "foot" | "car" | "bus" | "train" | "boat" | "plane",
    speed: number,
    nose: THREE.Vector3 | null,
    exclude: RAPIER.RigidBody | null,
    sampleHeight?: (x: number, z: number) => number,
  ): void {
    const chase = mode !== "foot";
    const plane = mode === "plane";
    let yaw = this.yaw;
    let pitch = this.pitch;
    let distance: number = chase ? this.chaseDistance : this.distance;
    let height: number = chase ? this.chaseHeight : CAMERA.footHeight;
    if (plane) {
      distance = Math.max(CAMERA.planeDistance, this.chaseDistance + 5);
      height = Math.max(CAMERA.planeHeight, this.chaseHeight + 1.5);
    }
    if ((plane && !this.freeLook) || (mode === "train" && nose)) {
      if (nose) {
        yaw = Math.atan2(nose.x, -nose.z);
        pitch = plane ? clamp(-nose.y * 0.8 + 0.2, -0.2, 0.6) : 0.25;
      }
    }
    distance += Math.min(8, Math.abs(speed) * (plane ? 0.08 : 0.12));
    const cosPitch = Math.cos(pitch);
    this.lookVec.set(Math.sin(yaw) * cosPitch, Math.sin(pitch), -Math.cos(yaw) * cosPitch);
    this.desiredVec.copy(target).addScaledVector(this.lookVec, -distance);
    this.desiredVec.y += height;
    this.dirVec.copy(this.desiredVec).sub(target);
    const length = this.dirVec.length() || 1;
    this.dirVec.multiplyScalar(1 / length);
    const hit = this.world.castRay(
      new RAPIER.Ray(
        { x: target.x, y: target.y, z: target.z },
        { x: this.dirVec.x, y: this.dirVec.y, z: this.dirVec.z },
      ),
      length,
      true,
      undefined,
      undefined,
      undefined,
      exclude ?? undefined,
    );
    const toi = hit ? Math.max(0.6, hit.timeOfImpact * 0.85) : length;
    this.camera.position.copy(target).addScaledVector(this.dirVec, toi);
    const floorY = sampleHeight ? sampleHeight(this.camera.position.x, this.camera.position.z) + 0.65 : target.y - 1;
    this.camera.position.y = Math.max(this.camera.position.y, floorY, target.y - 0.8);
    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.6;
      this.camera.position.z += (Math.random() - 0.5) * this.shake;
      this.shake *= 0.88;
      if (this.shake < 0.04) this.shake = 0;
    }
    this.camera.lookAt(target.x, target.y + 0.8, target.z);
    const fov = this.baseFov + Math.min(16, Math.abs(speed) * (plane ? 0.18 : 0.35));
    if (Math.abs(this.camera.fov - fov) > 0.2) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
