import RAPIER from "@dimforge/rapier3d-compat";
import { CHASSIS_FILTER, VEHICLE_WHEEL_FILTER } from "../src/physics/groups";
import { packHeightfield } from "../src/world/geo/heightfield";

await RAPIER.init();

function field(
  world: RAPIER.World,
  rows: number,
  cols: number,
  rowMajor: number[],
  originX: number,
  originZ: number,
  size: number,
): void {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(originX + size / 2, 0, originZ + size / 2),
  );
  world.createCollider(
    RAPIER.ColliderDesc.heightfield(
      rows - 1,
      cols - 1,
      packHeightfield(rows, cols, rowMajor),
      new RAPIER.Vector3(size, 1, size),
      RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES,
    ).setFriction(1),
    body,
  );
}

function drop(
  label: string,
  build: (world: RAPIER.World) => void,
  x: number,
  z: number,
  y0: number,
): void {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  build(world);
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y0, z).setCanSleep(false).setCcdEnabled(true),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.5, 2.1).setFriction(0.8), body);
  let minY = y0;
  for (let i = 0; i < 300; i += 1) {
    world.step();
    minY = Math.min(minY, body.translation().y);
  }
  const y = body.translation().y;
  console.log(label, "end", y.toFixed(3), "min", minY.toFixed(3), "x", body.translation().x.toFixed(2));
}

const size = 250;
const rows = 26;
const cols = 26;
const flat = new Array(rows * cols).fill(4);
drop("flat center", (world) => field(world, rows, cols, flat, -250, 0, size), -125, 125, 6);

function seam(leftH: number, rightH: number, x: number): void {
  const left = new Array(rows * cols).fill(leftH);
  const right = new Array(rows * cols).fill(rightH);
  for (let iz = 0; iz < rows; iz += 1) {
    left[iz * cols + (cols - 1)] = leftH;
    right[iz * cols + 0] = rightH;
  }
  drop(
    `seam ${leftH}->${rightH} at x=${x}`,
    (world) => {
      field(world, rows, cols, left, -250, 0, size);
      field(world, rows, cols, right, 0, 0, size);
    },
    x,
    40,
    Math.max(leftH, rightH) + 2,
  );
}

seam(4, 4, 0);
seam(4, 4, 0.05);
seam(4, 4, -0.05);
seam(4, 4, 1);
seam(14, 4, 0);
seam(4, 14, 1);

const ramp = flat.slice();
for (let iz = 0; iz < rows; iz += 1) {
  for (let ix = 0; ix < cols; ix += 1) ramp[iz * cols + ix] = 4 - ix * 0.12;
}
function drive(
  label: string,
  build: (world: RAPIER.World) => void,
  x: number,
  z: number,
  y0: number,
  vx: number,
): void {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / 60;
  build(world);
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y0, z)
      .setLinvel(vx, 0, 0)
      .setCanSleep(false)
      .setCcdEnabled(true),
  );
  const volume = 8 * 0.86 * 0.48 * 2.15;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.86, 0.48, 2.15).setDensity(1350 / volume).setFriction(0.4).setCollisionGroups(CHASSIS_FILTER),
    body,
  );
  const vehicle = world.createVehicleController(body);
  vehicle.indexUpAxis = 1;
  vehicle.setIndexForwardAxis = 2;
  const wheels = [
    { x: -0.78, z: -1.35 },
    { x: 0.78, z: -1.35 },
    { x: -0.78, z: 1.25 },
    { x: 0.78, z: 1.25 },
  ];
  const direction = new RAPIER.Vector3(0, -1, 0);
  const axle = new RAPIER.Vector3(-1, 0, 0);
  wheels.forEach((wheel, index) => {
    vehicle.addWheel(new RAPIER.Vector3(wheel.x, -0.05, wheel.z), direction, axle, 0.46, 0.34);
    vehicle.setWheelSuspensionStiffness(index, 32);
    vehicle.setWheelSuspensionCompression(index, 4.4);
    vehicle.setWheelSuspensionRelaxation(index, 3.2);
    vehicle.setWheelMaxSuspensionTravel(index, 0.32);
    vehicle.setWheelFrictionSlip(index, 1.5);
  });
  let minY = y0;
  const dt = 1 / 60;
  for (let i = 0; i < 360; i += 1) {
    vehicle.updateVehicle(dt, undefined, VEHICLE_WHEEL_FILTER);
    world.step();
    minY = Math.min(minY, body.translation().y);
  }
  const t = body.translation();
  console.log(label, "end", t.y.toFixed(3), "min", minY.toFixed(3), "x", t.x.toFixed(2), "z", t.z.toFixed(2));
  vehicle.free();
}

