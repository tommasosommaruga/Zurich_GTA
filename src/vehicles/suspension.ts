/** Rapier applies `stiffness * (restLength - length) * chassisMass` on each wheel. */
export const SUSPENSION_GRAVITY = 9.81;

export interface SuspensionGeometry {
  hardpointY: number;
  restLength: number;
  radius: number;
  stiffness: number;
  wheelCount: number;
}

/** Spring compression, in meters, when every wheel carries an equal share of the weight. */
export function equilibriumCompression(
  stiffness: number,
  wheelCount: number,
  gravity = SUSPENSION_GRAVITY,
): number {
  return gravity / (stiffness * wheelCount);
}

/** Fraction of the vehicle weight one fully compressed wheel can hold. Below 1, it cannot solo. */
export function soloSupport(stiffness: number, travel: number, gravity = SUSPENSION_GRAVITY): number {
  return (stiffness * travel) / gravity;
}

/** Chassis origin height above the ground when the springs have settled on flat ground. */
export function rideHeight(geometry: SuspensionGeometry, gravity = SUSPENSION_GRAVITY): number {
  const length = geometry.restLength - equilibriumCompression(geometry.stiffness, geometry.wheelCount, gravity);
  return -geometry.hardpointY + length + geometry.radius;
}

/** How far below the chassis origin a wheel ray can reach (rest length plus radius). */
export function rayReach(geometry: Pick<SuspensionGeometry, "hardpointY" | "restLength" | "radius">): number {
  return -geometry.hardpointY + geometry.restLength + geometry.radius;
}

/**
 * Spawn this far above the sampled ground.
 * The extra 8 cm is inside the ray reach, so the wheels touch on the first cast.
 */
export function spawnClearance(geometry: SuspensionGeometry): number {
  return rideHeight(geometry) + 0.08;
}
