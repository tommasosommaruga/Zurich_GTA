import * as THREE from "three";
import type { ControlState } from "../../engine/Input";
import { assertNever } from "../../utils/assertNever";
import type { DestructionSystem } from "../destruction/DestructionSystem";
import { blastRadius, weaponById, WEAPON_CATALOG } from "./catalog";
import type { BlastTier, GameMode, WeaponId } from "./types";
import { WeaponWheel } from "./WeaponWheel";

export interface AimPose {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  speedX: number;
  speedY: number;
  speedZ: number;
  inPlane: boolean;
}

export function bombReleaseVelocity(
  planeVel: { x: number; y: number; z: number },
  dropBias = 0.15,
): { x: number; y: number; z: number } {
  return { x: planeVel.x, y: planeVel.y - dropBias, z: planeVel.z };
}

interface LiveShot {
  mesh: THREE.Object3D;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  /** Seconds until forced detonation. null = no fuse (bullets / stickies). */
  fuse: number | null;
  blast: BlastTier;
  sticky: boolean;
  armed: boolean;
  cluster: boolean;
}

const BULLET_MAT = new THREE.MeshBasicMaterial({ color: "#ffe08a" });
const BOMB_MAT = new THREE.MeshStandardMaterial({ color: "#2c2c2c", metalness: 0.4, roughness: 0.45 });
const NUKE_MAT = new THREE.MeshStandardMaterial({ color: "#c9a227", metalness: 0.55, roughness: 0.35 });

export class WeaponSystem {
  readonly mode: GameMode = "arcade";
  private current: WeaponId = "fists";
  private cooldown = 0;
  private wantedDelta = 0;
  private readonly shots: LiveShot[] = [];
  private readonly wheel: WeaponWheel;
  private wasWheel = false;
  private readonly flash: HTMLElement;

  constructor(
    parent: HTMLElement,
    private readonly scene: THREE.Scene,
    private readonly destruction: DestructionSystem,
  ) {
    this.wheel = new WeaponWheel(parent);
    this.flash = document.createElement("div");
    this.flash.id = "nuke-flash";
    parent.appendChild(this.flash);
    void this.mode;
  }

  currentWeapon(): WeaponId {
    return this.current;
  }

  currentLabel(): string {
    return weaponById(this.current).label;
  }

  select(id: WeaponId): void {
    this.current = id;
    this.wheel.setCurrent(id);
  }

  consumeWanted(): number {
    const value = this.wantedDelta;
    this.wantedDelta = 0;
    return value;
  }

  update(
    dt: number,
    control: ControlState,
    aim: AimPose,
    onMelee: () => void,
    groundAt: (x: number, z: number) => number = () => 0,
  ): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.destruction.tick(dt);
    const flashLeft = this.destruction.flashRemaining();
    this.flash.style.opacity = flashLeft > 0 ? String(Math.min(1, flashLeft * 2)) : "0";

    if (control.weaponWheel) {
      if (!this.wasWheel) {
        this.wheel.setOpen(true);
        this.wheel.setCurrent(this.current);
      }
      this.wheel.steer(control.lookDx, control.lookDy);
      this.wasWheel = true;
      this.advanceShots(dt, groundAt);
      return;
    }
    if (this.wasWheel) {
      this.select(this.wheel.hoveredId());
      this.wheel.setOpen(false);
      this.wasWheel = false;
    }

    const def = weaponById(this.current);
    if (control.altFire && this.current === "sticky") {
      this.detonateStickies();
    }

    if (control.fire && this.cooldown <= 0) {
      this.cooldown = def.fireInterval;
      switch (def.delivery) {
        case "melee":
          onMelee();
          break;
        case "hitscan":
          this.fireHitscan(aim, def.pellets, def.spreadDeg);
          this.wantedDelta += 1;
          break;
        case "projectile":
          this.spawnShot(aim, def.muzzleSpeed, def.blast, false, false);
          this.wantedDelta += 1;
          break;
        case "thrown":
          this.spawnShot(aim, def.muzzleSpeed, def.blast, this.current === "sticky", false);
          this.wantedDelta += 1;
          break;
        case "bomb":
          this.dropBomb(aim, def.muzzleSpeed, def.blast, this.current === "bomb_cluster");
          this.wantedDelta += def.blast === "nuke" ? 3 : 1;
          break;
        default:
          assertNever(def.delivery);
      }
    }

