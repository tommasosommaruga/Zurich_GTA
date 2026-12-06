import { describe, expect, it } from "vitest";
import { busGroundClearance } from "../src/vehicles/BusController";
import { carGroundClearance } from "../src/vehicles/CarController";
import {
  equilibriumCompression,
  rayReach,
  rideHeight,
  soloSupport,
  spawnClearance,
  SUSPENSION_GRAVITY,
  type SuspensionGeometry,
} from "../src/vehicles/suspension";

const car: SuspensionGeometry & { travel: number; halfY: number } = {
  hardpointY: -0.34,
  restLength: 0.36,
  radius: 0.34,
  stiffness: 28,
  wheelCount: 4,
  travel: 0.32,
  halfY: 0.48,
};

const bus: SuspensionGeometry & { travel: number; halfY: number } = {
  hardpointY: -1.15,
  restLength: 0.62,
  radius: 0.48,
  stiffness: 12,
  wheelCount: 6,
  travel: 0.48,
  halfY: 1.35,
};

describe("wheel suspension", () => {
  it("shares the car's weight across four wheels without burying the body", () => {
    const compression = equilibriumCompression(car.stiffness, car.wheelCount);
    expect(compression).toBeCloseTo(SUSPENSION_GRAVITY / (car.stiffness * car.wheelCount), 5);
    const ride = rideHeight(car);
    expect(ride).toBeCloseTo(-car.hardpointY + car.restLength - compression + car.radius, 5);
    expect(ride - car.halfY).toBeGreaterThan(0.35);
    expect(soloSupport(car.stiffness, car.travel)).toBeLessThan(1);
    expect(soloSupport(car.stiffness, car.travel) * 2).toBeGreaterThan(1);
  });

  it("keeps the bus belly above the road and unable to perch on one wheel", () => {
    const ride = rideHeight(bus);
    expect(ride - bus.halfY).toBeGreaterThan(0.5);
    expect(soloSupport(bus.stiffness, bus.travel)).toBeLessThan(1);
    expect(soloSupport(bus.stiffness, bus.travel) * 2).toBeGreaterThan(1);
  });

  it("spawns inside the wheel ray so the first cast meets the ground", () => {
    expect(carGroundClearance()).toBeCloseTo(spawnClearance(car), 5);
    expect(busGroundClearance()).toBeCloseTo(spawnClearance(bus), 5);
    expect(rayReach(car)).toBeGreaterThan(spawnClearance(car));
    expect(rayReach(bus)).toBeGreaterThan(spawnClearance(bus));
  });
});
