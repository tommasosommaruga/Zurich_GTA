import * as THREE from "three";
import type { OrientedBox } from "../collision";
import type { BakedRail, BakedRoad, RoadKind } from "../types";

interface XYZ {
  x: number;
  y: number;
  z: number;
}

export type GroundSampler = (x: number, z: number) => number;

const ASPHALT: Record<RoadKind, THREE.Color> = {
  motorway: new THREE.Color("#3a3e44"),
  primary: new THREE.Color("#4a4f55"),
  secondary: new THREE.Color("#555b62"),
  residential: new THREE.Color("#5c6268"),
  cobble: new THREE.Color("#8a8174"),
  service: new THREE.Color("#6a6358"),
  tram: new THREE.Color("#5a5550"),
  rail: new THREE.Color("#6d6458"),
};

const SIDEWALK = new THREE.Color("#c8c2b6");
const MARKING = new THREE.Color("#ffffff");
const ROAD_LIFT_M = 0.16;
const RAIL_LIFT_M = 0.22;
const WATER_BRIDGE_Y_M = 0.65;
/** Max segment length before subdividing so road quads hug the terrain grid with no gaps. */
const MAX_SUBDIV_SPAN_M = 3.5;
/** Sharp enough to be a junction rather than a bend in the carriageway. */
const INTERSECTION_TURN = 0.75;
/** Primary and motorway keep a crossing on this stride, plus every junction. */
const ARTERIAL_ZEBRA_STRIDE = 6;
/** Cobble, residential, and secondary get another crossing about once per block. */
const URBAN_ZEBRA_SPACING = 18;
/** Pieces shorter than this cannot hold even two bars, so they are skipped. */
const URBAN_ZEBRA_MIN_SPAN = 2.3;
/** Service alleys are chopped into short pieces and stay bare. A longer service street does not. */
const SERVICE_ZEBRA_MIN_SPAN = 12;
const SERVICE_ZEBRA_SPACING = 28;

function shouldPaintZebra(
  kind: RoadKind,
  corner: boolean,
  index: number,
  sinceZebra: number,
  span: number,
): boolean {
  switch (kind) {
    case "motorway":
    case "primary":
      return corner || index % ARTERIAL_ZEBRA_STRIDE === 0;
    case "secondary":
    case "residential":
    case "cobble":
      return span >= URBAN_ZEBRA_MIN_SPAN && (corner || sinceZebra >= URBAN_ZEBRA_SPACING);
    case "service":
      return span >= SERVICE_ZEBRA_MIN_SPAN && sinceZebra >= SERVICE_ZEBRA_SPACING;
    case "tram":
    case "rail":
      return false;
    default: {
      const uncovered: never = kind;
      return uncovered;
    }
  }
}

function pushTri(
  positions: number[],
  colors: number[],
  normals: number[],
  a: XYZ,
  b: XYZ,
  c: XYZ,
  color: THREE.Color,
): void {
  positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let i = 0; i < 3; i += 1) colors.push(color.r, color.g, color.b);
  normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
}

function band(
  positions: number[],
  colors: number[],
  normals: number[],
  a0: XYZ,
  a1: XYZ,
  b0: XYZ,
  b1: XYZ,
  color: THREE.Color,
): void {
  // Counter-clockwise when viewed from +Y so roads and sidewalks face upward.
  pushTri(positions, colors, normals, a0, b1, b0, color);
  pushTri(positions, colors, normals, a0, a1, b1, color);
}

function mix(a: XYZ, b: XYZ, t: number): XYZ {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

/** Subdivides long polyline segments so the road surface continuously matches the terrain grid. */
function subdividePoints(points: XYZ[], maxSpan: number): XYZ[] {
  if (points.length < 2) return points;
  const out: XYZ[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (!a || !b) continue;
    if (i === 0) out.push(a);
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(span / maxSpan));
    for (let s = 1; s <= steps; s += 1) {
      out.push(mix(a, b, s / steps));
    }
  }
  return out;
}

