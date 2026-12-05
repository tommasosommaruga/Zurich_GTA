export type GameMode = "arcade" | "survival";

export type WeaponId =
  | "fists"
  | "pistol"
  | "smg"
  | "assault_rifle"
  | "shotgun"
  | "sniper"
  | "rocket"
  | "grenade"
  | "sticky"
  | "bomb_he"
  | "bomb_cluster"
  | "nuke";

export type BlastTier = "none" | "grenade" | "rocket" | "bomb_he" | "cluster" | "nuke";

export type WeaponDelivery = "melee" | "hitscan" | "projectile" | "thrown" | "bomb";

export interface WeaponDef {
  id: WeaponId;
  label: string;
  delivery: WeaponDelivery;
  blast: BlastTier;
  flattensBuildings: boolean;
  /** Degrees; 0 for single shot. */
  spreadDeg: number;
  pellets: number;
  muzzleSpeed: number;
  fireInterval: number;
}
