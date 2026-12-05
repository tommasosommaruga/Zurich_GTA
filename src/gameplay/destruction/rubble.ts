import * as THREE from "three";

const RUBBLE_MAT = new THREE.MeshStandardMaterial({
  color: "#5a5348",
  roughness: 0.95,
  metalness: 0.05,
});

/** Low static rock pile — "macerie" left after a building is flattened. */
export function createRubblePile(
  scene: THREE.Scene,
  x: number,
  y: number,
  z: number,
  scale = 1,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "macerie";
  group.position.set(x, y, z);
  const count = 6 + Math.floor(Math.random() * 6);
  for (let i = 0; i < count; i += 1) {
    const sx = (0.35 + Math.random() * 0.9) * scale;
    const sy = (0.2 + Math.random() * 0.55) * scale;
    const sz = (0.35 + Math.random() * 0.9) * scale;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), RUBBLE_MAT);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.set(
      (Math.random() - 0.5) * 2.2 * scale,
      sy * 0.5,
      (Math.random() - 0.5) * 2.2 * scale,
    );
    mesh.rotation.set(Math.random() * 0.6, Math.random() * Math.PI, Math.random() * 0.6);
    group.add(mesh);
  }
  scene.add(group);
  return group;
}
