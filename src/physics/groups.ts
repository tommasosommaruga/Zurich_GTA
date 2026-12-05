export const GROUP_PLAYER = 0x0001;
export const GROUP_TERRAIN = 0x0002;
export const GROUP_BUILDING = 0x0004;
export const GROUP_PROP = 0x0008;
export const GROUP_VEHICLE = 0x0010;
export const GROUP_SENSOR = 0x0020;

/** Rapier packs membership in the high 16 bits and the filter mask in the low 16. */
export function interaction(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export const PLAYER_FILTER = interaction(
  GROUP_PLAYER,
  GROUP_TERRAIN | GROUP_BUILDING | GROUP_PROP | GROUP_VEHICLE,
);

export const VEHICLE_FILTER = interaction(
  GROUP_VEHICLE,
  GROUP_TERRAIN | GROUP_BUILDING | GROUP_PROP | GROUP_VEHICLE | GROUP_PLAYER,
);

/** Chassis ignores the ground so the wheels, not the body, carry the car. */
export const CHASSIS_FILTER = interaction(
  GROUP_VEHICLE,
  GROUP_BUILDING | GROUP_PROP | GROUP_VEHICLE | GROUP_PLAYER,
);

/** Climb-out ignores streets and walls so a plane can leave a tight square. */
export const PLANE_HOP_FILTER = interaction(GROUP_VEHICLE, GROUP_VEHICLE | GROUP_PLAYER);

export const VEHICLE_WHEEL_FILTER = interaction(GROUP_VEHICLE, GROUP_TERRAIN);

export const BOAT_FLOAT_FILTER = interaction(
  GROUP_VEHICLE,
  GROUP_BUILDING | GROUP_PROP | GROUP_VEHICLE | GROUP_PLAYER,
);

export const PROP_FILTER = interaction(
  GROUP_PROP,
  GROUP_TERRAIN | GROUP_BUILDING | GROUP_PROP | GROUP_VEHICLE | GROUP_PLAYER,
);

export const SENSOR_FILTER = interaction(GROUP_SENSOR, GROUP_PLAYER | GROUP_VEHICLE);
