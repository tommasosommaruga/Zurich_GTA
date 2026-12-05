import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { ORIGIN, PHYSICS, STORAGE_KEYS, STREAM } from "../config/zurichConfig";
import { MissionSystem } from "../gameplay/MissionSystem";
import { PoliceSystem } from "../gameplay/PoliceSystem";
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
import { uprightness } from "../vehicles/RaycastVehicle";
import { buildSplines, type RailSpline } from "../vehicles/spline";
import type { VehicleContext } from "../vehicles/types";
import { VehicleSystem } from "../vehicles/VehicleSystem";
import { ChunkStreamer, type DrapeRect } from "../world/ChunkStreamer";
import { playableDrapeRect, loadSwissImage } from "../world/ImageryDrape";
import { InteractivePropManager } from "../world/InteractivePropManager";
import { createCityMaterials, type CityMaterials } from "../world/materials";
import { createProvider } from "../world/providers/createProvider";
import { LiveTilesLayer } from "../world/providers/LiveTilesLayer";
import type { WorldDataProvider } from "../world/providers/WorldDataProvider";
import { pointInRing } from "../world/geo/polygon";
import { unproject } from "../world/geo/projection";
import { SpecialSites } from "../world/SpecialSites";
import type { ProviderKind, RailFile, RoadGraphFile, WaterFile, WorldManifest } from "../world/types";
import { HudOverlay } from "../ui/HudOverlay";

