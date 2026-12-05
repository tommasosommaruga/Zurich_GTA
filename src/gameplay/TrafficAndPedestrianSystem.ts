import RAPIER from "@dimforge/rapier3d-compat";
import type * as THREE from "three";
import {
  createHumanFigure,
  createTrafficCarModel,
  type AnimatedFigure,
} from "../assets/ModelLibrary";
import { VEHICLE_FILTER } from "../physics/groups";
import type { RoadGraphFile } from "../world/types";

interface Mover {
  edge: number;
  along: number;
  direction: number;
  speed: number;
  mesh: THREE.Group;
  figure?: AnimatedFigure;
  body: RAPIER.RigidBody;
  pedestrian: boolean;
  scared: boolean;
  hit: boolean;
  slot: number;
}

const MAX_TRAFFIC = 8;
const MAX_PEDS = 14;

export class TrafficAndPedestrianSystem {
  private readonly movers: Mover[] = [];
  private readonly links: number[][];
  private wanted = 0;
  private trafficRatio = 0.65;
  private pedRatio = 0.75;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World,
    private readonly graph: RoadGraphFile,
    focus: { x: number; z: number; radius: number },
  ) {
    this.links = graph.nodes.map(() => []);
    graph.edges.forEach((edge, index) => {
      this.links[edge.a]?.push(index);
      this.links[edge.b]?.push(index);
    });
    const usable = graph.edges
      .map((edge, index) => ({ edge, index }))
      .filter((entry) => {
        if (entry.edge.kind === "tram" || entry.edge.kind === "rail") return false;
        const a = graph.nodes[entry.edge.a];
        const b = graph.nodes[entry.edge.b];
        if (!a || !b) return false;
        const midX = (a.x + b.x) / 2;
        const midZ = (a.z + b.z) / 2;
        return Math.hypot(midX - focus.x, midZ - focus.z) <= focus.radius;
      });
    for (let i = 0; i < Math.min(MAX_TRAFFIC, usable.length); i += 1) {
      const choice = usable[(i * 3) % usable.length];
      if (!choice) continue;
      this.movers.push(this.spawn(choice.index, false, i));
    }
    for (let i = 0; i < Math.min(MAX_PEDS, usable.length); i += 1) {
      const choice = usable[(i * 5 + 1) % usable.length];
      if (!choice) continue;
      this.movers.push(this.spawn(choice.index, true, i));
    }
  }

  setDensity(traffic: number, pedestrians: number): void {
    this.trafficRatio = traffic;
    this.pedRatio = pedestrians;
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    playerSpeed: number,
    horn: boolean,
    signal: (x: number, z: number) => "go" | "stop",
  ): void {
    const activeTraffic = Math.round(MAX_TRAFFIC * this.trafficRatio);
    const activePeds = Math.round(MAX_PEDS * this.pedRatio);

    for (const mover of this.movers) {
      const limit = mover.pedestrian ? activePeds : activeTraffic;
      const enabled = mover.slot < limit;
      mover.mesh.visible = enabled;
      if (!enabled) {
        mover.body.setNextKinematicTranslation({ x: 0, y: -120, z: 0 });
        continue;
      }

      const edge = this.graph.edges[mover.edge];
      const a = edge ? this.graph.nodes[edge.a] : undefined;
      const b = edge ? this.graph.nodes[edge.b] : undefined;
      if (!edge || !a || !b) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz) || 1;
      const px = a.x + dx * (mover.along / length);
      const pz = a.z + dz * (mover.along / length);
      const side = mover.pedestrian ? edge.width / 2 + 1.3 : 0;
      const ox = (-dz / length) * side;
      const oz = (dx / length) * side;
      const x = px + ox * mover.direction;
      const z = pz + oz * mover.direction;
      const toPlayer = Math.hypot(x - playerX, z - playerZ);
      if (mover.pedestrian && !mover.scared && ((horn && toPlayer < 14) || toPlayer < 2.4)) {
        mover.scared = true;
        mover.direction *= -1;
        this.wanted += 0.25;
      }
      if (mover.pedestrian && !mover.hit && playerSpeed > 5 && toPlayer < 1.8) {
        mover.hit = true;
        mover.scared = true;
        this.wanted += 1;
      }
      if (!mover.pedestrian && !mover.scared && playerSpeed > 8 && toPlayer < 2.2) {
        mover.scared = true;
        this.wanted += 1;
      }
      const stopped = !mover.pedestrian && signal(x, z) === "stop" && mover.along > length - 12;
      const target = mover.pedestrian ? (mover.scared ? 3.2 : 1.35) : stopped ? 0 : 8.5;
      mover.speed += (target - mover.speed) * Math.min(1, dt * 2);
      mover.along += mover.speed * mover.direction * dt;
      if (mover.along >= length || mover.along <= 0) {
        this.turn(mover, mover.along >= length ? edge.b : edge.a);
      }
      const y = (a.y + b.y) / 2 + (mover.pedestrian ? 0.92 : 0.72);
      mover.body.setNextKinematicTranslation({ x, y, z });
      mover.mesh.position.set(x, y, z);
      mover.mesh.rotation.y = Math.atan2(dx * mover.direction, dz * mover.direction);
      if (mover.figure) mover.figure.animate(dt, mover.speed, 0, false);
    }
  }

  consumeWanted(): number {
    const value = this.wanted;
    this.wanted = 0;
    return value;
  }

  /** Punch a pedestrian in reach. One star per person, once. */
  strike(x: number, z: number): number {
    for (const mover of this.movers) {
      if (!mover.pedestrian || !mover.mesh.visible || mover.hit) continue;
      const distance = Math.hypot(mover.mesh.position.x - x, mover.mesh.position.z - z);
      if (distance > 2.2) continue;
      mover.hit = true;
      mover.scared = true;
      mover.direction *= -1;
      return 1;
    }
    return 0;
  }

  blips(): Array<{ x: number; z: number }> {
    return this.movers
      .filter((mover) => !mover.pedestrian && mover.mesh.visible)
      .map((mover) => ({ x: mover.mesh.position.x, z: mover.mesh.position.z }));
  }

  private turn(mover: Mover, node: number): void {
    const options = (this.links[node] ?? []).filter((index) => index !== mover.edge);
    const next = options[Math.floor(Math.random() * options.length)] ?? mover.edge;
    const edge = this.graph.edges[next];
    if (!edge) return;
    mover.edge = next;
    mover.direction = edge.a === node ? 1 : -1;
    mover.along = mover.direction > 0 ? 0.5 : this.edgeLength(next) - 0.5;
    mover.scared = false;
  }

  private edgeLength(index: number): number {
    const edge = this.graph.edges[index];
    const a = edge ? this.graph.nodes[edge.a] : undefined;
    const b = edge ? this.graph.nodes[edge.b] : undefined;
    if (!a || !b) return 1;
    return Math.hypot(b.x - a.x, b.z - a.z) || 1;
  }

  private spawn(edgeIndex: number, pedestrian: boolean, seed: number): Mover {
    const figure = pedestrian ? createHumanFigure("pedestrian", seed) : undefined;
    const mesh = figure ? figure.group : createTrafficCarModel(seed);
    this.scene.add(mesh);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        pedestrian ? 0.25 : 0.8,
        pedestrian ? 0.8 : 0.5,
        pedestrian ? 0.25 : 1.8,
      ).setCollisionGroups(VEHICLE_FILTER),
      body,
    );
    return {
      edge: edgeIndex,
      along: 2 + seed,
      direction: seed % 2 === 0 ? 1 : -1,
      speed: 0,
      mesh,
      figure,
      body,
      pedestrian,
      scared: false,
      hit: false,
      slot: seed,
    };
  }
}
