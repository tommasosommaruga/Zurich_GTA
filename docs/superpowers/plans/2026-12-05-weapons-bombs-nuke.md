# Weapons, Bombs & Nuclear Rubble Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a GTA-style weapon wheel, full arcade arsenal (guns + bombs + nuke), plane/foot drop, and district blast destruction that leaves only macerie inside the radius.

**Architecture:** `WeaponSystem` owns catalog, wheel selection, and projectiles/bombs. `DestructionSystem` owns destructible registration and `applyBlast` → rubble. `Game` wires input → weapons → destruction. Buildings become per-building meshes so they can be torn down. Survival mode is an unused `GameMode` hook only.

**Tech Stack:** TypeScript, Three.js, Rapier3d, Vitest, existing Vite app (`zurich-gta`)

## Global Constraints

- Arcade only: unlimited ammo, full unlock everywhere (foot / car / plane)
- Survival deferred: `GameMode = "arcade" | "survival"` with no survival rules
- Weapon wheel: hold `Tab`, selection ring around slot
- Nuke ≈ 220 m rubble radius; HE ≈ 28 m; grenade does not flatten buildings
- Prefer per-building meshes over facade merges for destroyability
- Do not commit unrelated `public/world/chunk_*.json` churn
- Follow repo style: spaces, 2-space indent, `assertNever` for unions
- Confirm before large rewrites of existing systems beyond the files listed

## File structure

| Path | Responsibility |
| --- | --- |
| `src/gameplay/weapons/types.ts` | Weapon ids, blast tiers, `GameMode` |
| `src/gameplay/weapons/catalog.ts` | Static weapon defs + blast radii |
| `src/gameplay/weapons/WeaponSystem.ts` | Inventory, fire/drop, projectiles |
| `src/gameplay/weapons/WeaponWheel.ts` | Radial UI + selection circle |
| `src/gameplay/destruction/DestructionSystem.ts` | Register / blast / rubble |
| `src/gameplay/destruction/rubble.ts` | Macerie mesh factory |
| `tests/weapons.test.ts` | Catalog, selection, blast membership |
| `tests/destruction.test.ts` | Rubble radius + destroyed set |
| Modify `BuildingBuilder.ts` | Per-building mesh groups + entries |
| Modify `ChunkStreamer.ts` | Register buildings with destruction |
| Modify `Input.ts` | Wheel hold, fire, altFire |
| Modify `Game.ts` | Wire systems |
| Modify `PlaneController.ts` | Bomb-bay origin helper |
| Modify `HudOverlay.ts` | Weapon label + help text |
| Modify `PoliceSystem.ts` | Wanted from gunfire/explosions |

---

### Task 1: Weapon types + catalog + mode hook

**Files:**
- Create: `src/gameplay/weapons/types.ts`
- Create: `src/gameplay/weapons/catalog.ts`
- Test: `tests/weapons.test.ts`

**Interfaces:**
- Produces: `WeaponId`, `BlastTier`, `GameMode`, `WEAPON_CATALOG`, `blastRadius(tier)`, `weaponById(id)`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { blastRadius, WEAPON_CATALOG, weaponById } from "../src/gameplay/weapons/catalog";

