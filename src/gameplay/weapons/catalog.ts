import { assertNever } from "../../utils/assertNever";
import type { BlastTier, WeaponDef, WeaponId } from "./types";

export const WEAPON_CATALOG: readonly WeaponDef[] = [
  {
    id: "fists",
    label: "Fists",
    delivery: "melee",
    blast: "none",
    flattensBuildings: false,
    spreadDeg: 0,
    pellets: 1,
    muzzleSpeed: 0,
    fireInterval: 0.28,
  },
  {
    id: "pistol",
    label: "Pistol",
    delivery: "hitscan",
    blast: "none",
    flattensBuildings: false,
    spreadDeg: 1.2,
    pellets: 1,
    muzzleSpeed: 420,
    fireInterval: 0.22,
  },
  {
    id: "smg",
    label: "SMG",
    delivery: "hitscan",
    blast: "none",
    flattensBuildings: false,
    spreadDeg: 3.5,
    pellets: 1,
    muzzleSpeed: 380,
    fireInterval: 0.08,
  },
  {
    id: "assault_rifle",
    label: "Assault Rifle",
    delivery: "hitscan",
    blast: "none",
    flattensBuildings: false,
    spreadDeg: 2,
    pellets: 1,
    muzzleSpeed: 520,
    fireInterval: 0.11,
  },
  {
    id: "shotgun",
    label: "Shotgun",
    delivery: "hitscan",
    blast: "none",
    flattensBuildings: false,
    spreadDeg: 8,
    pellets: 7,
    muzzleSpeed: 320,
    fireInterval: 0.7,
  },
  {
    id: "sniper",
    label: "Sniper",
    delivery: "hitscan",
    blast: "none",
    flattensBuildings: false,
    spreadDeg: 0.15,
    pellets: 1,
    muzzleSpeed: 700,
    fireInterval: 1.1,
  },
  {
    id: "rocket",
    label: "Rocket",
    delivery: "projectile",
    blast: "rocket",
    flattensBuildings: true,
    spreadDeg: 0,
    pellets: 1,
    muzzleSpeed: 55,
    fireInterval: 1.4,
  },
  {
    id: "grenade",
    label: "Grenade",
    delivery: "thrown",
    blast: "grenade",
    flattensBuildings: false,
    spreadDeg: 0,
    pellets: 1,
    muzzleSpeed: 18,
    fireInterval: 0.9,
  },
  {
    id: "sticky",
    label: "Sticky Bomb",
    delivery: "thrown",
    blast: "grenade",
    flattensBuildings: false,
    spreadDeg: 0,
    pellets: 1,
    muzzleSpeed: 14,
    fireInterval: 0.6,
  },
  {
    id: "bomb_he",
    label: "HE Bomb",
    delivery: "bomb",
    blast: "bomb_he",
    flattensBuildings: true,
    spreadDeg: 0,
    pellets: 1,
    muzzleSpeed: 8,
    fireInterval: 0.85,
  },
  {
    id: "bomb_cluster",
    label: "Cluster Bomb",
    delivery: "bomb",
    blast: "cluster",
    flattensBuildings: true,
    spreadDeg: 0,
    pellets: 1,
    muzzleSpeed: 8,
    fireInterval: 1.1,
  },
  {
    id: "nuke",
    label: "Nuclear Bomb",
    delivery: "bomb",
    blast: "nuke",
    flattensBuildings: true,
    spreadDeg: 0,
    pellets: 1,
    muzzleSpeed: 6,
    fireInterval: 2.5,
  },
];

const BY_ID = new Map<WeaponId, WeaponDef>(WEAPON_CATALOG.map((weapon) => [weapon.id, weapon]));

const BLAST_RADIUS: Record<Exclude<BlastTier, "none">, number> = {
  grenade: 8,
  rocket: 28,
  bomb_he: 28,
  cluster: 18,
  nuke: 220,
};

export function weaponById(id: WeaponId): WeaponDef {
  const weapon = BY_ID.get(id);
  if (!weapon) throw new Error(`Unknown weapon ${id}`);
  return weapon;
}

export function blastRadius(tier: BlastTier): number {
  switch (tier) {
    case "none":
      return 0;
    case "grenade":
    case "rocket":
    case "bomb_he":
    case "cluster":
    case "nuke":
      return BLAST_RADIUS[tier];
    default:
      return assertNever(tier);
  }
}
