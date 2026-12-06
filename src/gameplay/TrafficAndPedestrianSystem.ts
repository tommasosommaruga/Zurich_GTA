import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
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
  cruiseSpeed: number;
  heading: number;
  sideSign: -1 | 1;
  pauseTimer: number;
  mesh: THREE.Group;
  figure?: AnimatedFigure;
  body: RAPIER.RigidBody;
  pedestrian: boolean;
  scared: boolean;
  hit: boolean;
  slot: number;
  x: number;
  z: number;
}

const MAX_TRAFFIC = 10;
const MAX_PEDS = 18;

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Continuous, non-respawning ambient pedestrians and persistent roaming Zurich traffic.
 * Every mover smoothly navigates connected road edges, turns smoothly at intersections,
 * stays grounded on the exact smoothed terrain height, and wanders indefinitely.
 */
export class TrafficAndPedestrianSystem {
  private readonly movers: Mover[] = [];
  private readonly links: number[][];
  private readonly focusX: number;
  private readonly focusZ: number;
  private readonly roamRadius: number;
  private wanted = 0;
  private trafficRatio = 0.65;
  private pedRatio = 0.75;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World,
    private readonly graph: RoadGraphFile,
    focus: { x: number; z: number; radius: number },
  ) {
    this.focusX = focus.x;
    this.focusZ = focus.z;
    this.roamRadius = Math.max(220, focus.radius);
    this.links = graph.nodes.map(() => []);
    graph.edges.forEach((edge, index) => {
      if (edge.kind === "tram" || edge.kind === "rail") return;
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
      const choice = usable[(i * 7) % usable.length];
      if (!choice) continue;
      this.movers.push(this.spawn(choice.index, false, i));
    }
    for (let i = 0; i < Math.min(MAX_PEDS, usable.length); i += 1) {
      const choice = usable[(i * 11 + 3) % usable.length];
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
    sampleHeight?: (x: number, z: number) => number,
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
      const t = THREE.MathUtils.clamp(mover.along / length, 0, 1);
      const px = a.x + dx * t;
      const pz = a.z + dz * t;

      // Pedestrians stay on their sidewalk side; cars keep right-hand Swiss lane offset.
      const laneOffset = mover.pedestrian
        ? (edge.width / 2 + 1.15) * mover.sideSign
        : Math.min(1.6, edge.width * 0.22) * mover.direction;
      const ox = (-dz / length) * laneOffset;
      const oz = (dx / length) * laneOffset;
      const x = px + ox;
      const z = pz + oz;
      mover.x = x;
      mover.z = z;

      const toPlayer = Math.hypot(x - playerX, z - playerZ);
      if (mover.pedestrian && !mover.scared && ((horn && toPlayer < 12) || (playerSpeed > 2 && toPlayer < 2.6))) {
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

      // Pedestrians occasionally pause briefly on the sidewalk like real city life.
      if (mover.pedestrian && !mover.scared) {
        if (mover.pauseTimer > 0) {
          mover.pauseTimer = Math.max(0, mover.pauseTimer - dt);
        } else if (Math.random() < dt * 0.04) {
          mover.pauseTimer = 1.2 + Math.random() * 2.2;
        }
      }

      const blockedByPlayer = !mover.pedestrian && toPlayer < 5.2 && playerSpeed < 2;
      const stoppedAtLight = !mover.pedestrian && signal(x, z) === "stop" && mover.along > length - 12;
      const targetSpeed = mover.pedestrian
        ? mover.scared
          ? 3.4
          : mover.pauseTimer > 0
            ? 0
            : mover.cruiseSpeed
        : blockedByPlayer || stoppedAtLight
          ? 0
          : mover.cruiseSpeed;

      mover.speed += (targetSpeed - mover.speed) * Math.min(1, dt * 3.2);
      mover.along += mover.speed * mover.direction * dt;

      if (mover.along >= length || mover.along <= 0) {
        this.turn(mover, mover.along >= length ? edge.b : edge.a);
      }

      const groundY = sampleHeight ? sampleHeight(x, z) : a.y + (b.y - a.y) * t;
      const y = groundY + (mover.pedestrian ? 0.86 : 0.72);
      const targetHeading = Math.atan2(dx * mover.direction, dz * mover.direction);
      mover.heading += shortestAngleDiff(mover.heading, targetHeading) * Math.min(1, dt * 8);

      mover.body.setNextKinematicTranslation({ x, y, z });
      mover.mesh.position.set(x, y, z);
      mover.mesh.rotation.y = mover.heading;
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
      const distance = Math.hypot(mover.x - x, mover.z - z);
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
      .map((mover) => ({ x: mover.x, z: mover.z }));
  }

  private turn(mover: Mover, node: number): void {
    const all = this.links[node] ?? [];
    const others = all.filter((index) => index !== mover.edge);
    // Keep persistent movers naturally roaming inside the neighborhood instead of wandering off-map.
    const inBounds = others.filter((index) => {
      const edge = this.graph.edges[index];
      if (!edge) return false;
      const otherNode = edge.a === node ? this.graph.nodes[edge.b] : this.graph.nodes[edge.a];
      if (!otherNode) return false;
      return Math.hypot(otherNode.x - this.focusX, otherNode.z - this.focusZ) <= this.roamRadius;
    });
    const pool = inBounds.length > 0 ? inBounds : others.length > 0 ? others : [mover.edge];
    const next = pool[Math.floor(Math.random() * pool.length)] ?? mover.edge;
    const edge = this.graph.edges[next];
    if (!edge) return;
    mover.edge = next;
    mover.direction = edge.a === node ? 1 : -1;
    const nextLen = this.edgeLength(next);
    mover.along = mover.direction > 0 ? 0.2 : Math.max(0.2, nextLen - 0.2);
    if (mover.scared && Math.random() < 0.4) mover.scared = false;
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
    const edge = this.graph.edges[edgeIndex];
    const a = edge ? this.graph.nodes[edge.a] : undefined;
    const b = edge ? this.graph.nodes[edge.b] : undefined;
    const direction = seed % 2 === 0 ? 1 : -1;
    const heading = a && b ? Math.atan2((b.x - a.x) * direction, (b.z - a.z) * direction) : 0;
    const length = this.edgeLength(edgeIndex);
    const along = Math.min(length * 0.8, 2 + (seed * 3.7) % Math.max(3, length));
    return {
      edge: edgeIndex,
      along,
      direction,
      speed: 0,
      cruiseSpeed: pedestrian ? 1.15 + (seed % 4) * 0.2 : 6.5 + (seed % 4) * 1.1,
      heading,
      sideSign: seed % 2 === 0 ? 1 : -1,
      pauseTimer: 0,
      mesh,
      figure,
      body,
      pedestrian,
      scared: false,
      hit: false,
      slot: seed,
      x: a?.x ?? 0,
      z: a?.z ?? 0,
    };
  }
}
