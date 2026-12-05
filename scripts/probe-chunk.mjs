import { readFileSync } from "fs";
import RAPIER from "@dimforge/rapier3d-compat";

await RAPIER.init();

const GROUP_TERRAIN = 0x0002;
const GROUP_VEHICLE = 0x0010;
const interaction = (membership, filter) => ((membership & 0xffff) << 16) | (filter & 0xffff);
const TERRAIN = interaction(GROUP_TERRAIN, 0xffff);
const WHEEL = interaction(GROUP_VEHICLE, GROUP_TERRAIN);
const CHASSIS = interaction(GROUP_VEHICLE, 0);

function pack(rows, cols, rowMajor) {
  const packed = new Float32Array(rows * cols);
  for (let iz = 0; iz < rows; iz += 1) {
    for (let ix = 0; ix < cols; ix += 1) {
      packed[ix * rows + iz] = rowMajor[iz * cols + ix] ?? 0;
    }
  }
  return packed;
}

function sample(rows, cols, rowMajor, fx, fz) {
  const x = Math.max(0, Math.min(cols - 1.001, fx));
  const z = Math.max(0, Math.min(rows - 1.001, fz));
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = x - x0;
  const tz = z - z0;
  const x1 = Math.min(cols - 1, x0 + 1);
  const z1 = Math.min(rows - 1, z0 + 1);
  const h00 = rowMajor[z0 * cols + x0] ?? 0;
  const h10 = rowMajor[z0 * cols + x1] ?? 0;
  const h01 = rowMajor[z1 * cols + x0] ?? 0;
  const h11 = rowMajor[z1 * cols + x1] ?? 0;
  return h00 + (h10 - h00) * tx + (h01 + (h11 - h01) * tx - (h00 + (h10 - h00) * tx)) * tz;
}

function mount(world, file) {
  const chunk = JSON.parse(readFileSync(file, "utf8"));
  const size = 250;
  const origin = { x: chunk.cx * size, z: chunk.cz * size };
  const packed = pack(chunk.terrain.rows, chunk.terrain.cols, chunk.terrain.heights);
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(origin.x + size / 2, 0, origin.z + size / 2),
  );
  world.createCollider(
    RAPIER.ColliderDesc.heightfield(
      chunk.terrain.rows - 1,
      chunk.terrain.cols - 1,
      packed,
      new RAPIER.Vector3(size, 1, size),
    ).setCollisionGroups(TERRAIN),
    body,
  );
  return { chunk, origin, size };
}

function rayY(world, x, z) {
  const hit = world.castRay(
    new RAPIER.Ray({ x, y: 40, z }, { x: 0, y: -1, z: 0 }),
    80,
    true,
    undefined,
    TERRAIN,
  );
  if (!hit) return null;
  const toi = hit.timeOfImpact ?? hit.toi;
  return Number((40 - toi).toFixed(3));
}

const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.timestep = 1 / 60;
const a = mount(world, "public/world/chunk_-1_0.json");
const b = mount(world, "public/world/chunk_1_1.json");
world.step();

const points = [
  ["car0", -14.6, 31.1, a],
  ["car2", -4.6, 1.1, a],
  ["player", -22.6, 23.1, a],
  ["bus", 444.8, 286.3, b],
];
for (const [name, x, z, mounted] of points) {
  const { chunk, origin, size } = mounted;
  const fx = ((x - origin.x) / size) * (chunk.terrain.cols - 1);
  const fz = ((z - origin.z) / size) * (chunk.terrain.rows - 1);
  const sampled = sample(chunk.terrain.rows, chunk.terrain.cols, chunk.terrain.heights, fx, fz);
  console.log(name, { sampled: Number(sampled.toFixed(3)), ray: rayY(world, x, z) });
}

function drop(world, x, y, z, mass, halfY, rest, radius, stiffness, wheels, engine) {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setCanSleep(false),
  );
  const volume = 8 * 0.9 * halfY * 2;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.9, halfY, 2).setDensity(mass / volume).setCollisionGroups(CHASSIS),
    body,
  );
  const vehicle = world.createVehicleController(body);
  vehicle.indexUpAxis = 1;
  vehicle.setIndexForwardAxis = 2;
  const direction = new RAPIER.Vector3(0, -1, 0);
  const axle = new RAPIER.Vector3(-1, 0, 0);
  wheels.forEach((wheel, index) => {
    vehicle.addWheel(new RAPIER.Vector3(wheel.x, -0.05, wheel.z), direction, axle, rest, radius);
    vehicle.setWheelSuspensionStiffness(index, stiffness);
    vehicle.setWheelMaxSuspensionTravel(index, 0.35);
    vehicle.setWheelMaxSuspensionForce(index, mass * 40);
    vehicle.setWheelFrictionSlip(index, 2);
    vehicle.setWheelSuspensionCompression(index, 2.2);
    vehicle.setWheelSuspensionRelaxation(index, 2.8);
    if (wheel.drive) vehicle.setWheelEngineForce(index, engine);
  });
  return { body, vehicle };
}

const carWheels = [
  { x: -0.78, z: -1.35, drive: false },
  { x: 0.78, z: -1.35, drive: false },
  { x: -0.78, z: 1.25, drive: true },
  { x: 0.78, z: 1.25, drive: true },
];
const busWheels = [
  { x: -1.02, z: -3.8, drive: false },
  { x: 1.02, z: -3.8, drive: false },
  { x: -1.02, z: 0.2, drive: true },
  { x: 1.02, z: 0.2, drive: true },
  { x: -1.02, z: 3.9, drive: true },
  { x: 1.02, z: 3.9, drive: true },
];

const car = drop(world, -14.6, 3.9 + 1.3, 31.1, 1350, 0.48, 0.46, 0.34, 32, carWheels, -7500);
const bus = drop(world, 444.8, 3.58 + 2.2, 286.3, 11500, 1.35, 0.7, 0.48, 45, busWheels, -22000);

for (let i = 0; i < 150; i += 1) {
  car.vehicle.updateVehicle(1 / 60, undefined, WHEEL);
  bus.vehicle.updateVehicle(1 / 60, undefined, WHEEL);
  world.step();
  if (i % 30 === 29) {
    const ct = car.body.translation();
    const cv = car.body.linvel();
    const bt = bus.body.translation();
    const bv = bus.body.linvel();
    const contacts = (v) => {
      let n = 0;
      for (let w = 0; w < v.numWheels(); w += 1) if (v.wheelIsInContact(w)) n += 1;
      return n;
    };
    console.log("t", i, {
      car: { y: Number(ct.y.toFixed(2)), v: Number(Math.hypot(cv.x, cv.z).toFixed(2)), c: contacts(car.vehicle) },
      bus: { y: Number(bt.y.toFixed(2)), v: Number(Math.hypot(bv.x, bv.z).toFixed(2)), c: contacts(bus.vehicle) },
    });
  }
}
