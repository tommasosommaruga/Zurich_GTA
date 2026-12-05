import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { PROP_FILTER, SENSOR_FILTER } from "../physics/groups";
import type { BakedChunk, PropKind } from "./types";
import { createPropObject, type PropVisual } from "./propFactory";

interface LiveProp {
  kind: PropKind;
  chunkKey: string;
  visual: PropVisual;
  body: RAPIER.RigidBody;
  dynamic: boolean;
  broken: boolean;
  used: boolean;
  phase: number;
  half: { hx: number; hy: number; hz: number };
}

export interface InteractResult {
  message: string;
  health: number;
  cash: number;
  sights: number;
}

export class InteractivePropManager {
  private readonly props: LiveProp[] = [];
  private wantedDelta = 0;
  readonly clock = { time: 0 };

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World,
  ) {}

  spawn(chunkKey: string, chunk: BakedChunk, originX: number, originZ: number): void {
    for (const spec of chunk.props) {
      const visual = createPropObject(spec.kind);
      const x = originX + spec.x;
      const z = originZ + spec.z;
      const y = spec.y + visual.hy;
      visual.object.position.set(x, y, z);
      visual.object.rotation.y = spec.rot;
      this.scene.add(visual.object);
      const rotation = visual.object.quaternion;
      const bodyDesc = (visual.breakable ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.fixed())
        .setTranslation(x, y, z)
        .setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w });
      const body = this.world.createRigidBody(bodyDesc);
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(visual.hx, visual.hy, visual.hz)
          .setSensor(visual.sensor && (spec.kind === "cash" || spec.kind === "star"))
          .setFriction(0.7)
          .setCollisionGroups(
            visual.sensor && (spec.kind === "cash" || spec.kind === "star") ? SENSOR_FILTER : PROP_FILTER,
          )
          .setDensity(spec.kind === "streetlamp" ? 180 : 400),
        body,
      );
      this.props.push({
        kind: spec.kind,
        chunkKey,
        visual,
        body,
        dynamic: false,
        broken: false,
        used: false,
        phase: spec.phase ?? 0,
        half: { hx: visual.hx, hy: visual.hy, hz: visual.hz },
      });
    }
  }

  despawn(chunkKey: string): void {
    for (let i = this.props.length - 1; i >= 0; i -= 1) {
      const prop = this.props[i];
      if (!prop || prop.chunkKey !== chunkKey) continue;
      prop.visual.object.removeFromParent();
      this.world.removeRigidBody(prop.body);
      this.props.splice(i, 1);
    }
  }

  signal(x: number, z: number): "go" | "stop" {
    let best = 28;
    let phase = 0;
    for (const prop of this.props) {
      if (prop.kind !== "traffic-light") continue;
      const translation = prop.body.translation();
      const distance = Math.hypot(translation.x - x, translation.z - z);
      if (distance < best) {
        best = distance;
        phase = prop.phase;
      }
    }
    if (best >= 28) return "go";
    const shifted = Math.floor(this.clock.time + phase * 10) % 8;
    return shifted < 4 ? "go" : "stop";
  }

  update(dt: number, horn: boolean, playerX: number, playerZ: number, vehicleSpeed: number, vehicleX: number, vehicleZ: number): void {
    this.clock.time += dt;
    for (const prop of this.props) {
      if (prop.visual.lamps) this.paintLight(prop);
      if (prop.kind === "cash" || prop.kind === "star") {
        prop.visual.object.rotation.y += dt * 1.4;
        prop.visual.object.position.y += Math.sin(this.clock.time * 3 + prop.phase) * 0.002;
      }
      if (prop.dynamic) {
        const translation = prop.body.translation();
        const rotation = prop.body.rotation();
        prop.visual.object.position.set(translation.x, translation.y, translation.z);
        prop.visual.object.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      }
      if (!prop.broken && prop.visual.breakable && vehicleSpeed > 6) {
        const translation = prop.body.translation();
        const distance = Math.hypot(translation.x - vehicleX, translation.z - vehicleZ);
        if (distance < prop.half.hx + 1.6) {
          this.breakProp(prop, vehicleX, vehicleZ, vehicleSpeed);
        }
      }
      if (horn && (prop.kind === "cone" || prop.kind === "bin")) {
        const translation = prop.body.translation();
        if (Math.hypot(translation.x - playerX, translation.z - playerZ) < 8 && !prop.broken && prop.visual.breakable) {
          this.breakProp(prop, playerX, playerZ, 4);
        }
      }
    }
  }

  interact(x: number, y: number, z: number): InteractResult | null {
    const prop = this.nearest(x, y, z, 2.4, (candidate) => candidate.visual.sensor || candidate.kind === "fountain");
    if (!prop || prop.used) return null;
    switch (prop.kind) {
      case "fountain":
        return { message: "Züri-Brunnen", health: 25, cash: 0, sights: 0 };
      case "atm":
        prop.used = true;
        return { message: "ATM +100 CHF", health: 0, cash: 100, sights: 0 };
      case "ticket-machine":
        prop.used = true;
        return { message: "VBZ ticket", health: 0, cash: -4, sights: 0 };
      case "cash":
        prop.used = true;
        prop.visual.object.visible = false;
        return { message: "+50 CHF", health: 0, cash: 50, sights: 0 };
      case "star":
        prop.used = true;
        prop.visual.object.visible = false;
        return { message: "Landmark", health: 0, cash: 0, sights: 1 };
      default:
        return null;
    }
  }

  prompt(x: number, y: number, z: number): string {
    const prop = this.nearest(x, y, z, 2.4, (candidate) => !candidate.used && (candidate.visual.sensor || candidate.kind === "fountain"));
    if (!prop) return "";
    switch (prop.kind) {
      case "fountain":
        return "E  drink";
      case "atm":
        return "E  ATM";
      case "ticket-machine":
        return "E  VBZ ticket";
      case "cash":
        return "E  cash";
      case "star":
        return "E  landmark";
      default:
        return "";
    }
  }

  punch(x: number, z: number, dirX: number, dirZ: number): boolean {
    const prop = this.nearest(x, 0, z, 2.2, (candidate) => candidate.visual.breakable && !candidate.broken);
    if (!prop) return false;
    this.breakProp(prop, x - dirX, z - dirZ, 8);
    return true;
  }

  consumeWanted(): number {
    const value = this.wantedDelta;
    this.wantedDelta = 0;
    return value;
  }

  blips(): Array<{ x: number; z: number; color: string }> {
    const marks: Array<{ x: number; z: number; color: string }> = [];
    for (const prop of this.props) {
      if (prop.used || prop.kind !== "star") continue;
      const translation = prop.body.translation();
      marks.push({ x: translation.x, z: translation.z, color: "#ffe27a" });
    }
    return marks;
  }

  private nearest(
    x: number,
    _y: number,
    z: number,
    maxDistance: number,
    accept: (prop: LiveProp) => boolean,
  ): LiveProp | null {
    let best: LiveProp | null = null;
    let bestDistance = maxDistance;
    for (const prop of this.props) {
      if (!accept(prop)) continue;
      const translation = prop.body.translation();
      const distance = Math.hypot(translation.x - x, translation.z - z);
      if (distance < bestDistance) {
        best = prop;
        bestDistance = distance;
      }
    }
    return best;
  }

  private breakProp(prop: LiveProp, fromX: number, fromZ: number, speed: number): void {
    const translation = prop.body.translation();
    const x = translation.x;
    const y = translation.y;
    const z = translation.z;
    const rotation = prop.body.rotation();
    const rx = rotation.x;
    const ry = rotation.y;
    const rz = rotation.z;
    const rw = rotation.w;
    this.world.removeRigidBody(prop.body);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setRotation({ x: rx, y: ry, z: rz, w: rw })
        .setCanSleep(true)
        .setLinearDamping(0.2)
        .setAngularDamping(0.4),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(prop.half.hx, prop.half.hy, prop.half.hz)
        .setFriction(0.6)
        .setCollisionGroups(PROP_FILTER)
        .setDensity(250),
      body,
    );
    const dx = x - fromX;
    const dz = z - fromZ;
    const length = Math.hypot(dx, dz) || 1;
    body.applyImpulse({ x: (dx / length) * speed * 18, y: speed * 4, z: (dz / length) * speed * 18 }, true);
    prop.body = body;
    prop.dynamic = true;
    prop.broken = true;
    this.wantedDelta += 0.35;
  }

  private paintLight(prop: LiveProp): void {
    const lamps = prop.visual.lamps;
    if (!lamps) return;
    const shifted = Math.floor(this.clock.time + prop.phase * 10) % 8;
    const phase = shifted < 4 ? "green" : shifted < 5 ? "yellow" : "red";
    const set = (mesh: THREE.Mesh, on: boolean, color: string) => {
      const material = mesh.material;
      if (material instanceof THREE.MeshStandardMaterial) {
        material.emissive.set(on ? color : "#000");
        material.color.set(on ? color : "#222");
      }
    };
    set(lamps.green, phase === "green", "#21d07a");
    set(lamps.yellow, phase === "yellow", "#f0c14a");
    set(lamps.red, phase === "red", "#e23b3b");
  }
}
