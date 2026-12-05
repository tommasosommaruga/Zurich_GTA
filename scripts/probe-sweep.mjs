import { readFileSync } from "fs";
import RAPIER from "@dimforge/rapier3d-compat";

await RAPIER.init();
const TERRAIN = ((0x0002 & 0xffff) << 16) | 0xffff;
const WHEEL = ((0x0010 & 0xffff) << 16) | 0x0002;
const CHASSIS = (0x0010 & 0xffff) << 16;

function pack(rows, cols, rowMajor) {
  const packed = new Float32Array(rows * cols);
  for (let iz = 0; iz < rows; iz += 1) {
    for (let ix = 0; ix < cols; ix += 1) packed[ix * rows + iz] = rowMajor[iz * cols + ix] ?? 0;
  }
  return packed;
}

function mount(world, file) {
  const chunk = JSON.parse(readFileSync(file, "utf8"));
  const size = 250;
  const origin = { x: chunk.cx * size, z: chunk.cz * size };
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(origin.x + size / 2, 0, origin.z + size / 2));
  world.createCollider(
    RAPIER.ColliderDesc.heightfield(chunk.terrain.rows - 1, chunk.terrain.cols - 1, pack(chunk.terrain.rows, chunk.terrain.cols, chunk.terrain.heights), new RAPIER.Vector3(size, 1, size))
      .setFriction(1.35)
      .setCollisionGroups(TERRAIN),
    body,
  );
}

function trial(label, spec) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / 60;
  mount(world, "public/world/chunk_-1_0.json");
  mount(world, "public/world/chunk_1_1.json");
  world.step();
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spec.x, spec.y, spec.z)
      .setRotation({ x: 0, y: Math.sin(-spec.heading / 2), z: 0, w: Math.cos(-spec.heading / 2) })
      .setCanSleep(false)
      .setLinearDamping(0.18)
      .setAngularDamping(0.55),
  );
  const volume = 8 * spec.hx * spec.hy * spec.hz;
  world.createCollider(RAPIER.ColliderDesc.cuboid(spec.hx, spec.hy, spec.hz).setDensity(spec.mass / volume).setFriction(0.4).setCollisionGroups(CHASSIS), body);
  const vehicle = world.createVehicleController(body);
  vehicle.indexUpAxis = 1;
  vehicle.setIndexForwardAxis = 2;
  const direction = new RAPIER.Vector3(0, -1, 0);
  const axle = new RAPIER.Vector3(-1, 0, 0);
  spec.wheels.forEach((wheel, index) => {
    vehicle.addWheel(new RAPIER.Vector3(wheel.x, spec.hardY, wheel.z), direction, axle, spec.rest, wheel.radius);
    vehicle.setWheelSuspensionStiffness(index, spec.stiff);
    vehicle.setWheelSuspensionCompression(index, spec.comp);
    vehicle.setWheelSuspensionRelaxation(index, spec.relax);
    vehicle.setWheelMaxSuspensionTravel(index, spec.travel);
    vehicle.setWheelMaxSuspensionForce(index, spec.mass * spec.maxF);
    vehicle.setWheelFrictionSlip(index, spec.slip);
    vehicle.setWheelSideFrictionStiffness(index, spec.side);
  });
  const start = { x: spec.x, z: spec.z };
  let last = null;
  for (let i = 0; i < spec.steps; i += 1) {
    for (let w = 0; w < spec.wheels.length; w += 1) {
      const wheel = spec.wheels[w];
      vehicle.setWheelEngineForce(w, wheel.drive ? spec.engine : 0);
      vehicle.setWheelBrake(w, 0);
    }
    vehicle.updateVehicle(1 / 60, undefined, WHEEL);
    world.step();
    if (i === 89 || i === spec.steps - 1) {
      const t = body.translation();
      const v = body.linvel();
      const q = body.rotation();
      const yaw = -spec.heading;
      const noseX = Math.sin(yaw);
      const noseZ = -Math.cos(yaw);
      // heading quaternion is rotation -heading around Y. nose local -Z.
      const s = Math.sin(-spec.heading);
      const c = Math.cos(-spec.heading);
      const nx = -s;
      const nz = -c;
      let contacts = 0;
      for (let w = 0; w < vehicle.numWheels(); w += 1) if (vehicle.wheelIsInContact(w)) contacts += 1;
      const speed = v.x * nx + v.z * nz;
      last = {
        i,
        y: Number(t.y.toFixed(2)),
        speed: Number(speed.toFixed(2)),
        moved: Number(Math.hypot(t.x - start.x, t.z - start.z).toFixed(2)),
        contacts,
        up: Number((1 - 2 * (q.x * q.x + q.z * q.z)).toFixed(2)),
      };
      if (i === 89) console.log(label, "1.5s", last);
    }
  }
  console.log(label, "end", last);
}

const carWheels = [
  { x: -0.78, z: -1.35, radius: 0.34, drive: true },
  { x: 0.78, z: -1.35, radius: 0.34, drive: true },
  { x: -0.78, z: 1.25, radius: 0.34, drive: true },
  { x: 0.78, z: 1.25, radius: 0.34, drive: true },
];
const busWheels = [
  { x: -1.02, z: -3.8, radius: 0.48, drive: true },
  { x: 1.02, z: -3.8, radius: 0.48, drive: true },
  { x: -1.02, z: 0.2, radius: 0.48, drive: true },
  { x: 1.02, z: 0.2, radius: 0.48, drive: true },
  { x: -1.02, z: 3.9, radius: 0.48, drive: true },
  { x: 1.02, z: 3.9, radius: 0.48, drive: true },
];

trial("car-tuned", {
  x: -14.6, y: 4.02 + 1.05, z: 31.1, heading: 0,
  hx: 0.86, hy: 0.48, hz: 2.15, mass: 1280,
  hardY: -0.36, rest: 0.34, travel: 0.28, stiff: 22, comp: 2.4, relax: 3.4,
  maxF: 30, slip: 2.4, side: 1.4, engine: -6500, wheels: carWheels, steps: 100,
});

trial("bus-soft", {
  x: 444.8, y: 3.25 + 2.15, z: 286.3, heading: Math.PI / 2,
  hx: 1.25, hy: 1.35, hz: 5.8, mass: 6400,
  hardY: -1.15, rest: 0.62, travel: 0.48, stiff: 12, comp: 1.6, relax: 2.4,
  maxF: 40, slip: 3.2, side: 1.2, engine: -9000, wheels: busWheels, steps: 100,
});

trial("bus-current", {
  x: 444.8, y: 3.25 + 2.2, z: 286.3, heading: Math.PI / 2,
  hx: 1.25, hy: 1.35, hz: 5.8, mass: 11500,
  hardY: -0.05, rest: 0.7, travel: 0.32, stiff: 45, comp: 4.4, relax: 3.2,
  maxF: 18, slip: 1.5, side: 1.1, engine: -22000, wheels: [
    { x: -1.02, z: -3.8, radius: 0.48, drive: false },
    { x: 1.02, z: -3.8, radius: 0.48, drive: false },
    { x: -1.02, z: 0.2, radius: 0.48, drive: true },
    { x: 1.02, z: 0.2, radius: 0.48, drive: true },
    { x: -1.02, z: 3.9, radius: 0.48, drive: true },
    { x: 1.02, z: 3.9, radius: 0.48, drive: true },
  ], steps: 100,
});
