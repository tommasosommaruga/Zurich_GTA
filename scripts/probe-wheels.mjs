import RAPIER from "@dimforge/rapier3d-compat";

await RAPIER.init();

const GROUP_TERRAIN = 0x0002;
const GROUP_VEHICLE = 0x0010;
const interaction = (membership, filter) => ((membership & 0xffff) << 16) | (filter & 0xffff);
const CHASSIS = interaction(GROUP_VEHICLE, 0);
const WHEEL = interaction(GROUP_VEHICLE, GROUP_TERRAIN);
const TERRAIN = interaction(GROUP_TERRAIN, 0xffff);

function makeWorld() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / 60;
  return world;
}

function addGround(world, y) {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, y, 0));
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(80, 0.5, 80).setCollisionGroups(TERRAIN),
    body,
  );
}

function addHeightfield(world, height) {
  const rows = 8;
  const cols = 8;
  const packed = new Float32Array(rows * cols);
  packed.fill(height);
  const size = 40;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0, 0));
  world.createCollider(
    RAPIER.ColliderDesc.heightfield(rows - 1, cols - 1, packed, new RAPIER.Vector3(size, 1, size))
      .setCollisionGroups(TERRAIN),
    body,
  );
}

function addCar(world, mass, y, rest, radius, halfY, stiffness, engine) {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(0, y, 0).setCanSleep(false).setCcdEnabled(true),
  );
  const volume = 8 * 0.86 * halfY * 2.15;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.86, halfY, 2.15).setDensity(mass / volume).setCollisionGroups(CHASSIS),
    body,
  );
  const vehicle = world.createVehicleController(body);
  vehicle.indexUpAxis = 1;
  vehicle.setIndexForwardAxis = 2;
  const wheels = [
    [-0.78, -1.35, false],
    [0.78, -1.35, false],
    [-0.78, 1.25, true],
    [0.78, 1.25, true],
  ];
  const direction = new RAPIER.Vector3(0, -1, 0);
  const axle = new RAPIER.Vector3(-1, 0, 0);
  wheels.forEach((wheel, index) => {
    vehicle.addWheel(new RAPIER.Vector3(wheel[0], -0.05, wheel[1]), direction, axle, rest, radius);
    vehicle.setWheelSuspensionStiffness(index, stiffness);
    vehicle.setWheelSuspensionCompression(index, 4.4);
    vehicle.setWheelSuspensionRelaxation(index, 3.2);
    vehicle.setWheelMaxSuspensionTravel(index, 0.32);
    vehicle.setWheelMaxSuspensionForce(index, mass * 18);
    vehicle.setWheelFrictionSlip(index, 1.5);
    vehicle.setWheelSideFrictionStiffness(index, 1.1);
    if (wheel[2]) vehicle.setWheelEngineForce(index, engine);
  });
  return { body, vehicle };
}

function run(label, setup) {
  const world = makeWorld();
  setup.ground(world);
  const { body, vehicle } = addCar(
    world,
    setup.mass,
    setup.y,
    setup.rest,
    setup.radius,
    setup.halfY,
    setup.stiffness,
    setup.engine ?? 0,
  );
  const samples = [];
  for (let i = 0; i < setup.steps; i += 1) {
    vehicle.updateVehicle(1 / 60, undefined, WHEEL);
    world.step();
    if (i % setup.every === 0 || i === setup.steps - 1) {
      const t = body.translation();
      const v = body.linvel();
      let contacts = 0;
      let force = 0;
      let length = 0;
      for (let w = 0; w < vehicle.numWheels(); w += 1) {
        if (vehicle.wheelIsInContact(w)) contacts += 1;
        force += vehicle.wheelSuspensionForce(w) ?? 0;
        length += vehicle.wheelSuspensionLength(w) ?? 0;
      }
      samples.push({
        i,
        y: Number(t.y.toFixed(3)),
        vy: Number(v.y.toFixed(2)),
        vx: Number(v.x.toFixed(2)),
        vz: Number(v.z.toFixed(2)),
        contacts,
        force: Math.round(force),
        length: Number((length / vehicle.numWheels()).toFixed(3)),
      });
    }
  }
  console.log(label, JSON.stringify(samples));
}

run("flat-car", {
  ground: (w) => addGround(w, -0.5),
  mass: 1350,
  y: 1.3,
  rest: 0.46,
  radius: 0.34,
  halfY: 0.48,
  stiffness: 32,
  steps: 180,
  every: 30,
});

run("flat-bus", {
  ground: (w) => addGround(w, -0.5),
  mass: 11500,
  y: 2.2,
  rest: 0.7,
  radius: 0.48,
  halfY: 1.35,
  stiffness: 45,
  engine: -22000,
  steps: 120,
  every: 20,
});

run("hf-5", {
  ground: (w) => addHeightfield(w, 5),
  mass: 1350,
  y: 6.3,
  rest: 0.46,
  radius: 0.34,
  halfY: 0.48,
  stiffness: 32,
  steps: 180,
  every: 45,
});

const world = makeWorld();
addHeightfield(world, 5);
world.step();
const hit = world.castRay(
  new RAPIER.Ray({ x: 0, y: 20, z: 0 }, { x: 0, y: -1, z: 0 }),
  40,
  true,
  undefined,
  TERRAIN,
);
console.log("heightfield ray", hit ? { toi: hit.toi, y: 20 - hit.toi } : null);
