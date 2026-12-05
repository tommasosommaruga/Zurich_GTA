import * as THREE from "three";
import { axisBox, type OrientedBox } from "../collision";
import { sanitizeRing } from "../geo/polygon";
import type { CityMaterials } from "../materials";
import { assertNever } from "../../utils/assertNever";
import type { BakedBuilding } from "../types";

export interface BuildingEntry {
  index: number;
  x: number;
  y: number;
  z: number;
  group: THREE.Group;
  hull: Float32Array | null;
}

export interface BuiltBuildings {
  group: THREE.Group;
  boxes: OrientedBox[];
  hulls: Float32Array[];
  entries: BuildingEntry[];
}

function shapeArea(points: THREE.Vector2[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const current = points[i];
    const next = points[(i + 1) % points.length];
    if (!current || !next) continue;
    area += current.x * next.y - next.x * current.y;
  }
  return area * 0.5;
}

function insetTowardCenter(ring: number[][], amount: number): number[][] {
  let centerX = 0;
  let centerZ = 0;
  for (const point of ring) {
    centerX += point[0] ?? 0;
    centerZ += point[1] ?? 0;
  }
  centerX /= ring.length || 1;
  centerZ /= ring.length || 1;
  return ring.map((point) => {
    const x = point[0] ?? 0;
    const z = point[1] ?? 0;
    const dx = centerX - x;
    const dz = centerZ - z;
    const length = Math.hypot(dx, dz) || 1;
    const step = Math.min(amount, length * 0.4);
    return [x + (dx / length) * step, z + (dz / length) * step];
  });
}

function footprintShape(footprint: number[][]): THREE.Shape | null {
  const ring = sanitizeRing(footprint);
  if (ring.length < 3) return null;
  const points = ring.map((point) => new THREE.Vector2(point[0], -(point[1] ?? 0)));
  if (shapeArea(points) < 0) points.reverse();
  if (Math.abs(shapeArea(points)) < 8) return null;
  return new THREE.Shape(points);
}

function paint(geom: THREE.BufferGeometry, tint: THREE.Color): void {
  const position = geom.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i += 1) {
    colors[i * 3] = tint.r;
    colors[i * 3 + 1] = tint.g;
    colors[i * 3 + 2] = tint.b;
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    uv[i * 2] = (x + z) * 0.085;
    uv[i * 2 + 1] = y * 0.085;
  }
  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geom.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geom.computeVertexNormals();
}

function tintFor(building: BakedBuilding): THREE.Color {
  const seed = Math.abs(Math.round((building.footprint[0]?.[0] ?? 1) * 13 + (building.footprint[0]?.[1] ?? 1) * 7));
  const variation = 0.9 + (seed % 8) * 0.02;
  return new THREE.Color(variation, variation, variation);
}

function extrudeWalls(shape: THREE.Shape, height: number, base: number): THREE.BufferGeometry | null {
  try {
    const geom = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    geom.rotateX(-Math.PI / 2);
    geom.translate(0, base, 0);
    return geom;
  } catch {
    return null;
  }
}

function bounds(footprint: number[][]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const point of footprint) {
    const x = point[0] ?? 0;
    const z = point[1] ?? 0;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  return { minX, maxX, minZ, maxZ };
}

function gable(footprint: number[][], base: number, wall: number, roofHeight: number): THREE.BufferGeometry | null {
  if (roofHeight < 0.4) return null;
  const box = bounds(footprint);
  const sizeX = box.maxX - box.minX;
  const sizeZ = box.maxZ - box.minZ;
  if (sizeX < 2 || sizeZ < 2) return null;
  const y0 = base + wall;
  const y1 = y0 + roofHeight;
  const positions: number[] = [];
  const push = (x: number, y: number, z: number) => positions.push(x, y, z);
  const quad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ) => {
    push(ax, ay, az); push(bx, by, bz); push(cx, cy, cz);
    push(ax, ay, az); push(cx, cy, cz); push(dx, dy, dz);
  };
  if (sizeX >= sizeZ) {
    const zMid = (box.minZ + box.maxZ) / 2;
    quad(box.minX, y0, box.minZ, box.maxX, y0, box.minZ, box.maxX, y1, zMid, box.minX, y1, zMid);
    quad(box.maxX, y0, box.maxZ, box.minX, y0, box.maxZ, box.minX, y1, zMid, box.maxX, y1, zMid);
    push(box.minX, y0, box.minZ); push(box.minX, y1, zMid); push(box.minX, y0, box.maxZ);
    push(box.maxX, y0, box.maxZ); push(box.maxX, y1, zMid); push(box.maxX, y0, box.minZ);
  } else {
    const xMid = (box.minX + box.maxX) / 2;
    quad(box.minX, y0, box.minZ, box.minX, y0, box.maxZ, xMid, y1, box.maxZ, xMid, y1, box.minZ);
    quad(box.maxX, y0, box.maxZ, box.maxX, y0, box.minZ, xMid, y1, box.minZ, xMid, y1, box.maxZ);
    push(box.minX, y0, box.minZ); push(xMid, y1, box.minZ); push(box.maxX, y0, box.minZ);
    push(box.maxX, y0, box.maxZ); push(xMid, y1, box.maxZ); push(box.minX, y0, box.maxZ);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geom;
}

