import * as THREE from "three";
import type { BlastTier } from "../weapons/types";

const FX: Record<Exclude<BlastTier, "none">, { color: number; scale: number; life: number }> = {
  grenade: { color: 0xff7a2e, scale: 5, life: 0.4 },
  rocket: { color: 0xff9a3c, scale: 12, life: 0.5 },
  bomb_he: { color: 0xffb347, scale: 16, life: 0.55 },
  cluster: { color: 0xffcc66, scale: 10, life: 0.45 },
  nuke: { color: 0xffffff, scale: 90, life: 0.9 },
};

interface LiveFx {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  baseScale: number;
}

const active: LiveFx[] = [];

/** Short-lived expanding fireball so every boom is obvious. */
export function spawnBlastFx(
  scene: THREE.Scene,
  x: number,
  y: number,
  z: number,
  tier: BlastTier,
): void {
  if (tier === "none") return;
  const conf = FX[tier];
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshBasicMaterial({
      color: conf.color,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
  );
  mesh.position.set(x, Math.max(y, 1.2), z);
  mesh.scale.setScalar(conf.scale * 0.25);
  scene.add(mesh);
  active.push({ mesh, life: conf.life, maxLife: conf.life, baseScale: conf.scale });
}

export function tickBlastFx(dt: number): void {
  for (let i = active.length - 1; i >= 0; i -= 1) {
    const fx = active[i];
    if (!fx) continue;
    fx.life -= dt;
    const t = 1 - Math.max(0, fx.life) / fx.maxLife;
    fx.mesh.scale.setScalar(fx.baseScale * (0.25 + t * 1.1));
    const mat = fx.mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = Math.max(0, 0.95 * (1 - t));
    if (fx.life <= 0) {
      fx.mesh.removeFromParent();
      fx.mesh.geometry.dispose();
      mat.dispose();
      active.splice(i, 1);
    }
  }
}
