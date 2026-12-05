import * as THREE from "three";
import type { StreetStand } from "./paradeplatz";

const MARKER_RADIUS_M = 5;
const REWARD_CHF = 250;
const PASS_PAUSE_S = 2.4;

export interface MissionTick {
  cash: number;
  banner: string;
  prompt: string;
}

export function nextCheckpoint(index: number, total: number): { done: boolean; index: number } {
  const next = index + 1;
  if (next >= total) return { done: true, index: 0 };
  return { done: false, index: next };
}

export class MissionSystem {
  private readonly marker: THREE.Mesh;
  private readonly points: StreetStand[];
  private index = 0;
  private running = false;
  private pause = 0;

  constructor(scene: THREE.Scene, points: StreetStand[]) {
    this.points = points;
    const marker = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.6, 4.2, 18, 1, true),
      new THREE.MeshBasicMaterial({
        color: "#ffe14a",
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      }),
    );
    marker.visible = points.length > 0;
    scene.add(marker);
    this.marker = marker;
  }

  label(): string {
    if (this.points.length === 0 || this.pause > 0) return "";
    if (!this.running) return "Enter the marker  ·  PARADEPLATZ RUN";
    const step = Math.min(this.index, Math.max(1, this.points.length - 1));
    return `PARADEPLATZ RUN  ${step}/${Math.max(1, this.points.length - 1)}`;
  }

  blip(): { x: number; z: number; color: string } | null {
    if (!this.marker.visible) return null;
    const point = this.points[this.index];
    if (!point) return null;
    return { x: point.x, z: point.z, color: "#ffe14a" };
  }

  update(
    dt: number,
    x: number,
    z: number,
    groundY: number,
    enabled = true,
    rewardMult = 1,
  ): MissionTick {
    if (!enabled) {
      this.marker.visible = false;
      return { cash: 0, banner: "", prompt: "" };
    }
    const empty: MissionTick = { cash: 0, banner: "", prompt: this.label() };
    if (this.points.length === 0) return empty;
    if (this.pause > 0) {
      this.pause = Math.max(0, this.pause - dt);
      this.marker.visible = false;
      if (this.pause === 0) this.marker.visible = true;
      return { cash: 0, banner: "", prompt: "" };
    }
    const point = this.points[this.index];
    if (!point) return empty;
    this.marker.visible = true;
    this.marker.position.set(point.x, groundY + 2.1, point.z);
    this.marker.rotation.y += dt * 0.8;
    const reached = Math.hypot(point.x - x, point.z - z) < MARKER_RADIUS_M;
    if (!reached) return empty;
    if (!this.running) {
      this.running = true;
      if (this.points.length === 1) return this.pass(rewardMult);
      this.index = 1;
      return { cash: 0, banner: "", prompt: this.label() };
    }
    const step = nextCheckpoint(this.index, this.points.length);
    if (step.done) return this.pass(rewardMult);
    this.index = step.index;
    return { cash: 0, banner: "", prompt: this.label() };
  }

  private pass(rewardMult: number): MissionTick {
    this.running = false;
    this.index = 0;
    this.pause = PASS_PAUSE_S;
    this.marker.visible = false;
    const reward = Math.round(REWARD_CHF * rewardMult);
    return { cash: reward, banner: `MISSION PASSED  +CHF ${reward}`, prompt: "" };
  }
}
