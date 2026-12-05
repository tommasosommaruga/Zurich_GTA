import type { ControlState } from "../engine/Input";
import type { RailSpline } from "./spline";
import type { VehicleKind } from "../world/types";
import type * as THREE from "three";

export interface VehiclePose {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  nose: THREE.Vector3;
}

export interface VehicleTuning {
  accelMult: number;
  topSpeedMult: number;
  gripMult: number;
  steerMult: number;
  arcade: boolean;
}

export interface VehicleContext {
  waterAt(x: number, z: number): number | null;
  sampleHeight(x: number, z: number): number;
  nearBusStop(x: number, z: number): boolean;
  rails: RailSpline[];
  tuning?: VehicleTuning;
}

export interface VehicleHandle {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly group: THREE.Group;
  readonly body: { translation(): { x: number; y: number; z: number } };
  /** Wheels currently touching the ground. Omitted for vehicles that are not raycast. */
  wheelContacts?: number;
  enter(): void;
  exitPoint(): { x: number; y: number; z: number };
  update(dt: number, input: ControlState | null, ctx: VehicleContext): void;
  pose(): VehiclePose;
  prompt(ctx: VehicleContext): string;
  /** Under-fuselage release point for bombs. Plane only. */
  bombBay?(): { x: number; y: number; z: number; vx: number; vy: number; vz: number };
  /** True for the step a plane was put back on its parking spot. */
  recovered?: boolean;
  resetUpright(): void;
  dispose(): void;
}