function offsets(
  points: XYZ[],
  half: number,
  lift: number,
  ground?: GroundSampler,
  isBridge = false,
): { left: XYZ[]; right: XYZ[] } {
  const left: XYZ[] = [];
  const right: XYZ[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const current = points[i];
    if (!prev || !next || !current) continue;
    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const length = Math.hypot(dx, dz) || 1;
    dx /= length;
    dz /= length;

    const lx = current.x - dz * half;
    const lz = current.z + dx * half;
    const rx = current.x + dz * half;
    const rz = current.z - dx * half;

    let ly: number;
    let ry: number;
    if (ground) {
      const gl = ground(lx, lz);
      const gr = ground(rx, rz);
      const gc = ground(current.x, current.z);
      const overWater = isBridge && gc < 0.05;
      if (overWater) {
        // Only elevate above water; dry-land segments always sit flush on the terrain.
        ly = Math.max(WATER_BRIDGE_Y_M, gl + lift);
        ry = Math.max(WATER_BRIDGE_Y_M, gr + lift);
      } else {
        // Sit directly on the terrain at each road edge.
        ly = gl + lift;
        ry = gr + lift;
      }
    } else {
      ly = current.y + lift;
      ry = current.y + lift;
    }
    left.push({ x: lx, y: ly, z: lz });
    right.push({ x: rx, y: ry, z: rz });
  }
  return { left, right };
}

function yawQuaternion(dx: number, dz: number): { qx: number; qy: number; qz: number; qw: number } {
  const yaw = Math.atan2(dx, dz);
  const half = yaw * 0.5;
  return { qx: 0, qy: Math.sin(half), qz: 0, qw: Math.cos(half) };
}

function raised(point: XYZ, dy: number): XYZ {
  return { x: point.x, y: point.y + dy, z: point.z };
}

function turnRadians(points: XYZ[], index: number): number {
  const previous = points[index - 1];
  const current = points[index];
  const next = points[index + 1];
  if (!previous || !current || !next) return 0;
  const ax = current.x - previous.x;
  const az = current.z - previous.z;
  const bx = next.x - current.x;
  const bz = next.z - current.z;
  const aLength = Math.hypot(ax, az) || 1;
  const bLength = Math.hypot(bx, bz) || 1;
  const dot = (ax / aLength) * (bx / bLength) + (az / aLength) * (bz / bLength);
  return Math.acos(Math.min(1, Math.max(-1, dot)));
}

function zebraStripes(
  positions: number[],
  colors: number[],
  normals: number[],
  l0: XYZ,
  l1: XYZ,
  r0: XYZ,
  r1: XYZ,
): void {
  const span = Math.hypot(l1.x - l0.x, l1.z - l0.z);
  const gap = 0.42;
  let stripe = 1.2;
  let count = 5;
  while (count > 2 && count * stripe + (count - 1) * gap > span * 0.72) count -= 1;
  let total = count * stripe + (count - 1) * gap;
  if (span < total + 0.2) {
    const room = span * 0.7 - (count - 1) * gap;
    stripe = room / count;
    if (stripe < 0.45) return;
    total = count * stripe + (count - 1) * gap;
  }
  const inset = 0.05;
  let along = (span - total) / 2;
  for (let stripeIndex = 0; stripeIndex < count; stripeIndex += 1) {
    const t0 = along / span;
    const t1 = (along + stripe) / span;
    const leftStart = raised(mix(l0, l1, t0), 0.05);
    const leftEnd = raised(mix(l0, l1, t1), 0.05);
    const rightStart = raised(mix(r0, r1, t0), 0.05);
    const rightEnd = raised(mix(r0, r1, t1), 0.05);
    band(
      positions,
      colors,
      normals,
      mix(leftStart, rightStart, inset),
      mix(leftEnd, rightEnd, inset),
      mix(leftStart, rightStart, 1 - inset),
      mix(leftEnd, rightEnd, 1 - inset),
      MARKING,
    );
    along += stripe + gap;
  }
}

export interface BuiltRoads {
  geometry: THREE.BufferGeometry;
  bridgeBoxes: OrientedBox[];
}

