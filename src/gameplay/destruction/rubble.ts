import * as THREE from "three";

/** Hard cap on rock chunks — ring-buffer when full so nukes stay playable. */
export const MAX_RUBBLE_CHUNKS = 900;
const CHUNKS_PER_PILE = 3;

const SHARED_BOX = new THREE.BoxGeometry(1, 1, 1);
const RUBBLE_MAT = new THREE.MeshBasicMaterial({ color: "#5a5348" });

const scratchMatrix = new THREE.Matrix4();
const scratchPos = new THREE.Vector3();
const scratchQuat = new THREE.Quaternion();
const scratchScale = new THREE.Vector3();
const scratchEuler = new THREE.Euler();

/**
 * One InstancedMesh for all macerie in the city.
 * Cheap draw call, no shadows, recycles oldest chunks when over the cap.
 */
export class RubbleField {
  private readonly mesh: THREE.InstancedMesh;
  private count = 0;
  private cursor = 0;

  constructor() {
    this.mesh = new THREE.InstancedMesh(SHARED_BOX, RUBBLE_MAT, MAX_RUBBLE_CHUNKS);
    this.mesh.name = "macerie-field";
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = true;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  addPile(scene: THREE.Scene, x: number, y: number, z: number, scale = 1): void {
    if (this.mesh.parent !== scene) {
      this.mesh.removeFromParent();
      scene.add(this.mesh);
    }
    for (let i = 0; i < CHUNKS_PER_PILE; i += 1) {
      const sx = (0.45 + Math.random() * 0.85) * scale;
      const sy = (0.18 + Math.random() * 0.4) * scale;
      const sz = (0.45 + Math.random() * 0.85) * scale;
      scratchPos.set(
        x + (Math.random() - 0.5) * 2.0 * scale,
        y + sy * 0.5,
        z + (Math.random() - 0.5) * 2.0 * scale,
      );
      scratchEuler.set(Math.random() * 0.5, Math.random() * Math.PI, Math.random() * 0.5);
      scratchQuat.setFromEuler(scratchEuler);
      scratchScale.set(sx, sy, sz);
      scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
      this.mesh.setMatrixAt(this.cursor, scratchMatrix);
      this.cursor = (this.cursor + 1) % MAX_RUBBLE_CHUNKS;
      this.count = Math.min(this.count + 1, MAX_RUBBLE_CHUNKS);
    }
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    // Keep frustum bounds from going stale after huge nukes.
    this.mesh.computeBoundingSphere();
  }
}

let field: RubbleField | null = null;

export function createRubblePile(
  scene: THREE.Scene,
  x: number,
  y: number,
  z: number,
  scale = 1,
): void {
  if (!field) field = new RubbleField();
  field.addPile(scene, x, y, z, scale);
}
