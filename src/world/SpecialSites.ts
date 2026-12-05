import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { ORIGIN, PLAYABLE_HALF_EXTENT_M, RUNWAYS } from "../config/zurichConfig";
import { GROUP_TERRAIN, interaction } from "../physics/groups";
import { project } from "./geo/projection";

interface Strip {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  y: number;
  halfWidth: number;
}

/**
 * Zurich Airport runways and a low-detail approach corridor north of the baked city.
 * Thresholds are the published LSZH coordinates, not a guessed layout.
 */
export class SpecialSites {
  readonly group = new THREE.Group();
  private readonly strips: Strip[] = [];

  constructor(private readonly world: RAPIER.World) {
    this.addCorridor();
    for (const runway of RUNWAYS) this.addRunway(runway);
    this.addPier();
  }

  sampleHeight(x: number, z: number): number | null {
    let best: number | null = null;
    for (const strip of this.strips) {
      const height = this.onStrip(x, z, strip);
      if (height !== null) best = best === null ? height : Math.max(best, height);
    }
    return best;
  }

  runwaySpawn(): { x: number; z: number; y: number; heading: number } {
    const runway = RUNWAYS[0];
    const a = project(runway.a.lat, runway.a.lon);
    const b = project(runway.b.lat, runway.b.lon);
    const y = (runway.a.elevMsl + runway.b.elevMsl) / 2 - ORIGIN.lakeElevationM;
    return {
      x: (a.x + b.x) / 2,
      z: (a.z + b.z) / 2,
      y: y + 2,
      heading: Math.atan2(b.x - a.x, -(b.z - a.z)),
    };
  }

  private addRunway(runway: (typeof RUNWAYS)[number]): void {
    const a = project(runway.a.lat, runway.a.lon);
    const b = project(runway.b.lat, runway.b.lon);
    const y = (runway.a.elevMsl + runway.b.elevMsl) / 2 - ORIGIN.lakeElevationM;
    this.addStrip(a.x, a.z, b.x, b.z, y, runway.width / 2, "#c5c8cc", `${runway.name}`);
  }

  private addCorridor(): void {
    const end = project(RUNWAYS[0].a.lat, RUNWAYS[0].a.lon);
    const startZ = -PLAYABLE_HALF_EXTENT_M;
    const segments = 8;
    for (let i = 0; i < segments; i += 1) {
      const t0 = i / segments;
      const t1 = (i + 1) / segments;
      const y0 = 3.2 + (18 - 3.2) * t0;
      const y1 = 3.2 + (18 - 3.2) * t1;
      const z0 = startZ + (end.z - startZ) * t0;
      const z1 = startZ + (end.z - startZ) * t1;
      this.addStrip(0, z0, 0, z1, (y0 + y1) / 2, 220, i % 2 === 0 ? "#6d8a52" : "#62824c", "approach");
    }
  }

  private addPier(): void {
    const shore = project(47.3671, 8.5411);
    this.addStrip(shore.x, shore.z, shore.x + 8, shore.z + 36, 1.2, 4, "#d7d1c6", "pier");
  }

  private addStrip(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    y: number,
    halfWidth: number,
    color: string,
    name: string,
  ): void {
    const dx = bx - ax;
    const dz = bz - az;
    const length = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(halfWidth * 2, 0.6, length),
      new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
    );
    mesh.position.set((ax + bx) / 2, y, (az + bz) / 2);
    mesh.rotation.y = yaw;
    mesh.receiveShadow = true;
    mesh.name = name;
    this.group.add(mesh);
    const half = yaw * 0.5;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation((ax + bx) / 2, y, (az + bz) / 2).setRotation({
        x: 0,
        y: Math.sin(half),
        z: 0,
        w: Math.cos(half),
      }),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(halfWidth, 0.3, length / 2)
        .setFriction(1.2)
        .setCollisionGroups(interaction(GROUP_TERRAIN, 0xffff)),
      body,
    );
    this.strips.push({ ax, az, bx, bz, y: y + 0.3, halfWidth });
  }

  private onStrip(x: number, z: number, strip: Strip): number | null {
    const dx = strip.bx - strip.ax;
    const dz = strip.bz - strip.az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1) return null;
    const t = ((x - strip.ax) * dx + (z - strip.az) * dz) / len2;
    if (t < 0 || t > 1) return null;
    const cross = Math.abs((x - strip.ax) * dz - (z - strip.az) * dx) / Math.sqrt(len2);
    if (cross > strip.halfWidth) return null;
    return strip.y;
  }
}
