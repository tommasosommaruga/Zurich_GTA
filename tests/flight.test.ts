import { describe, expect, it } from "vitest";
import {
  flightImpulse,
  planeInertia,
  planeMass,
  PLANE_GEAR_CLEARANCE,
  takeoffSpeed,
  type FlightSample,
} from "../src/vehicles/flight";

const mass = planeMass();
const inertia = planeInertia(mass);

function sample(patch: Partial<FlightSample>): FlightSample {
  return {
    mass,
    inertiaPitch: inertia.pitch,
    inertiaYaw: inertia.yaw,
    inertiaRoll: inertia.roll,
    forwardSpeed: 0,
    speed: 0,
    verticalSpeed: 0,
    lateralSpeed: 0,
    clearance: PLANE_GEAR_CLEARANCE,
    noseY: 0,
    rightY: 0,
    pitchRate: 0,
    yawRate: 0,
    rollRate: 0,
    gearDown: true,
    onWater: false,
    piloted: true,
    dt: 1 / 60,
    throttle: 0,
    rudder: 0,
    keyPitch: 0,
    keyRoll: 0,
    lookDx: 0,
    lookDy: 0,
    ...patch,
  };
}

describe("plane flight", () => {
  it("lifts off once airspeed passes rotation, even while the gear is still down", () => {
    const slow = flightImpulse(sample({ forwardSpeed: 8, speed: 8 }));
    const fast = flightImpulse(sample({
      forwardSpeed: takeoffSpeed() + 4,
      speed: takeoffSpeed() + 4,
      clearance: PLANE_GEAR_CLEARANCE,
    }));
    expect(slow.lift / (mass * (1 / 60))).toBeLessThan(3);
    expect(fast.airborne).toBe(false);
    expect(fast.lift / (mass * (1 / 60))).toBeGreaterThan(9.81);
  });

  it("pitches and rolls from the mouse by a visible angle in one step", () => {
    const step = flightImpulse(sample({ lookDx: 40, lookDy: -40 }));
    const pitchAngle = (step.pitch / inertia.pitch) * (1 / 60);
    const rollAngle = (step.roll / inertia.roll) * (1 / 60);
    expect(pitchAngle).toBeGreaterThan(0.12);
    expect(rollAngle).toBeLessThan(-0.12);
  });

  it("yaws on the ground when the rudder is held", () => {
    const step = flightImpulse(sample({ rudder: 1, clearance: PLANE_GEAR_CLEARANCE }));
    const yawAccel = step.yaw / inertia.yaw / (1 / 60);
    expect(step.airborne).toBe(false);
    expect(yawAccel).toBeLessThan(-4);
  });

  it("rolls instead of only yawing once it is airborne", () => {
    const step = flightImpulse(sample({ rudder: 1, clearance: 12, forwardSpeed: 40, speed: 40 }));
    expect(step.airborne).toBe(true);
    expect(step.roll / inertia.roll).toBeLessThan(0);
    expect(Math.abs(step.roll) / inertia.roll).toBeGreaterThan(Math.abs(step.yaw) / inertia.yaw);
  });

  it("climbs out of a square under full throttle before it has flying speed", () => {
    const step = flightImpulse(sample({
      throttle: 1,
      forwardSpeed: 0,
      clearance: PLANE_GEAR_CLEARANCE,
    }));
    expect(step.lift / (mass * (1 / 60))).toBeGreaterThan(40);
    expect(step.thrust / (mass * (1 / 60))).toBeGreaterThan(12);
    expect(step.thrust / (mass * (1 / 60))).toBeLessThan(24);
  });

  it("holds a parked plane up without thrusting it", () => {
    const step = flightImpulse(sample({
      piloted: false,
      clearance: PLANE_GEAR_CLEARANCE - 0.2,
      throttle: 1,
    }));
    expect(step.thrust).toBe(0);
    expect(step.gear / (mass * (1 / 60))).toBeGreaterThan(9.81);
  });
});