export function buildRoads(roads: BakedRoad[], ground?: GroundSampler): BuiltRoads {
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const bridgeBoxes: OrientedBox[] = [];
  for (const road of roads) {
    if (road.points.length < 2) continue;
    const half = road.width / 2;
    const dense = subdividePoints(road.points, MAX_SUBDIV_SPAN_M);
    const tierLift =
      road.kind === "motorway" || road.kind === "primary"
        ? ROAD_LIFT_M + 0.025
        : road.kind === "secondary"
          ? ROAD_LIFT_M + 0.012
          : ROAD_LIFT_M;
    const { left, right } = offsets(dense, half, tierLift, ground, road.bridge);
    const asphalt = ASPHALT[road.kind];
    const cobble = road.kind === "cobble";
    let sinceZebra = 0;
    for (let i = 0; i < left.length - 1; i += 1) {
      const l0 = left[i];
      const l1 = left[i + 1];
      const r0 = right[i];
      const r1 = right[i + 1];
      if (!l0 || !l1 || !r0 || !r1) continue;
      if (cobble) {
        band(positions, colors, normals, l0, l1, r0, r1, asphalt);
      } else {
        const inner = 0.16;
        band(positions, colors, normals, l0, l1, mix(l0, r0, inner), mix(l1, r1, inner), SIDEWALK);
        band(
          positions,
          colors,
          normals,
          mix(l0, r0, inner),
          mix(l1, r1, inner),
          mix(l0, r0, 1 - inner),
          mix(l1, r1, 1 - inner),
          asphalt,
        );
        band(positions, colors, normals, mix(l0, r0, 1 - inner), mix(l1, r1, 1 - inner), r0, r1, SIDEWALK);
      }
      const span = Math.hypot(l1.x - l0.x, l1.z - l0.z);
      sinceZebra += span;
      const corner = turnRadians(dense, i) > INTERSECTION_TURN;
      if (shouldPaintZebra(road.kind, corner, i, sinceZebra, span)) {
        zebraStripes(positions, colors, normals, l0, l1, r0, r1);
        sinceZebra = 0;
      }
      if (road.bridge) {
        const a = dense[i];
        const b = dense[i + 1];
        if (!a || !b) continue;
        const midX = (a.x + b.x) / 2;
        const midZ = (a.z + b.z) / 2;
        const deckY = (l0.y + l1.y + r0.y + r1.y) / 4;
        const groundHere = ground ? ground(midX, midZ) : deckY;
        // Only build bridge deck colliders and guardrails over actual water crossings.
        if (groundHere < 0.05 && deckY > groundHere + 0.3) {
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const length = Math.hypot(dx, dz);
          const rotation = yawQuaternion(dx, dz);
          bridgeBoxes.push({
            hx: road.width / 2,
            hy: 0.35,
            hz: Math.max(0.5, length / 2),
            x: midX,
            y: deckY - 0.35,
            z: midZ,
            ...rotation,
          });
          const railColor = new THREE.Color("#d9d4cc");
          band(positions, colors, normals, l0, l1, raised(l0, 0.7), raised(l1, 0.7), railColor);
          band(positions, colors, normals, r0, r1, raised(r0, 0.7), raised(r1, 0.7), railColor);
        }
      }
    }
  }
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let i = 0, u = 0; i < positions.length; i += 3, u += 2) {
    uvs[u] = (positions[i] ?? 0) * 0.18;
    uvs[u + 1] = (positions[i + 2] ?? 0) * 0.18;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.computeBoundingSphere();
  return { geometry, bridgeBoxes };
}

export function buildRails(rails: BakedRail[], ground?: GroundSampler): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const steel = new THREE.Color("#c5ccd2");
  const sleeper = new THREE.Color("#6a5644");
  for (const rail of rails) {
    if (rail.points.length < 2) continue;
    const gauge = rail.kind === "tram" ? 0.5 : 0.75;
    const dense = subdividePoints(rail.points, MAX_SUBDIV_SPAN_M);
    const { left, right } = offsets(dense, gauge, RAIL_LIFT_M, ground, false);
    for (let i = 0; i < left.length - 1; i += 1) {
      const l0 = left[i];
      const l1 = left[i + 1];
      const r0 = right[i];
      const r1 = right[i + 1];
      if (!l0 || !l1 || !r0 || !r1) continue;
      band(positions, colors, normals, l0, l1, mix(l0, r0, 0.08), mix(l1, r1, 0.08), steel);
      band(positions, colors, normals, mix(l0, r0, 0.92), mix(l1, r1, 0.92), r0, r1, steel);
      if (i % 2 === 0) {
        band(
          positions,
          colors,
          normals,
          mix(l0, r0, 0.15),
          mix(l1, r1, 0.15),
          mix(l0, r0, 0.85),
          mix(l1, r1, 0.85),
          sleeper,
        );
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.computeBoundingSphere();
  return geometry;
}