drive("car flat", (world) => field(world, rows, cols, flat, -250, 0, size), -125, 40, 6, 0);
drive("car seam matched", (world) => {
  field(world, rows, cols, flat, -250, 0, size);
  field(world, rows, cols, flat, 0, 0, size);
}, -2, 40, 6, 8);
drive("car seam cliff", (world) => {
  const high = new Array(rows * cols).fill(14);
  const low = new Array(rows * cols).fill(4);
  field(world, rows, cols, high, -250, 0, size);
  field(world, rows, cols, low, 0, 0, size);
}, -6, 40, 16, 8);
drive("car ramp", (world) => field(world, rows, cols, ramp, -250, 0, size), -80, 40, 8, 6);

drive("car cross cliff fast", (world) => {
  const high = new Array(rows * cols).fill(14);
  const low = new Array(rows * cols).fill(4);
  field(world, rows, cols, high, -250, 0, size);
  field(world, rows, cols, low, 0, 0, size);
}, -1.2, 40, 15.2, 18);

import { readFileSync } from "node:fs";

function loadChunk(cx: number, cz: number): { rows: number; cols: number; heights: number[] } {
  const raw = JSON.parse(readFileSync(`public/world/chunk_${cx}_${cz}.json`, "utf8")) as {
    terrain: { rows: number; cols: number; heights: number[] };
  };
  return raw.terrain;
}

function mountChunk(world: RAPIER.World, cx: number, cz: number): void {
  const terrain = loadChunk(cx, cz);
  field(world, terrain.rows, terrain.cols, terrain.heights, cx * size, cz * size, size);
}

function rayMisses(world: RAPIER.World, minX: number, maxX: number, minZ: number, maxZ: number, step: number): number {
  let miss = 0;
  let hits = 0;
  for (let z = minZ; z <= maxZ; z += step) {
    for (let x = minX; x <= maxX; x += step) {
      const hit = world.castRay(new RAPIER.Ray({ x, y: 40, z }, { x: 0, y: -1, z: 0 }), 80, true);
      if (!hit) miss += 1;
      else hits += 1;
    }
  }
  console.log("rays", hits, "miss", miss, "box", minX, maxX, minZ, maxZ);
  return miss;
}

const baked = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
for (let cz = -1; cz <= 2; cz += 1) {
  for (let cx = -2; cx <= 1; cx += 1) mountChunk(baked, cx, cz);
}
baked.step();
rayMisses(baked, -30, 30, -10, 40, 2);
rayMisses(baked, -2, 2, 5, 25, 0.25);
rayMisses(baked, -20, 20, 200, 360, 5);

function worstEdges(): void {
  let worst = 0;
  let where = "";
  for (let cz = -8; cz <= 7; cz += 1) {
    for (let cx = -8; cx <= 7; cx += 1) {
      const a = loadChunk(cx, cz);
      if (cx < 7) {
        const b = loadChunk(cx + 1, cz);
        for (let iz = 0; iz < a.rows; iz += 1) {
          const d = Math.abs((a.heights[iz * a.cols + (a.cols - 1)] ?? 0) - (b.heights[iz * b.cols] ?? 0));
          if (d > worst) {
            worst = d;
            where = `x ${cx}|${cx + 1} cz ${cz} iz ${iz} ${a.heights[iz * a.cols + (a.cols - 1)]} vs ${b.heights[iz * b.cols]}`;
          }
        }
      }
      if (cz < 7) {
        const b = loadChunk(cx, cz + 1);
        for (let ix = 0; ix < a.cols; ix += 1) {
          const d = Math.abs((a.heights[(a.rows - 1) * a.cols + ix] ?? 0) - (b.heights[ix] ?? 0));
          if (d > worst) {
            worst = d;
            where = `z ${cz}|${cz + 1} cx ${cx} ix ${ix}`;
          }
        }
      }
    }
  }
  console.log("worst edge", worst.toFixed(2), where);
}
worstEdges();

drive("car real parade", (world) => {
  mountChunk(world, -1, 0);
  mountChunk(world, 0, 0);
}, -8, 20, 8, 6);

drop("ramp", (world) => field(world, rows, cols, ramp, -250, 0, size), -125, 40, 6);

const cliff = flat.slice();
for (let iz = 0; iz < rows; iz += 1) {
  for (let ix = 12; ix < cols; ix += 1) cliff[iz * cols + ix] = -1.2;
}
drop("internal cliff", (world) => field(world, rows, cols, cliff, -250, 0, size), -250 + (12.2 / 25) * 250, 40, 6);