describe("weapon catalog", () => {
  it("includes the GTA-style loadout ending in nuke", () => {
    const ids = WEAPON_CATALOG.map((w) => w.id);
    expect(ids).toEqual([
      "fists",
      "pistol",
      "smg",
      "assault_rifle",
      "shotgun",
      "sniper",
      "rocket",
      "grenade",
      "sticky",
      "bomb_he",
      "bomb_cluster",
      "nuke",
    ]);
  });

  it("gives nuke a district blast and grenades no building flatten", () => {
    expect(blastRadius("nuke")).toBe(220);
    expect(blastRadius("bomb_he")).toBe(28);
    expect(blastRadius("grenade")).toBe(8);
    expect(weaponById("grenade").flattensBuildings).toBe(false);
    expect(weaponById("nuke").flattensBuildings).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/weapons.test.ts`  
Expected: FAIL — module not found

- [ ] **Step 3: Write minimal implementation**

`src/gameplay/weapons/types.ts`:

```ts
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
```

`src/gameplay/weapons/catalog.ts`: define `WEAPON_CATALOG` array matching the test order; implement `weaponById` and `blastRadius` with:

```ts
const BLAST_RADIUS: Record<Exclude<BlastTier, "none">, number> = {
  grenade: 8,
  rocket: 28,
  bomb_he: 28,
  cluster: 18,
  nuke: 220,
};

export function blastRadius(tier: BlastTier): number {
  if (tier === "none") return 0;
  return BLAST_RADIUS[tier];
}
```

Use `assertNever` in any switch over `WeaponId` / `BlastTier`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- tests/weapons.test.ts`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/gameplay/weapons/types.ts src/gameplay/weapons/catalog.ts tests/weapons.test.ts
git commit -m "$(cat <<'EOF'
feat: add arcade weapon catalog and blast radii

EOF
)"
```

---

### Task 2: Destruction membership + rubble helpers

**Files:**
- Create: `src/gameplay/destruction/rubble.ts`
- Create: `src/gameplay/destruction/DestructionSystem.ts` (logic core first)
- Test: `tests/destruction.test.ts`

**Interfaces:**
- Consumes: `blastRadius` from catalog
- Produces: `inBlastRadius(dx, dz, radius)`, `DestructionSystem.registerBuilding`, `applyBlast`, `isDestroyed`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { inBlastRadius } from "../src/gameplay/destruction/DestructionSystem";
import { blastRadius } from "../src/gameplay/weapons/catalog";

describe("destruction blast", () => {
  it("includes targets inside nuke radius and excludes outside", () => {
    const r = blastRadius("nuke");
    expect(inBlastRadius(0, 0, 100, 0, r)).toBe(true);
    expect(inBlastRadius(0, 0, 300, 0, r)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/destruction.test.ts`  
Expected: FAIL — not found / not exported

- [ ] **Step 3: Write minimal implementation**

```ts
export function inBlastRadius(
  cx: number,
  cz: number,
  x: number,
  z: number,
  radius: number,
): boolean {
  const dx = x - cx;
  const dz = z - cz;
  return dx * dx + dz * dz <= radius * radius;
}
```

`rubble.ts`: `createRubblePile(scene, x, y, z, scale): THREE.Group` — 5–12 dark gray box meshes clustered as macerie.

`DestructionSystem` class skeleton:

```ts
export class DestructionSystem {
  private readonly destroyed = new Set<string>();
  private readonly buildings: DestructibleBuilding[] = [];

  registerBuilding(entry: DestructibleBuilding): void { /* skip if destroyed */ }
  isDestroyed(id: string): boolean { return this.destroyed.has(id); }
  applyBlast(cx: number, cy: number, cz: number, tier: BlastTier, scene: THREE.Scene): number {
    // For each building in radius with flattensBuildings tiers:
    // remove mesh, remove colliders via callbacks, spawn rubble, add id to destroyed
    // return count destroyed
  }
}
```

Define `DestructibleBuilding` as `{ id: string; x: number; y: number; z: number; remove(): void }`.

Grenade / `none` tiers: `applyBlast` returns 0 for buildings (props handled later via props manager).

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/destruction.test.ts tests/weapons.test.ts`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/gameplay/destruction tests/destruction.test.ts
git commit -m "$(cat <<'EOF'
feat: add blast radius helpers and destruction registry

EOF
)"
```

---

### Task 3: Per-building meshes for teardown

**Files:**
- Modify: `src/world/builders/BuildingBuilder.ts`
- Modify: `src/world/ChunkStreamer.ts`
- Test: extend `tests/city.test.ts` or `tests/destruction.test.ts` if there is an existing buildings build helper; otherwise add a pure unit around exported entry shape

**Interfaces:**
- Consumes: `DestructionSystem.registerBuilding`
- Produces: `BuiltBuildings.entries: BuildingEntry[]` with `{ id, x, y, z, group }`

- [ ] **Step 1: Write failing expectation**

Assert `buildBuildings` returns `entries` array with one entry per valid building (use a tiny synthetic `BakedBuilding[]` in test — copy a minimal footprint from existing city tests if present; else construct a 10×10 square footprint).

- [ ] **Step 2: Run — expect FAIL** (`entries` missing)

- [ ] **Step 3: Implement**

Change `buildBuildings` so each building’s wall/roof geoms go into a `THREE.Group` named `building-${index}` instead of only facade merges. Keep materials. Push `{ id: \`${chunkKey?}\` — id assigned by streamer`, center, group }` into `entries`.

Streamer: when creating colliders for a building’s hull/box, capture handles; `registerBuilding({ id: \`${key}:${i}\`, x, y, z, remove() { group.removeFromParent(); dispose; remove colliders } })`. Skip register if `destruction.isDestroyed(id)`.

- [ ] **Step 4: Run `npm test` + `npm run typecheck`**  
Expected: PASS (fix any merge-dependent assumptions)

- [ ] **Step 5: Commit**

```bash
git add src/world/builders/BuildingBuilder.ts src/world/ChunkStreamer.ts tests/
git commit -m "$(cat <<'EOF'
feat: keep per-building meshes for blast teardown

EOF
)"
```

---

### Task 4: Input — wheel hold + fire vs punch

**Files:**
- Modify: `src/engine/Input.ts`
- Modify: `tests/` if input helpers exist; else add pure parsing test only if extracted — prefer integrating and covering via weapons tests

**Interfaces:**
- Produces: `ControlState.weaponWheel: boolean`, `fire: boolean`, `altFire: boolean`; `punch` only from `KeyQ` (not Mouse0)

- [ ] **Step 1: Update `ControlState`**

```ts
weaponWheel: boolean; // Tab held
fire: boolean;        // Mouse0 edge while locked
altFire: boolean;     // Mouse2 edge
punch: boolean;       // KeyQ only
```

- [ ] **Step 2: Implement listeners**

- `Tab` → held flag `weaponWheel`  
- `mousedown` button 0 → `fire` pressed set  
- `mousedown` button 2 → `altFire` + `preventDefault` context menu on canvas  
- Remove `Mouse0` from `punch`

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`  
Fix every `ControlState` construction (`Game.ts` police dummy control, etc.) to include new fields.

- [ ] **Step 4: Commit**

```bash
git add src/engine/Input.ts src/engine/Game.ts src/gameplay/PoliceSystem.ts
git commit -m "$(cat <<'EOF'
feat: separate weapon fire and Tab weapon wheel from punch

EOF
)"
```

---

### Task 5: WeaponWheel UI

**Files:**
- Create: `src/gameplay/weapons/WeaponWheel.ts`
- Modify: `src/ui/HudOverlay.ts` (mount point or let Game append wheel root)

**Interfaces:**
- Consumes: `WEAPON_CATALOG`, current `WeaponId`
- Produces: `WeaponWheel.setOpen(open)`, `setHoverFromPointer(nx, ny)`, `selectedId()`, `draw(ctx|dom)`

- [ ] **Step 1: Implement radial layout**

- N slots = catalog length  
- Angle from screen center using pointer position while open  
- Draw ring (selection circle) around active slot  
- Labels short names from `WeaponDef.label`

Prefer DOM/CSS canvas overlay sibling to HUD (`#weapon-wheel`) for simplicity.

- [ ] **Step 2: Wire visibility**

While `control.weaponWheel`: show wheel, compute hover index from `lookDx`/`lookDy` accumulation **or** unlock pointer temporarily — **decision:** keep pointer lock and use mouse delta to move a cursor angle (GTA-like). On release Tab: commit hovered weapon.

- [ ] **Step 3: Manual sanity** — start `npm run dev`, hold Tab, see ring move.

- [ ] **Step 4: Commit**

```bash
git add src/gameplay/weapons/WeaponWheel.ts src/ui/HudOverlay.ts
git commit -m "$(cat <<'EOF'
feat: add circular weapon wheel with selection ring

EOF
)"
```

---

### Task 6: WeaponSystem fire / projectiles / bombs

**Files:**
- Create: `src/gameplay/weapons/WeaponSystem.ts`
- Modify: `src/vehicles/PlaneController.ts` (export `bombBayPoint(body): {x,y,z,vx,vy,vz}`)
- Modify: `src/engine/Game.ts`
- Test: extend `tests/weapons.test.ts` for selection + drop velocity helper

**Interfaces:**
- Consumes: catalog, `DestructionSystem`, `ControlState`, player/vehicle pose
- Produces: `WeaponSystem.update(dt, ctx)`, `currentWeapon()`, `select(id)`

- [ ] **Step 1: Failing test for bomb inherit velocity**

```ts
import { bombReleaseVelocity } from "../src/gameplay/weapons/WeaponSystem";

it("inherits plane forward speed when dropped", () => {
  const v = bombReleaseVelocity({ x: 10, y: 0, z: 0 }, 0.15);
  expect(v.x).toBeCloseTo(10);
  expect(v.y).toBeCloseTo(-0.15);
});
```

- [ ] **Step 2: Implement `WeaponSystem`**

Arcade: all weapons unlocked, ammo ignored.  
State: `current: WeaponId`, projectiles list, sticky armed flag.

`update`:
1. If wheel open → wheel only; on close select hover  
2. Else if `fire`:  
   - `fists` → trigger existing punch path (Game still calls punch on Q; on fire+fists call punch)  
   - guns → spawn hitscan/projectile along aim  
   - thrown → lob arc  
   - bomb/nuke → spawn falling bomb at muzzle or bomb bay if in plane  
3. Advance projectiles; on impact call `destruction.applyBlast` when `flattensBuildings` or explosive tier  
4. Cluster: on impact spawn 5 child blasts offset in a ring  

Wanted: return `wantedDelta` consumed by Game like props.

- [ ] **Step 3: Plane bomb bay**

In `PlaneController`, add method on handle or helper reading body translation + basis down 1.2 m.

- [ ] **Step 4: Integrate in `Game.ts`**

Construct `DestructionSystem` + `WeaponSystem`. Each frame after player/vehicle update, call `weapons.update`. Map old punch: `KeyQ` or (`fire` && fists).

- [ ] **Step 5: Tests + typecheck**

Run: `npm test && npm run typecheck`  
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/gameplay/weapons src/vehicles/PlaneController.ts src/engine/Game.ts tests/weapons.test.ts
git commit -m "$(cat <<'EOF'
feat: fire guns and drop bombs including nuclear payload

EOF
)"
```

---

### Task 7: Nuke FX, HUD, help, police stars

**Files:**
- Modify: `src/ui/HudOverlay.ts`
- Modify: `src/engine/AudioBus.ts` (optional boom)
- Modify: `src/gameplay/PoliceSystem.ts` / `Game.ts` wanted bump
- Modify: start-screen help copy in `HudOverlay`

- [ ] **Step 1: HUD**

Show `Weapon: {label}` near speed. Update help:

- `Tab hold weapon wheel · LMB fire/drop · Q punch`

- [ ] **Step 2: Nuke presentation**

On `tier === "nuke"`: brief full-screen white flash div, camera shake impulse on `CameraRig` if easy, larger rubble scale.

- [ ] **Step 3: Wanted**

Gunfire +1 star chance; nuke +3 stars (clamp 5).

- [ ] **Step 4: Manual checklist**

1. Tab wheel selects nuke (ring visible)  
2. On foot LMB throws/drops nuke → district macerie  
3. In plane, LMB drops bomb with forward throw  
4. Outside radius buildings intact  
5. Unlimited fire still works  

- [ ] **Step 5: Commit**

```bash
git add src/ui/HudOverlay.ts src/engine/AudioBus.ts src/gameplay/PoliceSystem.ts src/engine/Game.ts src/engine/CameraRig.ts
git commit -m "$(cat <<'EOF'
feat: HUD weapon label, nuke flash, wanted from combat

EOF
)"
```

---

### Task 8: Final verification

- [ ] **Step 1: Run full suite**

```bash
npm test && npm run typecheck && npm run build
```

Expected: all PASS / build OK

- [ ] **Step 2: Spec coverage check**

Confirm against `docs/superpowers/specs/2026-12-05-weapons-bombs-nuke-design.md`:

- Wheel + selection circle  
- Full catalog  
- Unlimited arcade  
- Full arsenal everywhere  
- Plane drop  
- Nuke macerie in radius  
- Survival only as `GameMode` hook  

- [ ] **Step 3: Commit any fixups** (if needed)

---

## Plan self-review

1. **Spec coverage:** Wheel, catalog, unlimited, everywhere, plane drop, nuke rubble, Survival defer — all tasked.  
2. **Placeholders:** None intentional; radii are concrete.  
3. **Types:** `WeaponId` / `BlastTier` shared from Task 1 through destruction and weapons.