function addLandmark(
  group: THREE.Group,
  boxes: OrientedBox[],
  materials: CityMaterials,
  building: BakedBuilding,
  box: { minX: number; maxX: number; minZ: number; maxZ: number },
): void {
  const landmark = building.landmark;
  if (!landmark) return;
  const cx = (box.minX + box.maxX) / 2;
  const cz = (box.minZ + box.maxZ) / 2;
  const top = building.base + building.height;
  const stone = materials.facades.sandstone;
  switch (landmark) {
    case "grossmuenster": {
      for (const side of [-1, 1]) {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(6, 18, 6), stone);
        tower.position.set(cx + side * 7, top + 9, cz);
        tower.castShadow = true;
        group.add(tower);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(3.4, 6, 4), materials.roofs.sandstone);
        cap.position.set(cx + side * 7, top + 21, cz);
        cap.rotation.y = Math.PI / 4;
        group.add(cap);
        boxes.push(axisBox(cx + side * 7, top + 9, cz, 3, 9, 3));
      }
      break;
    }
    case "fraumunster": {
      const spire = new THREE.Mesh(new THREE.ConeGeometry(4, 22, 8), materials.roofs.sandstone);
      spire.position.set(cx, top + 11, cz);
      group.add(spire);
      boxes.push(axisBox(cx, top + 8, cz, 2, 8, 2));
      break;
    }
    case "prime": {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 18, 6), materials.facades.glass);
      mast.position.set(cx, top + 9, cz);
      group.add(mast);
      break;
    }
    case "oper": {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(8, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), stone);
      dome.position.set(cx, top, cz);
      group.add(dome);
      break;
    }
    case "eth": {
      const terrace = new THREE.Mesh(new THREE.BoxGeometry(30, 2, 16), materials.facades.plaster);
      terrace.position.set(cx, top + 1, cz - 8);
      group.add(terrace);
      break;
    }
    case "hb":
    case "paradeplatz":
    case "burkliplatz":
    case "bellevue":
      break;
    default: {
      const unhandled: never = landmark;
      assertNever(unhandled);
    }
  }
}

export function buildBuildings(
  buildings: BakedBuilding[],
  materials: CityMaterials,
  ground?: (x: number, z: number) => number,
): BuiltBuildings {
  const group = new THREE.Group();
  const boxes: OrientedBox[] = [];
  const hulls: Float32Array[] = [];
  const entries: BuildingEntry[] = [];
  for (let index = 0; index < buildings.length; index += 1) {
    const building = buildings[index];
    if (!building) continue;
    const shape = footprintShape(building.footprint);
    const box = bounds(building.footprint);
    if (!Number.isFinite(box.minX)) continue;
    const cx = (box.minX + box.maxX) / 2;
    const cz = (box.minZ + box.maxZ) / 2;
    const centerGround = ground ? ground(cx, cz) : building.base;
    let minGround = centerGround;
    let maxGround = centerGround;
    if (ground) {
      for (const pt of building.footprint) {
        const h = ground(pt[0] ?? cx, pt[1] ?? cz);
        minGround = Math.min(minGround, h);
        maxGround = Math.max(maxGround, h);
      }
    }
    // Seat the foundation below the lowest corner so buildings never float on slopes.
    const foundationY = ground ? minGround - 2.5 : building.base;
    const roofBaseY = centerGround;
    const totalHeight = Math.max(3, roofBaseY + building.height - foundationY);

    // Keep building colliders tight to the real walls and rooted deep below the lowest
    // terrain corner so players/vehicles can never walk or clip underneath any building.
    let hull: Float32Array | null = null;
    const ring = insetTowardCenter(sanitizeRing(building.footprint), 0.15);
    if (ring.length >= 3) {
      const points: number[] = [];
      const bottom = minGround - 6;
      const top = maxGround + building.height + 2;
      for (const point of ring) {
        const x = point[0] ?? 0;
        const z = point[1] ?? 0;
        points.push(x, bottom, z, x, top, z);
      }
      if (points.length >= 12) {
        hull = new Float32Array(points);
        hulls.push(hull);
      }
    }

    const buildingGroup = new THREE.Group();
    buildingGroup.name = `building-${index}`;
    if (shape) {
      const wallTopY =
        building.roof === "flat" ? roofBaseY + building.height : roofBaseY + building.height * 0.8;
      const wallHeight = Math.max(2, wallTopY - foundationY);
      const wall = extrudeWalls(shape, wallHeight, foundationY);
      if (wall) {
        paint(wall, tintFor(building));
        const wallMesh = new THREE.Mesh(wall, materials.facades[building.facade]);
        wallMesh.castShadow = true;
        wallMesh.receiveShadow = true;
        buildingGroup.add(wallMesh);
      }
      if (building.roof !== "flat") {
        const roofHeight = Math.max(0.4, roofBaseY + building.height - wallTopY);
        const roof = gable(building.footprint, wallTopY, 0, roofHeight);
        if (roof) {
          paint(roof, tintFor(building));
          const roofMesh = new THREE.Mesh(roof, materials.roofs[building.facade]);
          roofMesh.castShadow = true;
          roofMesh.receiveShadow = true;
          buildingGroup.add(roofMesh);
        }
      }
    }
    const groundedBuilding =
      foundationY === building.base && totalHeight === building.height
        ? building
        : { ...building, base: roofBaseY };
    addLandmark(buildingGroup, boxes, materials, groundedBuilding, box);
    group.add(buildingGroup);
    entries.push({
      index,
      x: cx,
      y: roofBaseY,
      z: cz,
      group: buildingGroup,
      hull,
    });
  }
  return { group, boxes, hulls, entries };
}