    this.advanceShots(dt, groundAt);
  }

  private fireHitscan(aim: AimPose, pellets: number, spreadDeg: number): void {
    for (let i = 0; i < pellets; i += 1) {
      const spread = (spreadDeg * Math.PI) / 180;
      const ox = (Math.random() - 0.5) * spread;
      const oy = (Math.random() - 0.5) * spread;
      const dir = new THREE.Vector3(aim.dirX, aim.dirY, aim.dirZ).normalize();
      const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
      if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
      right.normalize();
      const up = new THREE.Vector3().crossVectors(right, dir).normalize();
      dir.addScaledVector(right, ox).addScaledVector(up, oy).normalize();
      const tracer = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), BULLET_MAT);
      tracer.position.set(aim.x, aim.y, aim.z);
      this.scene.add(tracer);
      this.shots.push({
        mesh: tracer,
        vx: dir.x * 420,
        vy: dir.y * 420,
        vz: dir.z * 420,
        life: 0.45,
        fuse: null,
        blast: "none",
        sticky: false,
        armed: false,
        cluster: false,
      });
    }
  }

  private dropBomb(aim: AimPose, speed: number, blast: BlastTier, cluster: boolean): void {
    const origin = aim.inPlane
      ? { x: aim.x, y: aim.y - 1.2, z: aim.z }
      : { x: aim.x + aim.dirX, y: aim.y + aim.dirY * 0.4, z: aim.z + aim.dirZ };
    const inherited = bombReleaseVelocity(
      { x: aim.speedX, y: aim.speedY, z: aim.speedZ },
      aim.inPlane ? 0.15 : 0,
    );
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(blast === "nuke" ? 0.45 : 0.22, blast === "nuke" ? 0.35 : 0.18, blast === "nuke" ? 1.4 : 0.7, 8),
      blast === "nuke" ? NUKE_MAT : BOMB_MAT,
    );
    mesh.position.set(origin.x, origin.y, origin.z);
    this.scene.add(mesh);
    const throwBoost = aim.inPlane ? 0 : speed;
    this.shots.push({
      mesh,
      vx: inherited.x + aim.dirX * throwBoost,
      vy: inherited.y + (aim.inPlane ? -2 : aim.dirY * throwBoost + 4),
      vz: inherited.z + aim.dirZ * throwBoost,
      life: 20,
      fuse: blast === "nuke" ? 8 : 6,
      blast,
      sticky: false,
      armed: false,
      cluster,
    });
  }

  private spawnShot(
    aim: AimPose,
    speed: number,
    blast: BlastTier,
    sticky: boolean,
    cluster: boolean,
  ): void {
    const mesh = new THREE.Mesh(
      sticky
        ? new THREE.SphereGeometry(0.18, 8, 8)
        : new THREE.SphereGeometry(0.16, 8, 8),
      BOMB_MAT,
    );
    // Spawn clear of the player so ground checks do not instant-detonate.
    mesh.position.set(
      aim.x + aim.dirX * 1.1,
      aim.y + Math.max(0.4, aim.dirY) * 0.5 + 0.35,
      aim.z + aim.dirZ * 1.1,
    );
    this.scene.add(mesh);
    this.shots.push({
      mesh,
      vx: aim.dirX * speed + aim.speedX * 0.2,
      vy: aim.dirY * speed + 6 + aim.speedY * 0.2,
      vz: aim.dirZ * speed + aim.speedZ * 0.2,
      life: sticky ? 20 : 8,
      // Grenades cook off in air; rockets wait for impact.
      fuse: sticky ? null : blast === "grenade" ? 2.2 : null,
      blast,
      sticky,
      armed: sticky,
      cluster,
    });
  }

  private detonateStickies(): void {
    for (let i = this.shots.length - 1; i >= 0; i -= 1) {
      const shot = this.shots[i];
      if (!shot?.sticky || !shot.armed) continue;
      this.explode(shot);
      this.shots.splice(i, 1);
    }
  }

  private advanceShots(dt: number, groundAt: (x: number, z: number) => number): void {
    const gravity = 22;
    for (let i = this.shots.length - 1; i >= 0; i -= 1) {
      const shot = this.shots[i];
      if (!shot) continue;
      shot.life -= dt;
      let fuseDone = false;
      if (shot.fuse !== null) {
        shot.fuse -= dt;
        if (shot.fuse <= 0) {
          shot.fuse = 0;
          fuseDone = true;
        }
      }
      const stuck = shot.sticky && shot.vx === 0 && shot.vy === 0 && shot.vz === 0;
      if (!stuck) {
        shot.vy -= gravity * dt;
        shot.mesh.position.x += shot.vx * dt;
        shot.mesh.position.y += shot.vy * dt;
        shot.mesh.position.z += shot.vz * dt;
      }
      const floor = groundAt(shot.mesh.position.x, shot.mesh.position.z) + 0.35;
      const grounded = shot.mesh.position.y <= floor;
      if (shot.sticky && grounded) {
        shot.vx = 0;
        shot.vy = 0;
        shot.vz = 0;
        shot.mesh.position.y = floor;
        continue;
      }
      const impact = grounded || shot.life <= 0 || fuseDone;
      if (impact && shot.blast !== "none") {
        if (grounded) shot.mesh.position.y = floor;
        this.explode(shot);
        this.shots.splice(i, 1);
      } else if (impact || shot.life <= 0) {
        shot.mesh.removeFromParent();
        this.shots.splice(i, 1);
      }
    }
  }

  private explode(shot: LiveShot): void {
    const { x, y, z } = shot.mesh.position;
    shot.mesh.removeFromParent();
    if (shot.cluster) {
      const sub = blastRadius("cluster");
      void sub;
      for (let k = 0; k < 5; k += 1) {
        const ang = (k / 5) * Math.PI * 2;
        this.destruction.applyBlast(
          x + Math.cos(ang) * 10,
          y,
          z + Math.sin(ang) * 10,
          "cluster",
          this.scene,
        );
      }
      return;
    }
    this.destruction.applyBlast(x, y, z, shot.blast, this.scene);
  }
}

export { WEAPON_CATALOG };
