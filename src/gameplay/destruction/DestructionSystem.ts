import * as THREE from "three";
import { blastRadius } from "../weapons/catalog";
import type { BlastTier } from "../weapons/types";
import { spawnBlastFx, tickBlastFx } from "./blastFx";
import { createRubblePile } from "./rubble";

export interface DestructibleBuilding {
  id: string;
  x: number;
  y: number;
  z: number;
  remove: () => void;
}

export function inBlastRadius(
  cx: number,
  cz: number,
  x: number,
  z: number,
  radius: number,
): boolean {
  const dx = x - cx;
  const dz = z - cz;
  return dx * dx + dz * dz <= radius * radius;
}

function flattens(tier: BlastTier): boolean {
  return tier === "rocket" || tier === "bomb_he" || tier === "cluster" || tier === "nuke";
}

export class DestructionSystem {
  private readonly destroyed = new Set<string>();
  private readonly buildings: DestructibleBuilding[] = [];
  private flashUntil = 0;
  private shake = 0;
  /** Reveal baked city / hide live tiles so rubble is visible. */
  onRevealDestructibles: (() => void) | null = null;
  private revealed = false;

  registerBuilding(entry: DestructibleBuilding): void {
    if (this.destroyed.has(entry.id)) {
      entry.remove();
      return;
    }
    this.buildings.push(entry);
  }

  unregisterChunk(prefix: string): void {
    for (let i = this.buildings.length - 1; i >= 0; i -= 1) {
      const building = this.buildings[i];
      if (!building || !building.id.startsWith(prefix)) continue;
      this.buildings.splice(i, 1);
    }
  }

  isDestroyed(id: string): boolean {
    return this.destroyed.has(id);
  }

  buildingCount(): number {
    return this.buildings.length;
  }

  tickFlash(dt: number): void {
    if (this.flashUntil <= 0) return;
    this.flashUntil = Math.max(0, this.flashUntil - dt);
  }

  tick(dt: number): void {
    this.tickFlash(dt);
    tickBlastFx(dt);
  }

  /** Seconds of white flash remaining (nuke). */
  flashRemaining(): number {
    return this.flashUntil;
  }

  consumeShake(): number {
    const value = this.shake;
    this.shake *= 0.85;
    if (this.shake < 0.05) this.shake = 0;
    return value;
  }

  applyBlast(
    cx: number,
    cy: number,
    cz: number,
    tier: BlastTier,
    scene: THREE.Scene,
  ): number {
    if (tier === "none") return 0;
    spawnBlastFx(scene, cx, cy, cz, tier);

    if (!flattens(tier)) {
      this.shake = Math.max(this.shake, 0.35);
      return 0;
    }

    if (!this.revealed) {
      this.revealed = true;
      this.onRevealDestructibles?.();
    }

    const radius = blastRadius(tier);
    if (radius <= 0) return 0;
    let count = 0;
    // Keep piles compact — cost is capped by the shared instanced rubble field.
    const rubbleScale = tier === "nuke" ? 1.8 : tier === "cluster" ? 1.0 : 1.25;
    for (let i = this.buildings.length - 1; i >= 0; i -= 1) {
      const building = this.buildings[i];
      if (!building) continue;
      if (!inBlastRadius(cx, cz, building.x, building.z, radius)) continue;
      building.remove();
      createRubblePile(scene, building.x, building.y, building.z, rubbleScale);
      this.destroyed.add(building.id);
      this.buildings.splice(i, 1);
      count += 1;
    }
    if (tier === "nuke") {
      this.flashUntil = 0.7;
      this.shake = 4.5;
    } else if (count > 0) {
      this.shake = Math.max(this.shake, 1.1);
    } else {
      this.shake = Math.max(this.shake, 0.5);
    }
    void cy;
    return count;
  }
}
