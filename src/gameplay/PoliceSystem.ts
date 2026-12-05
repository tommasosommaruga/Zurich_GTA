import type * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import type { ControlState } from "../engine/Input";
import { carGroundClearance, createCar } from "../vehicles/CarController";
import type { VehicleContext, VehicleHandle } from "../vehicles/types";
import { chaseSteer, pointAbout, type Block } from "./paradeplatz";
import type { RoadGraphFile } from "../world/types";

const BUST_DISTANCE_M = 7.5;
const BUST_SPEED = 1.8;
const BUST_SECONDS = 2.5;
const RAM_DISTANCE_M = 3.2;
const RAM_SPEED = 5;
const RAM_DAMAGE = 14;
const RAM_COOLDOWN_S = 0.7;
const ESCAPE_DISTANCE_M = 68;
const ESCAPE_SECONDS = 4;
const SPAWN_DISTANCE_M = 42;
const STUCK_SECONDS = 1.6;

export interface PoliceTick {
  damage: number;
  busted: boolean;
  loseStar: boolean;
}

interface Unit {
  vehicle: VehicleHandle;
  stuck: number;
  ramCooldown: number;
}

function drive(forward: number, strafe: number, jump: boolean): ControlState {
  return {
    forward,
    strafe,
    jump,
    sprint: false,
    action: false,
    enter: false,
    punch: false,
    fire: false,
    altFire: false,
    weaponWheel: false,
    horn: false,
    gear: false,
    cameraToggle: false,
    helpToggle: false,
    settingsToggle: false,
    lookDx: 0,
    lookDy: 0,
    pitch: 0,
    roll: 0,
    wheel: 0,
    pointerLocked: false,
  };
}

export class PoliceSystem {
  private readonly units: Unit[] = [];
  private bustTime = 0;
  private escapeTime = 0;
  private serial = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World,
  ) {}

  count(): number {
    return this.units.length;
  }

  blips(time: number): Array<{ x: number; z: number; color: string }> {
    const color = Math.sin(time * 12) > 0 ? "#ff2d2d" : "#2f6bff";
    return this.units.map((unit) => {
      const pose = unit.vehicle.pose();
      return { x: pose.x, z: pose.z, color };
    });
  }

  dismiss(): void {
    for (const unit of this.units) unit.vehicle.dispose();
    this.units.length = 0;
    this.bustTime = 0;
    this.escapeTime = 0;
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    speed: number,
    wanted: number,
    graph: RoadGraphFile,
    block: Block,
    ground: (x: number, z: number) => number,
    ctx: VehicleContext,
    enabled = true,
    aggression = 1,
  ): PoliceTick {
    if (!enabled || wanted < 1) {
      this.dismiss();
      return { damage: 0, busted: false, loseStar: false };
    }
    const desired = wanted >= 3 ? 2 : 1;
    while (this.units.length < desired) {
      const spawned = this.spawn(playerX, playerZ, graph, block, ground, this.units.length);
      if (!spawned) break;
    }
    let damage = 0;
    let nearest = Infinity;
    for (const unit of this.units) {
      const pose = unit.vehicle.pose();
      const dx = playerX - pose.x;
      const dz = playerZ - pose.z;
      const distance = Math.hypot(dx, dz);
      nearest = Math.min(nearest, distance);
      const target = Math.atan2(dx, -dz);
      const strafe = chaseSteer(pose.heading, target);
      const throttle = Math.min(1.4, (Math.abs(strafe) > 0.85 ? 0.5 : distance < 5 ? 0.4 : 1) * aggression);
      unit.vehicle.update(dt, drive(throttle, strafe, false), ctx);
      if (Math.abs(pose.speed) < 0.35) unit.stuck += dt;
      else unit.stuck = 0;
      if (unit.stuck > STUCK_SECONDS) {
        unit.vehicle.resetUpright();
        unit.stuck = 0;
      }
      unit.ramCooldown = Math.max(0, unit.ramCooldown - dt);
      if (distance < RAM_DISTANCE_M && Math.abs(pose.speed) > RAM_SPEED && unit.ramCooldown === 0) {
        damage += RAM_DAMAGE * aggression;
        unit.ramCooldown = RAM_COOLDOWN_S;
      }
    }
    const close = nearest < BUST_DISTANCE_M && speed < BUST_SPEED;
    this.bustTime = close ? this.bustTime + dt * aggression : 0;
    const far = nearest > ESCAPE_DISTANCE_M;
    this.escapeTime = far ? this.escapeTime + dt : 0;
    const loseStar = this.escapeTime >= ESCAPE_SECONDS;
    if (loseStar) this.escapeTime = 0;
    return { damage, busted: this.bustTime >= BUST_SECONDS, loseStar };
  }

  private spawn(
    playerX: number,
    playerZ: number,
    graph: RoadGraphFile,
    block: Block,
    ground: (x: number, z: number) => number,
    slot: number,
  ): boolean {
    const spot = pointAbout(graph, playerX, playerZ, block, SPAWN_DISTANCE_M + slot * 18);
    if (!spot) return false;
    const heading = Math.atan2(playerX - spot.x, -(playerZ - spot.z));
    const y = ground(spot.x, spot.z) + carGroundClearance();
    const vehicle = createCar(
      this.world,
      this.scene,
      80 + this.serial,
      spot.x,
      y,
      spot.z,
      heading,
      {
        color: "#f4f7fb",
        accent: "#15468a",
        isPolice: true,
      },
    );
    this.serial += 1;
    this.units.push({ vehicle, stuck: 0, ramCooldown: 0 });
    return true;
  }
}
