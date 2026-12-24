import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { SettingsStore, type GameSettings, type ShadowQuality } from "../config/SettingsStore";
import { LANDMARKS, ORIGIN, PHYSICS } from "../config/zurichConfig";
import { DestructionSystem } from "../gameplay/destruction/DestructionSystem";
import { MissionSystem } from "../gameplay/MissionSystem";
import { PoliceSystem } from "../gameplay/PoliceSystem";
import { WeaponSystem } from "../gameplay/weapons/WeaponSystem";
import {
  insideBlock,
  missionRoute,
  paradeBlock,
  parkSpots,
  standOnStreet,
  type Block,
  type StreetStand,
} from "../gameplay/paradeplatz";
import { TrafficAndPedestrianSystem } from "../gameplay/TrafficAndPedestrianSystem";
import { PlayerController } from "../gameplay/PlayerController";
import { AudioBus } from "./AudioBus";
import { CameraRig } from "./CameraRig";
import { CheatConsole, parseSpawn } from "./Cheats";
import { Input, type ControlState } from "./Input";
import { XRManager } from "./XRManager";
import { uprightness } from "../vehicles/RaycastVehicle";
import { buildSplines, type RailSpline } from "../vehicles/spline";
import type { VehicleContext, VehicleHandle, VehicleTuning } from "../vehicles/types";
import { VehicleSystem } from "../vehicles/VehicleSystem";
import { ChunkStreamer, type DrapeRect } from "../world/ChunkStreamer";
import { playableDrapeRect } from "../world/ImageryDrape";
import { InteractivePropManager } from "../world/InteractivePropManager";
import { createCityMaterials, type CityMaterials } from "../world/materials";
import { createProvider } from "../world/providers/createProvider";
import { LiveTilesLayer } from "../world/providers/LiveTilesLayer";
import type { WorldDataProvider } from "../world/providers/WorldDataProvider";
import { pointInRing } from "../world/geo/polygon";
import { project, unproject } from "../world/geo/projection";
import { SpecialSites } from "../world/SpecialSites";
import type { LandmarkId, RailFile, RoadGraphFile, WaterFile, WorldManifest } from "../world/types";
import { HudOverlay, type PerfStats, type SpawnKind } from "../ui/HudOverlay";

interface RoadSegment2D {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly input: Input;
  private readonly audio = new AudioBus();
  private readonly hud: HudOverlay;
  private readonly uiRoot: HTMLElement;
  private readonly store = new SettingsStore();
  private readonly sunTarget = new THREE.Object3D();
  private readonly sun = new THREE.DirectionalLight("#fff4e0", 1.35);
  private readonly hemi = new THREE.HemisphereLight("#d7ecff", "#c4b59a", 0.85);
  private readonly ambient = new THREE.AmbientLight("#ffffff", 0.22);
  private readonly fog = new THREE.Fog("#8ec4e8", 140, 1400);
  private readonly skyColor = new THREE.Color("#8ec4e8");
  private readonly focusVec = new THREE.Vector3();
  private readonly sunOffset = new THREE.Vector3(50, 110, 24);

  private provider: WorldDataProvider;
  private world!: RAPIER.World;
  private streamer!: ChunkStreamer;
  private player!: PlayerController;
  private vehicles!: VehicleSystem;
  private props!: InteractivePropManager;
  private traffic!: TrafficAndPedestrianSystem;
  private police!: PoliceSystem;
  private mission!: MissionSystem;
  private destruction!: DestructionSystem;
  private weapons!: WeaponSystem;
  private block!: Block;
  private stand!: StreetStand;
  private banner = "";
  private bannerTime = 0;
  private readonly stolen = new Set<string>();
  private cameraRig!: CameraRig;
  private readonly xr: XRManager;
  private special!: SpecialSites;
  private live!: LiveTilesLayer;
  private manifest!: WorldManifest;
  private roads: RoadGraphFile = { nodes: [], edges: [] };
  private minimapRoads: RoadSegment2D[] = [];
  private rails: RailFile = { splines: [] };
  private water: WaterFile = { polygons: [] };
  private drape!: DrapeRect;
  private materials!: CityMaterials;
  private splines: RailSpline[] = [];
  private started = false;
  private help = false;
  private settingsOpen = false;
  private health = 100;
  private wanted = 0;
  private cash = 40;
  private sights = 0;
  private lastSpeed = 0;
  private accumulator = 0;
  private lastNow = 0;
  private fpsAvg = 60;
  private frameMsAvg = 16.6;
  private readonly perf: PerfStats = { fps: 60, frameMs: 16.6, calls: 0, triangles: 0 };

