# Weapons, Bombs & Nuclear Rubble — Design

**Date:** 2026-12-05  
**Status:** Approved for planning (arcade pass)  
**Out of scope:** Survival mode (different settings) — deferred to a later prompt

## Goal

Add a GTA-style combat arsenal with a circular weapon wheel, usable everywhere (on foot, cars, plane). Bombs drop from the plane or the player. The nuclear bomb creates a large district blast that leaves only **macerie** (rubble) inside its radius.

## Decisions locked

| Topic | Choice |
| --- | --- |
| Selection UI | Hold key → circular weapon wheel → mouse pick |
| Wheel highlight | Selection ring around the active slot (no special “army” gun) |
| Loadout | Large GTA-style set |
| Nuke scope | Huge blast radius around impact; rubble only inside that zone |
| Availability | Full arsenal everywhere (foot / car / plane) |
| Ammo (arcade) | Unlimited |
| Survival | Not designed here; leave a `GameMode` hook only |

## Architecture

Two systems owned by `Game`:

1. **`WeaponSystem`** — catalog, inventory selection, wheel UI, firing / throwing / dropping, projectiles & bombs  
2. **`DestructionSystem`** — blast application: convert destructibles in radius to rubble, remove colliders, FX

```
Input (wheel hold, fire)
  → WeaponSystem.select / fire
  → Projectile or Bomb entity
  → hit / fuse / impact
  → DestructionSystem.applyBlast(center, radius, tier)
  → rubble + collider teardown + FX
```

Arcade mode is the only implemented economy: every weapon always available, unlimited ammo. Survival will later override economy via a mode flag; do not implement survival rules in this pass.

## Weapon catalog

| Id | Kind | Primary use |
| --- | --- | --- |
| `fists` | melee | Existing punch (Q / LMB when selected) |
| `pistol` | hitscan / short projectile | On-foot / drive-by |
| `smg` | rapid projectile | On-foot / drive-by |
| `assault_rifle` | projectile | On-foot / drive-by |
| `shotgun` | spread pellets | Close range |
| `sniper` | long-range projectile | Precision |
| `rocket` | explosive projectile | Local blast |
| `grenade` | thrown fuse bomb | Short fuse |
| `sticky` | thrown sticky bomb | Detonate on timer / second press |
| `bomb_he` | free-fall / throw bomb | Medium blast |
| `bomb_cluster` | free-fall / throw bomb | Several sub-blasts |
| `nuke` | free-fall / throw bomb | District blast → macerie |

Plane: if a bomb / nuke / rocket is selected, primary fire **releases from under the fuselage** with the plane’s forward velocity. Otherwise guns fire along aim.

## Controls

| Action | Binding |
| --- | --- |
| Open weapon wheel | Hold `Tab` |
| Pick weapon | Mouse aim at slot; release `Tab` to confirm (or click) |
| Fire / punch / drop | `Mouse0` (LMB) while pointer locked |
| Alternate (sticky detonate) | `Mouse2` if sticky armed |
| Punch fallback | `KeyQ` still punches when `fists` selected |

While the wheel is open: pause look look-aim into wheel selection; do not fire. Existing punch on LMB becomes weapon fire when a gun/bomb is selected.

## Weapon wheel UI

- Full-screen translucent radial menu centered on the crosshair / screen center  
- One slot per weapon in catalog order  
- **Selection circle** (ring) around the hovered / current weapon  
- Slot icons: simple geometric glyphs (no external art dependency)  
- HUD shows current weapon name when wheel closed  
- Help / start screen updated with Tab + fire bindings

## Projectiles & bombs

- Lightweight Three.js meshes + Rapier sensors or kinematic raycasts (prefer raycast hitscan for bullets; dynamic bodies for rockets/bombs)  
- Bullets: damage police / traffic peds / breakable props; small chip damage does **not** flatten buildings  
- Explosives call `DestructionSystem.applyBlast` with tier radii:

| Tier | Approx radius | Effect |
| --- | --- | --- |
| `grenade` | 8 m | Props, light vehicle damage, no building flatten |
| `rocket` / `bomb_he` | 28 m | Buildings → rubble, vehicles wrecked |
| `cluster` | 18 m × N sub-blasts | Same as HE per sub |
| `nuke` | 220 m | Everything destructible → macerie; heavy FX + camera shake |

Exact numbers live in one constants module so Survival can retune later.

## Destruction → macerie

Today buildings are **merged by facade** in `BuildingBuilder`, which blocks per-building teardown. This pass changes that:

1. `buildBuildings` keeps **per-building** wall/roof meshes (or a child group per building) plus collider handles registered at chunk load.  
2. `ChunkStreamer` registers each building with `DestructionSystem` (`id`, center xz, footprint radius / AABB, mesh group, collider refs).  
3. Vehicles and breakable props also register (or Destruction queries `VehicleSystem` / `InteractivePropManager`).  
4. `applyBlast(center, radius, tier)`:
   - For each registered destructible whose center is inside radius: hide/remove mesh, remove colliders, spawn a **rubble pile** (`macerie`: gray/brown rock chunks, low static meshes, no walkable blocking beyond a short mound).  
   - Mark id destroyed so chunk reloads do not resurrect it during the session (persist a `Set` of destroyed ids).  
   - Nuke: white flash, expanding shock ring, audio sting, wanted stars bump.

Terrain, roads, water stay. Goal inside the blast: **buildings and vehicles look like rubble only**.

## Integration points

- `Input.ts` — `weaponWheel` held, `fire`, `altFire`; stop treating every `Mouse0` as punch  
- `Game.ts` — construct systems, update order after vehicles, before HUD  
- `PlayerController` / vehicle aim — provide muzzle / drop origin + forward  
- `PlaneController` — bomb-bay release point under fuselage  
- `HudOverlay` — weapon name + wheel canvas/DOM  
- `PoliceSystem` — gunfire / explosions raise wanted  
- `AudioBus` — gun / boom / nuke cues (simple synthesized or placeholder beeps OK)

## Game mode hook (no Survival logic)

```ts
export type GameMode = "arcade" | "survival";
```

Arcade: unlimited ammo, full unlock. Survival: unused enum member + comment “next prompt”; no branching rules yet beyond `if (mode === "survival")` stubs that behave like arcade until Survival is designed.

## Testing

- Unit: blast radius membership, weapon select/cycle, bomb drop velocity inheritance, destroyed-id persistence helper  
- Manual: Tab wheel, shoot props, drop HE from plane, nuke a district → only macerie in radius  

## Non-goals (this pass)

- Survival economy / spawn rules / different damage  
- Multiplayer  
- Full physics shattered debris simulation  
- Persistent rubble across browser reloads  
- Photoreal weapon models