function initialProvider(): { kind: ProviderKind; url: string } {
  const params = new URLSearchParams(window.location.search);
  const query = params.get("provider");
  const stored = window.localStorage.getItem(STORAGE_KEYS.provider);
  const candidate = query ?? stored ?? "baked";
  const kind: ProviderKind =
    candidate === "live-swisstopo" || candidate === "external" || candidate === "baked" ? candidate : "baked";
  const url = params.get("tileset") ?? window.localStorage.getItem(STORAGE_KEYS.externalUrl) ?? "";
  return { kind, url };
}

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly input: Input;
  private readonly audio = new AudioBus();
  private readonly hud: HudOverlay;
  private readonly sunTarget = new THREE.Object3D();
  private readonly sun = new THREE.DirectionalLight("#fff4e0", 1.35);
  private provider: WorldDataProvider;
  private externalUrl: string;
  private world!: RAPIER.World;
  private streamer!: ChunkStreamer;
  private player!: PlayerController;
  private vehicles!: VehicleSystem;
  private props!: InteractivePropManager;
  private traffic!: TrafficAndPedestrianSystem;
  private police!: PoliceSystem;
  private mission!: MissionSystem;
  private block!: Block;
  private stand!: StreetStand;
  private banner = "";
  private bannerTime = 0;
  private readonly stolen = new Set<string>();
  private cameraRig!: CameraRig;
  private special!: SpecialSites;
  private live!: LiveTilesLayer;
  private manifest!: WorldManifest;
  private roads: RoadGraphFile = { nodes: [], edges: [] };
  private rails: RailFile = { splines: [] };
  private water: WaterFile = { polygons: [] };
  private drape!: DrapeRect;
  private materials!: CityMaterials;
  private splines: RailSpline[] = [];
  private started = false;
  private help = false;
  private settings = false;
  private health = 100;
  private wanted = 0;
  private cash = 40;
  private sights = 0;
  private lastSpeed = 0;
  private accumulator = 0;

  constructor(root: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    root.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.15, 20000);
    this.input = new Input(this.renderer.domElement);
    this.hud = new HudOverlay(root);
    const choice = initialProvider();
    this.provider = createProvider(choice.kind, choice.url);
    this.externalUrl = choice.url;
    this.hud.onStart(() => {
      this.started = true;
      this.input.lock();
      this.audio.resume();
    });
    new CheatConsole(root, (line) => this.runCheat(line));
    this.hud.onApply((kind, url) => {
      this.externalUrl = url;
      window.localStorage.setItem(STORAGE_KEYS.provider, kind);
      window.localStorage.setItem(STORAGE_KEYS.externalUrl, url);
      this.provider = createProvider(kind, url);
      this.attachTiles();
    });
    window.addEventListener("resize", () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  async start(): Promise<void> {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
    this.world.timestep = PHYSICS.fixedDt;
    this.manifest = await this.provider.loadManifest();
    this.roads = await this.provider.loadRoads();
    this.rails = await this.provider.loadRails();
    this.water = await this.provider.loadWater();
    this.splines = buildSplines(this.rails);
    const materials = createCityMaterials();
    this.materials = materials;
    this.scene.background = new THREE.Color("#8ec4e8");
    this.scene.fog = new THREE.Fog("#8ec4e8", 120, 1700);
    this.scene.add(new THREE.HemisphereLight("#d7ecff", "#c4b59a", 0.85));
    this.scene.add(new THREE.AmbientLight("#ffffff", 0.22));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 280;
    this.sun.shadow.camera.left = -70;
    this.sun.shadow.camera.right = 70;
    this.sun.shadow.camera.top = 70;
    this.sun.shadow.camera.bottom = -70;
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;
    this.scene.add(this.sun);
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
    this.streamer = new ChunkStreamer(this.provider, this.scene, this.world, materials, this.manifest, {
      onLoad: (chunk, originX, originZ) => this.props.spawn(`${chunk.cx}_${chunk.cz}`, chunk, originX, originZ),
      onUnload: (key) => this.props.despawn(key),
    }, this.drape);
    this.streamer.setPlayWindow(this.block.minCx, this.block.maxCx, this.block.minCz, this.block.maxCz);
    await this.streamer.preload(spawn.x, spawn.z, STREAM.footRadius);
    this.stand = standOnStreet(this.roads, spawn.x, spawn.z, this.block);
    const spawnY = (this.streamer.sampleHeight(this.stand.x, this.stand.z) ?? spawn.y) + 1.4;
    this.player = new PlayerController(this.world, this.scene, this.stand.x, spawnY, this.stand.z);
    this.cameraRig = new CameraRig(this.camera, this.world);
    this.cameraRig.yaw = this.stand.heading;
    this.cameraRig.pitch = -0.06;
    this.vehicles = new VehicleSystem(this.world, this.scene);
    const ground = (x: number, z: number) => this.sampleHeight(x, z);
    this.parkNeighborhood(ground);
    this.traffic = new TrafficAndPedestrianSystem(this.scene, this.world, this.roads, {
      x: this.stand.x,
      z: this.stand.z,
      radius: 240,
    });
    this.police = new PoliceSystem(this.scene, this.world);
    this.mission = new MissionSystem(
      this.scene,
      missionRoute(this.roads, this.stand, this.block, 4, 42),
    );
    this.attachTiles();
    void loadSwissImage(materials.terrain, this.drape);
    this.renderer.setAnimationLoop((now: number) => this.frame(now));
    if (import.meta.env.DEV) {
      const probe = {
        player: () => this.player.position(),
        vehicles: () => this.vehicles.vehicles.map((vehicle) => {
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
        commitCrime: () => {
          this.wanted = Math.min(5, this.wanted + 1);
        },
      };
      (globalThis as { __zurich?: typeof probe }).__zurich = probe;
    }
  }

  private lastNow = 0;

  private frame(now: number): void {
    if (!this.player) return;
    const dt = this.lastNow === 0 ? PHYSICS.fixedDt : Math.min(0.05, (now - this.lastNow) / 1000);
    this.lastNow = now;
    const control = this.input.read();
    if (!this.started) {
      this.draw(control);
      return;
    }
    if (control.cameraToggle) this.cameraRig.freeLook = !this.cameraRig.freeLook;
    if (control.helpToggle) this.help = !this.help;
    if (control.settingsToggle) this.settings = !this.settings;
    const planeDrive = this.vehicles.occupied?.kind === "plane" && !this.cameraRig.freeLook;
    this.cameraRig.applyLook(control.lookDx, control.lookDy, control.wheel, planeDrive);
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= PHYSICS.fixedDt && steps < PHYSICS.maxSubsteps) {
      this.simulate(PHYSICS.fixedDt, control, steps === 0);
      this.accumulator -= PHYSICS.fixedDt;
      steps += 1;
    }
    this.draw(control);
  }

  private simulate(dt: number, control: ControlState, first: boolean): void {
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
    const water = (x: number, z: number) => this.waterAt(x, z);
    const ctx: VehicleContext = {
      waterAt: water,
      sampleHeight: (x, z) => this.sampleHeight(x, z),
      nearBusStop: (x, z) => this.manifest.busStops.some((stop) => Math.hypot(stop.x - x, stop.z - z) < 28),
      rails: this.splines,
    };
    if (!current) {
      const position = this.player.position();
      this.player.update(dt, control, this.cameraRig.yaw, water(position.x, position.z));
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
        const here = this.player.position();
        const sin = Math.sin(this.cameraRig.yaw);
        const cos = Math.cos(this.cameraRig.yaw);
        this.props.punch(here.x, here.z, sin, -cos);
        this.wanted = Math.min(5, this.wanted + this.traffic.strike(here.x, here.z));
      }
      this.health = Math.max(0, this.health - this.player.consumeFallDamage());
    }
    const vehicleControl = current
      ? (first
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
        })
      : null;
    this.vehicles.update(dt, vehicleControl, ctx);
    const after = current ? current.pose() : null;
    const broughtBack = Boolean(current?.recovered);
    if (current?.recovered) current.recovered = false;
    const speedNow = after ? Math.abs(after.speed) : 0;
    if (current && !broughtBack && this.lastSpeed - speedNow > 16) {
      this.health -= (this.lastSpeed - speedNow) * 1.2;
    }
    this.lastSpeed = speedNow;
    const playerPos = this.player.position();
    const px = focus ? focus.x : playerPos.x;
    const pz = focus ? focus.z : playerPos.z;
    this.props.update(dt, Boolean(first && control.horn), px, pz, speedNow, px, pz);
    this.traffic.update(dt, px, pz, speedNow, Boolean(first && control.horn), (x, z) => this.props.signal(x, z));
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
    );
    this.health = Math.max(0, this.health - pursuit.damage);
    if (pursuit.loseStar) this.wanted = Math.max(0, this.wanted - 1);
    const mission = this.mission.update(dt, px, pz, this.sampleHeight(px, pz));
    if (mission.cash) this.cash += mission.cash;
    if (mission.banner) this.flash(mission.banner);
    if (this.bannerTime > 0) {
      this.bannerTime = Math.max(0, this.bannerTime - dt);
      if (this.bannerTime === 0) this.banner = "";
    }
    this.wanted = Math.max(0, Math.min(5, this.wanted + this.props.consumeWanted() + this.traffic.consumeWanted()));
    const altitude = after ? after.y : playerPos.y;
    if (pursuit.busted) this.bust();
    else if (!broughtBack && (this.health <= 0 || altitude < -25)) this.waste();
    const radius = current?.kind === "plane" ? STREAM.airRadius : speedNow > 12 ? STREAM.fastRadius : STREAM.footRadius;
    this.streamer.update(px, pz, radius, this.vehicles.blips());
    this.world.step();
  }

  private draw(_control: ControlState): void {
    const occupied = this.vehicles.occupied;
    const pose = occupied?.pose() ?? null;
    const player = this.player.position();
    const focus = pose
      ? new THREE.Vector3(pose.x, pose.y + 1.2, pose.z)
      : new THREE.Vector3(player.x, player.y + 0.4, player.z);
    const mode = occupied ? occupied.kind : "foot";
    this.cameraRig.update(
      focus,
      mode,
      pose?.speed ?? 0,
      pose?.nose ?? null,
      occupied ? (occupied.body as RAPIER.RigidBody) : this.player.body,
    );
    this.sun.position.set(focus.x + 50, focus.y + 110, focus.z + 24);
    this.sunTarget.position.set(focus.x, focus.y, focus.z);
    const uniform = this.materials?.water.uniforms.uTime;
    if (uniform) uniform.value = this.lastNow / 1000;
    this.live?.update();
    this.renderer.render(this.scene, this.camera);
    const geo = unproject(focus.x, focus.z, this.manifest?.origin ?? ORIGIN);
    const place = this.nearestPlace(focus.x, focus.z);
    const action = !this.started
      ? ""
      : occupied
        ? `${occupied.prompt(this.context())}   F exit`
        : this.props.prompt(player.x, player.y, player.z)
          || (this.vehicleInReach(player.x, player.y, player.z) ? "F  enter" : "WASD walk");
    const missionPrompt = this.mission?.label() ?? "";
    const prompt = [missionPrompt, action].filter((line) => line.length > 0).join("   ");
    this.hud.render({
      health: this.health,
      wanted: this.wanted,
      cash: this.cash,
      sights: this.sights,
      speed: pose?.speed ?? 0,
      altitude: focus.y,
      vehicle: occupied ? this.vehicles.kindLabel(occupied.kind) : "",
      prompt,
      coords: `${geo.lat.toFixed(5)}, ${geo.lon.toFixed(5)}`,
      place,
      provider: this.provider.kind,
      tiles: this.live?.status ?? "",
      chunks: this.streamer?.chunkCount ?? 0,
      help: this.help,
      settings: this.settings,
      started: this.started,
      externalUrl: this.externalUrl,
      banner: this.bannerTime > 0 ? this.banner : "",
    });
    const missionBlip = this.mission?.blip() ?? null;
    this.hud.drawMap(
      focus.x,
      focus.z,
      pose?.heading ?? this.cameraRig.yaw,
      this.roads.edges.flatMap((edge) => {
        const a = this.roads.nodes[edge.a];
        const b = this.roads.nodes[edge.b];
        return a && b ? [{ ax: a.x, az: a.z, bx: b.x, bz: b.z }] : [];
      }),
      this.water.polygons,
      [
        ...this.vehicles.blips().map((blip) => ({ x: blip.x, z: blip.z, color: "#f0c14a" })),
        ...(this.police ? this.police.blips(this.lastNow / 1000) : []),
        ...(missionBlip ? [missionBlip] : []),
        ...this.props.blips(),
      ],
    );
  }

  private context(): VehicleContext {
    return {
      waterAt: (x, z) => this.waterAt(x, z),
      sampleHeight: (x, z) => this.sampleHeight(x, z),
      nearBusStop: (x, z) => this.manifest.busStops.some((stop) => Math.hypot(stop.x - x, stop.z - z) < 28),
      rails: this.splines,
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
    const occupied = this.vehicles.occupied;
    const pose = occupied ? occupied.pose() : null;
    const here = pose ?? this.player.position();
    const heading = pose ? pose.heading : this.cameraRig.yaw;
    const distance = kind === "plane" || kind === "bus" ? 8 : 5;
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
    );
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
    const stand = this.stand ?? { x: this.manifest.spawns.player.x, z: this.manifest.spawns.player.z, heading: 0 };
    this.cameraRig.yaw = stand.heading;
    this.player.place(stand.x, this.sampleHeight(stand.x, stand.z) + 1.6, stand.z);
  }

  private attachTiles(): void {
    this.live?.dispose();
    this.live = new LiveTilesLayer(this.provider.tilesetUrls());
    this.live.attach(this.scene, this.camera, this.renderer);
    const live = this.provider.kind !== "baked";
    this.live.setVisible(live);
    this.streamer?.setBuildingsVisible(!live);
  }
}