  constructor(root: HTMLElement) {
    const initial = this.store.get();
    this.uiRoot = root;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, initial.dpr));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = initial.shadowQuality !== "off";
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = initial.exposure;
    root.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(initial.fov, window.innerWidth / window.innerHeight, 0.15, 20000);
    this.xr = new XRManager(this.renderer, this.scene, this.camera, {
      onSessionStart: () => {
        // The DOM start screen is invisible in immersive mode — begin here.
        this.started = true;
        this.audio.resume();
      },
      onSessionEnd: () => {
        if (this.player) this.player.group.visible = this.player.active;
      },
      onHeadOrientation: (yaw, pitch) => {
        const rig = this.cameraRig;
        if (rig) {
          rig.yaw = yaw;
          rig.pitch = pitch;
        }
      },
    });
    this.input = new Input(this.renderer.domElement);
    this.hud = new HudOverlay(root);
    this.provider = createProvider(initial.provider, initial.externalUrl);

    this.hud.syncSettings(initial);
    this.hud.onStart(() => {
      this.started = true;
      this.input.lock();
      this.audio.resume();
    });
    new CheatConsole(root, (line) => this.runCheat(line));
    this.hud.onApply((kind, url) => {
      this.store.update({ provider: kind, externalUrl: url });
    });
    this.hud.bindActions({
      onSettingsPatch: (patch) => this.store.update(patch),
      onResetSettings: () => {
        this.store.reset();
        this.hud.syncSettings(this.store.get());
        this.flash("SETTINGS RESET");
      },
      onTeleport: (id) => void this.teleportToLandmark(id),
      onSpawnVehicle: (kind) => this.spawnVehicleAhead(kind),
      onRepairVehicle: () => this.repairCurrentVehicle(),
      onSetWanted: (stars) => {
        this.wanted = Math.max(0, Math.min(5, Math.round(stars)));
        if (this.wanted === 0) this.police?.dismiss();
      },
      onToggleSettings: () => this.toggleSettings(),
    });
    this.store.subscribe((settings, changed) => this.applySettings(settings, changed));

    window.addEventListener("resize", () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  async start(): Promise<void> {
    await RAPIER.init();
    const s = this.store.get();
    this.world = new RAPIER.World({ x: 0, y: -PHYSICS.gravity * s.gravityMult, z: 0 });
    this.world.timestep = PHYSICS.fixedDt;
    this.manifest = await this.provider.loadManifest();
    this.roads = await this.provider.loadRoads();
    this.minimapRoads = this.roads.edges.flatMap((edge) => {
      const a = this.roads.nodes[edge.a];
      const b = this.roads.nodes[edge.b];
      return a && b ? [{ ax: a.x, az: a.z, bx: b.x, bz: b.z }] : [];
    });
    this.rails = await this.provider.loadRails();
    this.water = await this.provider.loadWater();
    this.splines = buildSplines(this.rails);
    const materials = createCityMaterials();
    this.materials = materials;

    this.scene.background = this.skyColor;
    this.scene.fog = this.fog;
    this.scene.add(this.hemi, this.ambient, this.sunTarget, this.sun);
    this.sun.target = this.sunTarget;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 260;
    this.sun.shadow.camera.left = -65;
    this.sun.shadow.camera.right = 65;
    this.sun.shadow.camera.top = 65;
    this.sun.shadow.camera.bottom = -65;
    this.applyShadowQuality(s.shadowQuality);
    this.applyAtmosphere(s);

    this.special = new SpecialSites(this.world);
    this.scene.add(this.special.group);
    const spawn = this.manifest.spawns.player;
    this.block = paradeBlock(spawn.x, spawn.z, this.manifest.chunkSizeM);
    this.drape = playableDrapeRect(
      this.manifest.chunkSizeM,
      this.block.minCx,
      this.block.maxCx,
      this.block.minCz,
      this.block.maxCz,
    );
    this.props = new InteractivePropManager(this.scene, this.world);
    this.destruction = new DestructionSystem();
    // Live photoreal tiles cannot be torn down — reveal baked buildings so blasts are visible.
    this.destruction.onRevealDestructibles = () => {
      this.streamer?.setBuildingsVisible(true);
      this.live?.setVisible(false);
      this.flash("CITY DESTRUCTION MODE");
    };
    this.weapons = new WeaponSystem(this.uiRoot, this.scene, this.destruction);
    this.streamer = new ChunkStreamer(
      this.provider,
      this.scene,
      this.world,
      materials,
      this.manifest,
      {
        onLoad: (chunk, originX, originZ) => this.props.spawn(`${chunk.cx}_${chunk.cz}`, chunk, originX, originZ),
        onUnload: (key) => this.props.despawn(key),
      },
      this.drape,
      this.destruction,
    );
    this.applyPlayWindow(s);
    await this.streamer.preload(spawn.x, spawn.z, s.streamRadius);

    this.stand = standOnStreet(this.roads, spawn.x, spawn.z, this.block);
    const spawnY = (this.streamer.sampleHeight(this.stand.x, this.stand.z) ?? spawn.y) + 1.4;
    this.player = new PlayerController(this.world, this.scene, this.stand.x, spawnY, this.stand.z);
    this.cameraRig = new CameraRig(this.camera, this.world);
    this.cameraRig.yaw = this.stand.heading;
    this.cameraRig.pitch = -0.06;
    this.applyCameraAndAudio(s);

    this.vehicles = new VehicleSystem(this.world, this.scene);
    const ground = (x: number, z: number) => this.sampleHeight(x, z);
    this.parkNeighborhood(ground);
    this.traffic = new TrafficAndPedestrianSystem(this.scene, this.world, this.roads, {
      x: this.stand.x,
      z: this.stand.z,
      radius: 240,
    });
    this.traffic.setDensity(s.trafficDensity, s.pedDensity);
    this.police = new PoliceSystem(this.scene, this.world);
    this.mission = new MissionSystem(
      this.scene,
      missionRoute(this.roads, this.stand, this.block, 4, 42),
    );
    this.xr.bindRigSource({
      foot: () => {
        const position = this.player.position();
        return {
          x: position.x,
          y: position.y - (PHYSICS.playerHalfHeight + PHYSICS.playerRadius),
          z: position.z,
        };
      },
      vehicle: () => {
        const occupied = this.vehicles.occupied;
        if (!occupied) return null;
        const pose = occupied.pose();
        return { x: pose.x, y: pose.y, z: pose.z, heading: pose.heading, kind: occupied.kind };
      },
      setAvatarVisible: (visible) => {
        this.player.group.visible = visible;
      },
    });
    this.attachTiles();
    this.streamer.setAerialDrape(s.aerialDrape);

    this.renderer.setAnimationLoop((now: number) => this.frame(now));
    if (import.meta.env.DEV) {
      const probe = {
        player: () => this.player.position(),
        vehicles: () =>
          this.vehicles.vehicles.map((vehicle) => {
            const pose = vehicle.pose();
            return {
              kind: vehicle.kind,
              x: pose.x,
              y: pose.y,
              z: pose.z,
              speed: pose.speed,
              wheels: vehicle.wheelContacts ?? null,
            };
          }),
        standAt: (x: number, z: number) => {
          if (this.vehicles.occupied) this.vehicles.exit();
          this.player.setActive(true);
          this.player.place(x, this.sampleHeight(x, z) + 1.4, z);
        },
        aim: (yaw: number, pitch: number) => {
          this.cameraRig.yaw = yaw;
          this.cameraRig.pitch = pitch;
        },
        wanted: () => this.wanted,
        police: () => this.police.count(),
        mission: () => this.mission.label(),
        banner: () => this.banner,
        settings: () => this.store.get(),
        applySettings: (patch: Partial<GameSettings>) => this.store.update(patch),
        perf: () => ({ ...this.perf, chunks: this.streamer.chunkCount }),
        liveDebug: () => this.live?.debugSummary() ?? [],
        commitCrime: () => {
          this.wanted = Math.min(5, this.wanted + 1);
        },
      };
      (globalThis as { __zurich?: typeof probe }).__zurich = probe;
    }
  }

  private toggleSettings(): void {
    this.settingsOpen = !this.settingsOpen;
    if (this.settingsOpen && document.pointerLockElement) {
      document.exitPointerLock();
    } else if (!this.settingsOpen && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  private applySettings(s: Readonly<GameSettings>, changed: ReadonlySet<keyof GameSettings>): void {
    this.hud.syncSettings(s);

    if (changed.has("provider") || changed.has("externalUrl")) {
      this.provider = createProvider(s.provider, s.externalUrl);
      this.attachTiles();
    }
    if (changed.has("tilesErrorTarget") || changed.has("tilesCacheMb")) {
      this.live?.applyBudget({ errorTarget: s.tilesErrorTarget, cacheMb: s.tilesCacheMb });
    }
    if (changed.has("showBakedBuildings")) {
      const liveOn = this.provider.kind !== "baked";
      this.streamer?.setBuildingsVisible(!liveOn || s.showBakedBuildings);
    }
    if (changed.has("aerialDrape")) {
      this.applyAerialDrape(s.aerialDrape);
    }
    if (changed.has("paradeplatzLock")) {
      this.applyPlayWindow(s);
    }
    if (changed.has("dpr")) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, s.dpr));
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    }
    if (changed.has("shadowQuality")) {
      this.applyShadowQuality(s.shadowQuality);
    }
    if (
      changed.has("viewDistance") ||
      changed.has("fogDensity") ||
      changed.has("timeOfDay") ||
      changed.has("exposure")
    ) {
      this.applyAtmosphere(s);
    }
    if (changed.has("gravityMult") && this.world) {
      this.world.gravity = { x: 0, y: -PHYSICS.gravity * s.gravityMult, z: 0 };
    }
    if (changed.has("trafficDensity") || changed.has("pedDensity")) {
      this.traffic?.setDensity(s.trafficDensity, s.pedDensity);
    }
    if (changed.has("policeEnabled") && !s.policeEnabled) {
      this.police?.dismiss();
    }
    if (
      changed.has("fov") ||
      changed.has("chaseDistance") ||
      changed.has("chaseHeight") ||
      changed.has("mouseSensitivity") ||
      changed.has("invertY") ||
      changed.has("masterVolume") ||
      changed.has("sfxVolume") ||
      changed.has("engineVolume") ||
      changed.has("sirenVolume")
    ) {
      this.applyCameraAndAudio(s);
    }
  }

  private applyPlayWindow(s: Readonly<GameSettings>): void {
    if (!this.streamer || !this.block) return;
    if (s.paradeplatzLock) {
      this.streamer.setPlayWindow(this.block.minCx, this.block.maxCx, this.block.minCz, this.block.maxCz);
    } else {
      this.streamer.setPlayWindow(
        this.manifest.minCx,
        this.manifest.maxCx,
        this.manifest.minCz,
        this.manifest.maxCz,
      );
    }
  }

  private applyAerialDrape(enabled: boolean): void {
    this.streamer?.setAerialDrape(enabled);
  }

  private applyShadowQuality(quality: ShadowQuality): void {
    const enabled = quality !== "off";
    this.renderer.shadowMap.enabled = enabled;
    this.sun.castShadow = enabled;
    const size = quality === "high" ? 2048 : quality === "med" ? 1024 : 512;
    if (enabled && (this.sun.shadow.mapSize.x !== size || this.sun.shadow.mapSize.y !== size)) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  private applyAtmosphere(s: Readonly<GameSettings>): void {
    this.renderer.toneMappingExposure = s.exposure;
    // Map timeOfDay (0..24) to sun elevation angle.
    const sunAngle = ((s.timeOfDay - 6) / 12) * Math.PI;
    const elev = Math.sin(sunAngle);
    const horiz = Math.cos(sunAngle);
    const daylight = THREE.MathUtils.clamp((elev + 0.15) / 0.85, 0, 1);
    const sunset = THREE.MathUtils.clamp(1 - Math.abs(elev - 0.12) * 3.5, 0, 1) * (elev > -0.18 ? 1 : 0);

    this.sunOffset.set(horiz * 95, Math.max(18, Math.abs(elev) * 120 + 18), 32);
    this.sun.intensity = 0.25 + daylight * 1.25;
    this.sun.color.setRGB(1, 0.96 - sunset * 0.28, 0.88 - sunset * 0.45);
    this.hemi.intensity = 0.28 + daylight * 0.65;
    this.ambient.intensity = 0.16 + (1 - daylight) * 0.14;

    const nightSky = new THREE.Color("#0d1828");
    const daySky = new THREE.Color("#8ec4e8");
    const duskSky = new THREE.Color("#d98b5f");
    this.skyColor.copy(nightSky).lerp(daySky, daylight).lerp(duskSky, sunset * 0.55);

    const far = s.viewDistance * (1.25 - s.fogDensity * 0.75);
    this.fog.color.copy(this.skyColor);
    this.fog.near = Math.max(40, far * 0.12);
    this.fog.far = Math.max(220, far);
  }

  private applyCameraAndAudio(s: Readonly<GameSettings>): void {
    this.cameraRig?.applyTuning({
      fov: s.fov,
      chaseDistance: s.chaseDistance,
      chaseHeight: s.chaseHeight,
      mouseSensitivity: s.mouseSensitivity,
      invertY: s.invertY,
    });
    this.audio.setVolumes({
      master: s.masterVolume,
      sfx: s.sfxVolume,
      engine: s.engineVolume,
      siren: s.sirenVolume,
    });
  }

  private async teleportToLandmark(id: LandmarkId): Promise<void> {
    const landmark = LANDMARKS.find((lm) => lm.id === id);
    if (!landmark || !this.player || !this.streamer) return;
    const pos = project(landmark.lat, landmark.lon, this.manifest?.origin ?? ORIGIN);
    const s = this.store.get();
    if (s.paradeplatzLock && !insideBlock(pos.x, pos.z, this.block)) {
      this.store.update({ paradeplatzLock: false });
    }
    await this.streamer.preload(pos.x, pos.z, this.store.get().streamRadius);
    if (this.vehicles.occupied) {
      this.vehicles.exit();
      this.player.setActive(true);
    }
    const y = this.sampleHeight(pos.x, pos.z) + 1.6;
    this.player.place(pos.x, y, pos.z);
    this.flash(landmark.name.toUpperCase());
  }

  private spawnVehicleAhead(kind: SpawnKind): void {
    if (!this.player || !this.vehicles) return;
    const occupied = this.vehicles.occupied;
    const pose = occupied ? occupied.pose() : null;
    const here = pose ?? this.player.position();
    const heading = pose ? pose.heading : this.cameraRig.yaw;
    const distance = kind === "plane" || kind === "bus" ? 9 : 5.5;
    const x = here.x + Math.sin(heading) * distance;
    const z = here.z - Math.cos(heading) * distance;
    this.vehicles.spawnNear(
      kind,
      x,
      z,
      heading,
      here.y,
      this.waterAt(x, z) !== null,
      (px, pz) => this.sampleHeight(px, pz),
      this.splines,
    );
    this.flash(`SPAWNED ${kind.toUpperCase()}`);
  }

  private doPunch(): void {
    this.player.triggerPunch();
    const here = this.player.position();
    const sin = Math.sin(this.cameraRig.yaw);
    const cos = Math.cos(this.cameraRig.yaw);
    this.props.punch(here.x, here.z, sin, -cos);
    this.wanted = Math.min(5, this.wanted + this.traffic.strike(here.x, here.z));
  }

  private updateWeapons(dt: number, control: ControlState, occupied: VehicleHandle | null): void {
    const pose = occupied?.pose() ?? null;
    const player = this.player.position();
    const yaw = this.cameraRig.yaw;
    const pitch = this.cameraRig.pitch;
    const cosPitch = Math.cos(pitch);
    let dirX = Math.sin(yaw) * cosPitch;
    let dirY = Math.sin(pitch);
    let dirZ = -Math.cos(yaw) * cosPitch;
    let x = player.x;
    let y = player.y + 1.2;
    let z = player.z;
    let speedX = 0;
    let speedY = 0;
    let speedZ = 0;
    let inPlane = false;
    if (occupied && pose) {
      const weapon = this.weapons.currentWeapon();
      const dropFromBay =
        weapon === "bomb_he" || weapon === "bomb_cluster" || weapon === "nuke" || weapon === "rocket";
      const bay = dropFromBay ? occupied.bombBay?.() : null;
      if (bay) {
        x = bay.x;
        y = bay.y;
        z = bay.z;
        speedX = bay.vx;
        speedY = bay.vy;
        speedZ = bay.vz;
        inPlane = occupied.kind === "plane";
        dirX = pose.nose.x;
        dirY = pose.nose.y;
        dirZ = pose.nose.z;
      } else {
        x = pose.x;
        y = pose.y + 1.1;
        z = pose.z;
        dirX = pose.nose.x;
        dirY = pose.nose.y;
        dirZ = pose.nose.z;
        speedX = pose.nose.x * pose.speed;
        speedY = pose.nose.y * pose.speed;
        speedZ = pose.nose.z * pose.speed;
        inPlane = occupied.kind === "plane";
      }
    }
    this.weapons.update(
      dt,
      control,
      { x, y, z, dirX, dirY, dirZ, speedX, speedY, speedZ, inPlane },
      () => {
        if (!occupied) this.doPunch();
      },
      (gx, gz) => this.sampleHeight(gx, gz),
    );
  }

  private repairCurrentVehicle(): void {
    const current = this.vehicles?.occupied;
    if (current) {
      current.resetUpright();
      this.health = 100;
      this.flash("VEHICLE REPAIRED");
    } else {
      this.health = 100;
      this.flash("HEALTH RESTORED");
    }
  }

  private frame(now: number): void {
    if (!this.player) return;
    const rawMs = this.lastNow === 0 ? 16.6 : Math.max(1, now - this.lastNow);
    const dt = this.lastNow === 0 ? PHYSICS.fixedDt : Math.min(0.05, rawMs / 1000);
    this.lastNow = now;
    this.frameMsAvg = this.frameMsAvg * 0.9 + rawMs * 0.1;
    this.fpsAvg = Math.round(1000 / Math.max(1, this.frameMsAvg));

    const control = this.input.read();
    if (this.xr.isPresenting()) this.xr.applyXRControl(control);
    if (!this.started) {
      this.draw(control);
      return;
    }
    if (control.cameraToggle) this.cameraRig.freeLook = !this.cameraRig.freeLook;
    if (control.helpToggle) this.help = !this.help;
    if (control.settingsToggle) this.toggleSettings();

    const planeDrive = this.vehicles.occupied?.kind === "plane" && !this.cameraRig.freeLook;
    if (!this.settingsOpen && !control.weaponWheel) {
      this.cameraRig.applyLook(control.lookDx, control.lookDy, control.wheel, planeDrive);
    }
    this.accumulator += dt;
    let steps = 0;
    const maxSubsteps = Math.min(3, PHYSICS.maxSubsteps);
    while (this.accumulator >= PHYSICS.fixedDt && steps < maxSubsteps) {
      this.simulate(PHYSICS.fixedDt, control, steps === 0);
      this.accumulator -= PHYSICS.fixedDt;
      steps += 1;
    }
    this.draw(control);
  }

  private simulate(dt: number, control: ControlState, first: boolean): void {
    const s = this.store.get();
    const occupied = this.vehicles.occupied;
    if (first && control.enter) {
      if (occupied) {
        const exit = this.vehicles.exit();
        if (exit) {
          this.player.setActive(true);
          this.player.place(exit.x, this.sampleHeight(exit.x, exit.z) + 1.3, exit.z);
        }
      } else {
        const position = this.player.position();
        const near = this.vehicleInReach(position.x, position.y, position.z);
        if (near) {
          if (!this.stolen.has(near.id)) {
            this.stolen.add(near.id);
            this.wanted = Math.min(5, this.wanted + 1);
          }
          this.vehicles.enter(near);
          this.player.setActive(false);
        }
      }
    }
    const current = this.vehicles.occupied;
    if (first && control.horn && current) {
      if (uprightness(current.body as RAPIER.RigidBody) < 0.45) current.resetUpright();
      else this.audio.horn();
    }
    const focus = current ? current.pose() : null;
    const ctx = this.context(s);

    if (!current) {
      const position = this.player.position();
      this.player.update(
        dt,
        control,
        this.cameraRig.yaw,
        ctx.waterAt(position.x, position.z),
        {
          walkSpeedMult: s.walkSpeedMult,
          sprintSpeedMult: s.sprintSpeedMult,
          jumpMult: s.jumpMult,
          gravityMult: s.gravityMult,
        },
        (x, z) => this.sampleHeight(x, z),
      );
      if (first && control.action) {
        const here = this.player.position();
        const result = this.props.interact(here.x, here.y, here.z);
        if (result) {
          this.health = Math.min(100, this.health + result.health);
          this.cash = Math.max(0, this.cash + result.cash);
          this.sights += result.sights;
          if (result.health > 0) this.audio.splash();
        }
      }
      if (first && control.punch) {
        this.doPunch();
      }
      this.health = Math.max(0, this.health - this.player.consumeFallDamage());
    }
    const vehicleControl = current
      ? first
        ? control
        : {
            ...control,
            lookDx: 0,
            lookDy: 0,
            gear: false,
            enter: false,
            horn: false,
            action: false,
            punch: false,
            fire: false,
            altFire: false,
            weaponWheel: false,
          }
      : null;
    this.vehicles.update(dt, vehicleControl, ctx);
    if (first) this.updateWeapons(dt, control, current);
    const after = current ? current.pose() : null;
    const broughtBack = Boolean(current?.recovered);
    if (current?.recovered) current.recovered = false;
    const speedNow = after ? Math.abs(after.speed) : 0;
    this.audio.setEngine(Boolean(current), speedNow);

    if (current && !broughtBack && this.lastSpeed - speedNow > 16) {
      this.health -= (this.lastSpeed - speedNow) * 1.2;
    }
    this.lastSpeed = speedNow;
    const playerPos = this.player.position();
    const px = focus ? focus.x : playerPos.x;
    const pz = focus ? focus.z : playerPos.z;
    this.props.update(dt, Boolean(first && control.horn), px, pz, speedNow, px, pz);
    this.traffic.update(
      dt,
      px,
      pz,
      speedNow,
      Boolean(first && control.horn),
      (x, z) => this.props.signal(x, z),
      (x, z) => this.sampleHeight(x, z),
    );

    const pursuit = this.police.update(
      dt,
      px,
      pz,
      speedNow,
      this.wanted,
      this.roads,
      this.block,
      (x, z) => this.sampleHeight(x, z),
      ctx,
      s.policeEnabled,
      s.policeAggression,
    );
    this.audio.setSiren(this.police.count() > 0 && s.policeEnabled, this.lastNow / 1000);
    this.health = Math.max(0, this.health - pursuit.damage);
    if (pursuit.loseStar) this.wanted = Math.max(0, this.wanted - 1);

    const mission = this.mission.update(
      dt,
      px,
      pz,
      this.sampleHeight(px, pz),
      s.missionsEnabled,
      s.rewardMult,
    );
    if (mission.cash) this.cash += mission.cash;
    if (mission.banner) this.flash(mission.banner);
    if (this.bannerTime > 0) {
      this.bannerTime = Math.max(0, this.bannerTime - dt);
      if (this.bannerTime === 0) this.banner = "";
    }
    this.wanted = Math.max(
      0,
      Math.min(
        5,
        this.wanted
          + this.props.consumeWanted()
          + this.traffic.consumeWanted()
          + this.weapons.consumeWanted(),
      ),
    );
    const shake = this.destruction.consumeShake();
    if (shake > 0) this.cameraRig.addShake(shake);
    const altitude = after ? after.y : playerPos.y;
    if (pursuit.busted) this.bust();
    else if (!broughtBack && (this.health <= 0 || altitude < -25)) this.waste();

    const radius = current?.kind === "plane" ? Math.min(4, s.streamRadius + 1) : s.streamRadius;
    this.streamer.update(px, pz, radius, this.vehicles.blips());
    this.world.step();
  }

  private draw(_control: ControlState): void {
    const s = this.store.get();
    const occupied = this.vehicles.occupied;
    const pose = occupied?.pose() ?? null;
    const player = this.player.position();
    if (pose) this.focusVec.set(pose.x, pose.y + 1.2, pose.z);
    else this.focusVec.set(player.x, player.y + 0.4, player.z);

    const mode = occupied ? occupied.kind : "foot";
    if (this.xr.isPresenting()) {
      // Headset pose owns the camera; the player rig carries position & heading.
      this.xr.updateRig();
    } else {
      this.cameraRig.update(
        this.focusVec,
        mode,
        pose?.speed ?? 0,
        pose?.nose ?? null,
        occupied ? (occupied.body as RAPIER.RigidBody) : this.player.body,
        (x, z) => this.sampleHeight(x, z),
      );
    }
    this.sun.position.set(
      this.focusVec.x + this.sunOffset.x,
      this.focusVec.y + this.sunOffset.y,
      this.focusVec.z + this.sunOffset.z,
    );
    this.sunTarget.position.copy(this.focusVec);
    const uniform = this.materials?.water.uniforms.uTime;
    if (uniform) uniform.value = this.lastNow / 1000;
    this.camera.updateMatrixWorld();
    this.live?.update();
    this.renderer.render(this.scene, this.camera);
    if (this.xr.isPresenting()) return; // DOM HUD & minimap are invisible in immersive mode

    this.perf.fps = this.fpsAvg;
    this.perf.frameMs = this.frameMsAvg;
    this.perf.calls = this.renderer.info.render.calls;
    this.perf.triangles = this.renderer.info.render.triangles;

    const geo = unproject(this.focusVec.x, this.focusVec.z, this.manifest?.origin ?? ORIGIN);
    const place = this.nearestPlace(this.focusVec.x, this.focusVec.z);
    const action = !this.started
      ? ""
      : occupied
        ? `${occupied.prompt(this.context(s))}   F exit`
        : this.props.prompt(player.x, player.y, player.z) ||
          (this.vehicleInReach(player.x, player.y, player.z) ? "F  enter" : "WASD walk");
    const missionPrompt = s.missionsEnabled ? (this.mission?.label() ?? "") : "";
    const prompt = [missionPrompt, action].filter((line) => line.length > 0).join("   ");

    this.hud.render({
      health: this.health,
      wanted: this.wanted,
      cash: this.cash,
      sights: this.sights,
      speed: pose?.speed ?? 0,
      altitude: this.focusVec.y,
      vehicle: occupied ? this.vehicles.kindLabel(occupied.kind) : "",
      weapon: this.weapons?.currentLabel() ?? "",
      prompt,
      coords: `${geo.lat.toFixed(5)}, ${geo.lon.toFixed(5)}`,
      place,
      provider: this.provider.kind,
      tiles: this.live?.status ?? "",
      chunks: this.streamer?.chunkCount ?? 0,
      help: this.help,
      settings: this.settingsOpen,
      started: this.started,
      externalUrl: s.externalUrl,
      banner: this.bannerTime > 0 ? this.banner : "",
      showPerf: s.showPerfHud,
      perf: this.perf,
    });
    const missionBlip = s.missionsEnabled ? (this.mission?.blip() ?? null) : null;
    this.hud.drawMap(
      this.focusVec.x,
      this.focusVec.z,
      pose?.heading ?? this.cameraRig.yaw,
      this.minimapRoads,
      this.water.polygons,
      [
        ...this.vehicles.blips().map((blip) => ({ x: blip.x, z: blip.z, color: "#f0c14a" })),
        ...(this.police ? this.police.blips(this.lastNow / 1000) : []),
        ...(missionBlip ? [missionBlip] : []),
        ...this.props.blips(),
      ],
    );
  }

  private context(s: Readonly<GameSettings>): VehicleContext {
    const tuning: VehicleTuning = {
      accelMult: s.accelMult,
      topSpeedMult: s.topSpeedMult,
      gripMult: s.gripMult,
      steerMult: s.steerMult,
      arcade: s.handlingPreset === "arcade",
    };
    return {
      waterAt: (x, z) => this.waterAt(x, z),
      sampleHeight: (x, z) => this.sampleHeight(x, z),
      nearBusStop: (x, z) => this.manifest.busStops.some((stop) => Math.hypot(stop.x - x, stop.z - z) < 28),
      rails: this.splines,
      tuning,
    };
  }

  private waterAt(x: number, z: number): number | null {
    for (const polygon of this.water.polygons) {
      if (x < polygon.minX || x > polygon.maxX || z < polygon.minZ || z > polygon.maxZ) continue;
      if (pointInRing(x, z, polygon.ring)) return 0;
    }
    return null;
  }

  private vehicleInReach(x: number, y: number, z: number) {
    const candidates = this.vehicles.vehicles;
    let best: (typeof candidates)[number] | null = null;
    let bestDistance = Infinity;
    for (const vehicle of candidates) {
      const pose = vehicle.pose();
      const distance = Math.hypot(pose.x - x, pose.y - y, pose.z - z);
      const limit = vehicle.kind === "plane" ? 8 : 4.8;
      if (distance <= limit && distance < bestDistance) {
        best = vehicle;
        bestDistance = distance;
      }
    }
    return best;
  }

  private parkNeighborhood(ground: (x: number, z: number) => number): void {
    const spots = parkSpots(this.roads, this.stand, this.block);
    for (const spot of spots) {
      this.vehicles.spawnNear("car", spot.x, spot.z, spot.heading, 0, false, ground);
    }
    for (const bus of this.manifest.spawns.buses) {
      if (!insideBlock(bus.x, bus.z, this.block)) continue;
      this.vehicles.spawnNear("bus", bus.x, bus.z, bus.heading, 0, false, ground);
    }
  }

  private flash(text: string): void {
    this.banner = text;
    this.bannerTime = 2.8;
  }

  private bust(): void {
    this.cash = Math.max(0, this.cash - 80);
    this.flash("BUSTED");
    this.respawn();
  }

  private waste(): void {
    this.flash("WASTED");
    this.respawn();
  }

  private sampleHeight(x: number, z: number): number {
    return this.streamer.sampleHeight(x, z) ?? this.special.sampleHeight(x, z) ?? 3.2;
  }

  private nearestPlace(x: number, z: number): string {
    let name = "Zürich";
    let best = 220;
    for (const landmark of this.manifest.landmarks) {
      const distance = Math.hypot(landmark.x - x, landmark.z - z);
      if (distance < best) {
        best = distance;
        name = landmark.name;
      }
    }
    return name;
  }

  private runCheat(line: string): string {
    const kind = parseSpawn(line);
    if (!kind) return "spawn car, bus, boat, or plane";
    if (!this.player || !this.vehicles) return "Enter the city first";
    this.spawnVehicleAhead(kind);
    return `Spawned a ${kind} ahead`;
  }

  private respawn(): void {
    this.health = 100;
    this.wanted = 0;
    this.stolen.clear();
    this.police?.dismiss();
    if (this.vehicles.occupied) {
      const exit = this.vehicles.exit();
      void exit;
      this.player.setActive(true);
    }
    const stand = this.stand ?? {
      x: this.manifest.spawns.player.x,
      z: this.manifest.spawns.player.z,
      heading: 0,
    };
    this.cameraRig.yaw = stand.heading;
    this.player.place(stand.x, this.sampleHeight(stand.x, stand.z) + 1.6, stand.z);
  }

  private attachTiles(): void {
    const s = this.store.get();
    this.live?.dispose();
    this.live = new LiveTilesLayer(this.provider.tilesetUrls(), {
      errorTarget: s.tilesErrorTarget,
      cacheMb: s.tilesCacheMb,
    });
    this.live.attach(this.scene, this.camera, this.renderer);
    const live = this.provider.kind !== "baked";
    this.live.setVisible(live);
    this.streamer?.setBuildingsVisible(!live || s.showBakedBuildings);
  }
}
