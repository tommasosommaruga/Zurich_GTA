/** Arcade flight forces for the seaplane. Impulses are N·s and N·m·s. */

export const PLANE_HALF = { x: 0.7, y: 0.45, z: 2.8 };
export const PLANE_DENSITY = 48;
/** Body origin above the surface when the gear is just touching. */
export const PLANE_GEAR_CLEARANCE = 1.15;

const GRAVITY = 9.81;
const LIFT_COEFF = 0.04;
const LIFT_CAP = 22;
const THRUST_ACCEL = 36;
const RATE_RESPONSE = 0.12;
const MOUSE_PITCH = 0.0045;
const MOUSE_ROLL = 0.005;
const KEY_PITCH = 1.15;
const KEY_ROLL = 1.7;
const GROUND_YAW = 1.2;
const AIR_YAW = 0.4;

export function planeMass(): number {
  return PLANE_DENSITY * 8 * PLANE_HALF.x * PLANE_HALF.y * PLANE_HALF.z;
}

/** Principal moments of a uniform cuboid: pitch X, yaw Y, roll Z. */
export function planeInertia(mass: number): { pitch: number; yaw: number; roll: number } {
  const x = PLANE_HALF.x * 2;
  const y = PLANE_HALF.y * 2;
  const z = PLANE_HALF.z * 2;
  return {
    pitch: (mass / 12) * (y * y + z * z),
    yaw: (mass / 12) * (x * x + z * z),
    roll: (mass / 12) * (x * x + y * y),
  };
}

export interface FlightSample {
  mass: number;
  inertiaPitch: number;
  inertiaYaw: number;
  inertiaRoll: number;
  forwardSpeed: number;
  speed: number;
  verticalSpeed: number;
  lateralSpeed: number;
  clearance: number;
  noseY: number;
  rightY: number;
  pitchRate: number;
  yawRate: number;
  rollRate: number;
  gearDown: boolean;
  onWater: boolean;
  piloted: boolean;
  dt: number;
  throttle: number;
  rudder: number;
  keyPitch: number;
  keyRoll: number;
  lookDx: number;
  lookDy: number;
}

export interface FlightImpulse {
  thrust: number;
  lift: number;
  /** Impulse opposing each m/s of velocity. */
  drag: number;
  /** World-up impulse from the gear or the belly. */
  gear: number;
  /** Impulse opposing each m/s of sideways slip. Zero in the air. */
  grip: number;
  /** Buoyancy impulse, world up. */
  water: number;
  pitch: number;
  yaw: number;
  roll: number;
  airborne: boolean;
}

function rateImpulse(inertia: number, current: number, target: number, dt: number): number {
  return inertia * ((target - current) / RATE_RESPONSE) * dt;
}

export function flightImpulse(sample: FlightSample): FlightImpulse {
  const dt = Math.max(sample.dt, 1e-4);
  const airborne = sample.clearance > (sample.gearDown ? 2.6 : 1.15);
  const airspeed = Math.max(0, Math.min(sample.forwardSpeed, 80));
  // Lift depends on airspeed, including while the wheels are still on the ground.
  // A throttle boost below the rooftops lets the plane climb out of a city square
  // before the nose has room to build flying speed.
  const climbingOut = sample.piloted
    && sample.gearDown
    && sample.throttle > 0
    && sample.forwardSpeed < 28
    && sample.clearance < 40;
  const boost = climbingOut ? 55 * Math.max(0, 1 - sample.clearance / 40) : 0;
  const liftAccel = Math.min(LIFT_CAP, airspeed * airspeed * LIFT_COEFF) + boost;
  const linearDrag = airborne ? 0.06 : 0.18;
  const quadraticDrag = airborne ? 0.0038 : 0.003;
  let drag = sample.mass * (linearDrag + quadraticDrag * sample.speed) * dt;
  const thrustAccel = climbingOut ? 18 : THRUST_ACCEL;
  const thrust = sample.piloted ? sample.mass * Math.max(0, sample.throttle) * thrustAccel * dt : 0;
  if (sample.piloted && sample.throttle < 0) drag += sample.mass * 2.2 * dt;

  let gear = 0;
  let water = 0;
  let grip = 0;
  if (sample.onWater && sample.clearance < 1.8) {
    const depth = Math.max(0, 0.85 - sample.clearance);
    water = sample.mass * (depth * 42 - sample.verticalSpeed * 6) * dt;
  } else if (!airborne) {
    const rest = sample.gearDown ? PLANE_GEAR_CLEARANCE : 0.62;
    const sink = rest - sample.clearance;
    const spring = Math.max(0, sink) * (sample.gearDown ? 140 : 70);
    const rising = sample.verticalSpeed > 0.4;
    const damp = -sample.verticalSpeed * (rising ? 2 : 8);
    gear = sample.mass * (spring + damp) * dt;
    if (sample.gearDown) grip = sample.mass * 5 * dt;
  }

  let pitch = 0;
  let yaw = 0;
  let roll = 0;
  if (sample.piloted) {
    const pitchTarget = sample.keyPitch * KEY_PITCH - sample.noseY * (airborne ? 0.55 : 4);
    const rollStick = airborne ? -(sample.rudder + sample.keyRoll) : 0;
    const rollTarget = rollStick * KEY_ROLL - sample.rightY * (airborne ? 1.3 : 8);
    // Positive yaw about body up swings the nose toward -X, so a right rudder is negative yaw.
    const yawCommand = airborne ? sample.rudder * AIR_YAW : (sample.rudder + sample.keyRoll) * GROUND_YAW;
    const yawTarget = -yawCommand + (airborne ? sample.rightY * 0.85 : 0);
    pitch = rateImpulse(sample.inertiaPitch, sample.pitchRate, pitchTarget, dt);
    yaw = rateImpulse(sample.inertiaYaw, sample.yawRate, yawTarget, dt);
    roll = rateImpulse(sample.inertiaRoll, sample.rollRate, rollTarget, dt);
    // Mouse is a displacement for this step, not a force. Impulse = I * angle / dt
    // so the solver turns the nose by that angle over this timestep.
    pitch += (sample.inertiaPitch * (-sample.lookDy * MOUSE_PITCH)) / dt;
    roll += (sample.inertiaRoll * (-sample.lookDx * MOUSE_ROLL)) / dt;
  } else if (!airborne) {
    pitch = rateImpulse(sample.inertiaPitch, sample.pitchRate, -sample.noseY * 3, dt);
    roll = rateImpulse(sample.inertiaRoll, sample.rollRate, -sample.rightY * 3, dt);
  }

  return {
    thrust,
    lift: sample.mass * liftAccel * dt,
    drag,
    gear,
    grip,
    water,
    pitch,
    yaw,
    roll,
    airborne,
  };
}

export function takeoffSpeed(): number {
  return Math.sqrt(GRAVITY / LIFT_COEFF);
}
