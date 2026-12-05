import type RAPIER from "@dimforge/rapier3d-compat";
import type * as THREE from "three";
import type { ControlState } from "../engine/Input";
import { assertNever } from "../utils/assertNever";
import { createBoat } from "./BoatController";
import { busGroundClearance, createBus } from "./BusController";
import { carGroundClearance, createCar } from "./CarController";
import { createPlane } from "./PlaneController";
import { PLANE_GEAR_CLEARANCE } from "./flight";
import { createTrain } from "./TrainController";
import type { RailSpline } from "./spline";
import type { VehicleContext, VehicleHandle, VehiclePose } from "./types";
import type { SpawnPoint, VehicleKind } from "../world/types";

export interface SpawnBundle {
  cars: SpawnPoint[];
  buses: SpawnPoint[];
  boats: SpawnPoint[];
  planes: SpawnPoint[];
  airport: { x: number; z: number; y: number; heading: number };
}

export class VehicleSystem {
  readonly vehicles: VehicleHandle[] = [];
  occupied: VehicleHandle | null = null;

  constructor(
    private readonly world: RAPIER.World,
    private readonly scene: THREE.Scene,
  ) {}

  spawnAll(spawns: SpawnBundle, rails: RailSpline[], ground: (x: number, z: number) => number): void {
    spawns.cars.forEach((spawn, index) => {
      const y = ground(spawn.x, spawn.z) + carGroundClearance();
      this.vehicles.push(createCar(this.world, this.scene, index, spawn.x, y, spawn.z, spawn.heading));
    });
    spawns.buses.forEach((spawn, index) => {
      const y = ground(spawn.x, spawn.z) + busGroundClearance();
      this.vehicles.push(createBus(this.world, this.scene, index, spawn.x, y, spawn.z, spawn.heading));
    });
    spawns.boats.forEach((spawn, index) => {
      this.vehicles.push(createBoat(this.world, this.scene, index, spawn.x, 0.7, spawn.z, spawn.heading));
    });
    spawns.planes.forEach((spawn, index) => {
      const y = spawn.onWater ? 1.15 : ground(spawn.x, spawn.z) + PLANE_GEAR_CLEARANCE;
      this.vehicles.push(createPlane(this.world, this.scene, index, spawn.x, y, spawn.z, spawn.heading));
    });
    this.vehicles.push(
      createPlane(this.world, this.scene, spawns.planes.length, spawns.airport.x, spawns.airport.y, spawns.airport.z, spawns.airport.heading),
    );
    const train = createTrain(this.world, this.scene, rails, 0);
    if (train) {
      train.update(0.016, null, {
        waterAt: () => null,
        sampleHeight: ground,
        nearBusStop: () => false,
        rails,
      });
      this.vehicles.push(train);
    }
  }

  nearest(x: number, y: number, z: number, maxDistance: number): VehicleHandle | null {
    let best: VehicleHandle | null = null;
    let bestDistance = maxDistance;
    for (const vehicle of this.vehicles) {
      const pose = vehicle.pose();
      const distance = Math.hypot(pose.x - x, pose.y - y, pose.z - z);
      if (distance < bestDistance) {
        best = vehicle;
        bestDistance = distance;
      }
    }
    return best;
  }

  enter(vehicle: VehicleHandle): void {
    this.occupied = vehicle;
    vehicle.enter();
  }

  exit(): { x: number; y: number; z: number } | null {
    if (!this.occupied) return null;
    const point = this.occupied.exitPoint();
    this.occupied = null;
    return point;
  }

  update(dt: number, input: ControlState | null, ctx: VehicleContext): void {
    for (const vehicle of this.vehicles) {
      vehicle.update(dt, vehicle === this.occupied ? input : null, ctx);
    }
  }

  pose(): VehiclePose | null {
    return this.occupied ? this.occupied.pose() : null;
  }

  blips(): Array<{ x: number; z: number; kind: VehicleKind }> {
    return this.vehicles.map((vehicle) => {
      const pose = vehicle.pose();
      return { x: pose.x, z: pose.z, kind: vehicle.kind };
    });
  }

  spawnNear(
    kind: "car" | "police" | "bus" | "boat" | "plane" | "train",
    x: number,
    z: number,
    heading: number,
    altitude: number,
    onWater: boolean,
    ground: (x: number, z: number) => number,
    rails: RailSpline[] = [],
  ): void {
    const index = this.vehicles.length + 1;
    const floor = ground(x, z);
    const flying = altitude > floor + 4;
    const y = flying
      ? altitude
      : kind === "car" || kind === "police"
        ? floor + carGroundClearance()
        : kind === "bus"
          ? floor + busGroundClearance()
          : kind === "plane"
            ? (onWater ? 1.15 : floor + PLANE_GEAR_CLEARANCE)
            : (onWater ? 0.7 : floor + 0.8);
    switch (kind) {
      case "car":
        this.vehicles.push(createCar(this.world, this.scene, index, x, y, z, heading));
        return;
      case "police":
        this.vehicles.push(
          createCar(this.world, this.scene, index, x, y, z, heading, {
            color: "#f4f7fb",
            accent: "#15468a",
            isPolice: true,
          }),
        );
        return;
      case "bus":
        this.vehicles.push(createBus(this.world, this.scene, index, x, y, z, heading));
        return;
      case "boat":
        this.vehicles.push(createBoat(this.world, this.scene, index, x, y, z, heading));
        return;
      case "plane":
        this.vehicles.push(createPlane(this.world, this.scene, index, x, y, z, heading));
        return;
      case "train": {
        const train = createTrain(this.world, this.scene, rails, 0);
        if (train) {
          train.update(0.016, null, {
            waterAt: () => null,
            sampleHeight: ground,
            nearBusStop: () => false,
            rails,
          });
          this.vehicles.push(train);
        }
        return;
      }
      default:
        assertNever(kind);
    }
  }

  kindLabel(kind: VehicleKind): string {
    switch (kind) {
      case "car":
        return "Car";
      case "bus":
        return "VBZ bus";
      case "train":
        return "SBB train";
      case "boat":
        return "Lake boat";
      case "plane":
        return "Plane";
      default:
        return assertNever(kind);
    }
  }
}
