import type { GameSettings, HandlingPreset, ShadowQuality } from "../config/SettingsStore";
import { LANDMARKS, PROVIDER_LABEL } from "../config/zurichConfig";
import type { LandmarkId, ProviderKind } from "../world/types";

export interface PerfStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
}

export interface HudState {
  health: number;
  wanted: number;
  cash: number;
  sights: number;
  speed: number;
  altitude: number;
  vehicle: string;
  weapon: string;
  prompt: string;
  coords: string;
  place: string;
  provider: ProviderKind;
  tiles: string;
  chunks: number;
  help: boolean;
  settings: boolean;
  started: boolean;
  externalUrl: string;
  banner: string;
  showPerf: boolean;
  perf: PerfStats;
}

export type SpawnKind = "car" | "police" | "bus" | "train" | "boat" | "plane";

export interface HudActions {
  onSettingsPatch(patch: Partial<GameSettings>): void;
  onResetSettings(): void;
  onTeleport(landmarkId: LandmarkId): void;
  onSpawnVehicle(kind: SpawnKind): void;
  onRepairVehicle(): void;
  onSetWanted(stars: number): void;
  onToggleSettings(): void;
}

type SettingsTab = "map" | "graphics" | "vehicles" | "world" | "camera";

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly ctx: CanvasRenderingContext2D;
  private onProvider: ((kind: ProviderKind, url: string) => void) | null = null;
  private actions: HudActions | null = null;

  // Cached DOM references to avoid per-frame querySelector overhead.
  private readonly elStart: HTMLElement;
  private readonly elHealthFill: HTMLElement;
  private readonly elWanted: HTMLElement;
  private readonly elCash: HTMLElement;
  private readonly elSpeed: HTMLElement;
  private readonly elPrompt: HTMLElement;
  private readonly elBanner: HTMLElement;
  private readonly elPlace: HTMLElement;
  private readonly elSettings: HTMLElement;
  private readonly elTileStatus: HTMLElement;
  private readonly elHelpList: HTMLElement;
  private readonly elPerf: HTMLElement;
  private readonly elProvider: HTMLSelectElement;
  private readonly elTileset: HTMLInputElement;

  // Dirty-check cache so DOM only mutates when displayed text changes.
  private prevStarted: boolean | null = null;
  private prevSettings: boolean | null = null;
  private prevHealth = -1;
  private prevWanted = -1;
  private prevCash = "";
  private prevSpeed = "";
  private prevWeapon = "";
  private prevPrompt = "";
  private elWeapon: HTMLElement | null = null;
  private prevBanner = "";
  private prevPlace = "";
  private prevTiles = "";
  private prevPerf = "";
  private prevShowPerf: boolean | null = null;
  private activeTab: SettingsTab = "map";

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.id = "hud";
    this.root.innerHTML = `
      <div id="start">
        <h1>Zürich</h1>
        <p>Live 3D Zurich streets with real swisstopo buildings, cars, VBZ bus, SBB train, lake boat, plane, and Stadtpolizei chases.</p>
        <button type="button" id="play">Enter the city</button>
        <ul>
          <li>WASD move · Shift sprint · Space jump / handbrake</li>
          <li>Mouse look · F enter/exit · E interact · Q punch · LMB fire/drop</li>
          <li>Hold Tab weapon wheel · R horn/flip · P settings · C camera</li>
          <li>/ spawn car, bus, boat, or plane · bombs &amp; nuke from plane or foot</li>
        </ul>
      </div>
      <canvas id="map" width="180" height="180"></canvas>
      <div id="bars">
        <div id="health"><span></span></div>
        <div id="wanted"></div>
        <div id="cash"></div>
      </div>
      <div id="speed"></div>
      <div id="weapon"></div>
      <div id="prompt"></div>
      <div id="banner"></div>
      <div id="place"></div>
      <div id="perf"></div>
      <button type="button" id="settings-btn" title="Open Settings (P)">Settings (P)</button>
      <div id="credits">Buildings and terrain © swisstopo · Streets © OpenStreetMap</div>
      <div id="settings">
        <div class="settings-head">
          <h2>Zürich GTA Settings</h2>
          <div class="settings-head-actions">
            <button type="button" id="reset-settings" class="btn-secondary">Reset Defaults</button>
            <button type="button" id="close-settings" class="btn-secondary">Close (P)</button>
          </div>
        </div>
        <div class="settings-tabs">
          <button type="button" data-tab="map" class="tab-btn active">Map</button>
          <button type="button" data-tab="graphics" class="tab-btn">Graphics</button>
          <button type="button" data-tab="vehicles" class="tab-btn">Vehicles</button>
          <button type="button" data-tab="world" class="tab-btn">World &amp; GTA</button>
          <button type="button" data-tab="camera" class="tab-btn">Camera &amp; Audio</button>
        </div>
        <div class="settings-body">
          <section class="tab-panel active" data-panel="map">
            <label>Map Source <select id="provider"></select></label>
            <label>Custom Tileset URL <input id="tileset" type="url" placeholder="https://…/tileset.json" /></label>
            <div class="row-inline">
              <span id="tile-status"></span>
              <button type="button" id="apply">Apply Map</button>
            </div>
            <label>Chunk Stream Radius <span data-val="streamRadius">1</span>
              <input type="range" data-setting="streamRadius" min="1" max="4" step="1" />
            </label>
            <label class="toggle-row"><input type="checkbox" data-setting="paradeplatzLock" /> Lock to fast Paradeplatz 2×2 core</label>
            <label>3D Tiles Detail (errorTarget: lower = sharper) <span data-val="tilesErrorTarget">12</span>
              <input type="range" data-setting="tilesErrorTarget" min="4" max="32" step="2" />
            </label>
            <label>3D Tiles Memory Cache (MB) <span data-val="tilesCacheMb">160</span>
              <input type="range" data-setting="tilesCacheMb" min="64" max="512" step="32" />
            </label>
            <label class="toggle-row"><input type="checkbox" data-setting="aerialDrape" /> swissIMAGE Aerial Ground Photo</label>
            <label class="toggle-row"><input type="checkbox" data-setting="showBakedBuildings" /> Show Baked Fallback Buildings</label>
            <div class="subhead">Teleport to Zurich Landmark</div>
            <div class="chip-grid" id="teleport-grid"></div>
          </section>

          <section class="tab-panel" data-panel="graphics">
            <label>Render Scale (DPR) <span data-val="dpr">1.25</span>
              <input type="range" data-setting="dpr" min="0.75" max="2.0" step="0.25" />
            </label>
            <label>Shadow Quality
              <select data-setting="shadowQuality">
                <option value="off">Off (Fastest)</option>
                <option value="low">Low (512)</option>
                <option value="med">Medium (1024)</option>
                <option value="high">High (2048)</option>
              </select>
            </label>
            <label>View Distance (m) <span data-val="viewDistance">1400</span>
              <input type="range" data-setting="viewDistance" min="400" max="3000" step="100" />
            </label>
            <label>Fog Density <span data-val="fogDensity">0.35</span>
              <input type="range" data-setting="fogDensity" min="0" max="1" step="0.05" />
            </label>
            <label>Time of Day (hr) <span data-val="timeOfDay">14.5</span>
              <input type="range" data-setting="timeOfDay" min="0" max="24" step="0.5" />
            </label>
            <label>Exposure <span data-val="exposure">1.08</span>
              <input type="range" data-setting="exposure" min="0.6" max="1.8" step="0.04" />
            </label>
            <label class="toggle-row"><input type="checkbox" data-setting="showPerfHud" /> Show Live FPS / Draw Calls HUD</label>
          </section>

          <section class="tab-panel" data-panel="vehicles">
            <label>Handling Preset
              <select data-setting="handlingPreset">
                <option value="arcade">Arcade (Snappy &amp; Forgiving)</option>
                <option value="realistic">Realistic (Weight Transfer)</option>
              </select>
            </label>
            <label>Top Speed Multiplier <span data-val="topSpeedMult">1.0</span>
              <input type="range" data-setting="topSpeedMult" min="0.5" max="2.5" step="0.1" />
            </label>
            <label>Acceleration Multiplier <span data-val="accelMult">1.15</span>
              <input type="range" data-setting="accelMult" min="0.5" max="2.5" step="0.05" />
            </label>
            <label>Tire Grip Multiplier <span data-val="gripMult">1.15</span>
              <input type="range" data-setting="gripMult" min="0.4" max="2.0" step="0.05" />
            </label>
            <label>Steering Sensitivity <span data-val="steerMult">1.0</span>
              <input type="range" data-setting="steerMult" min="0.5" max="2.0" step="0.05" />
            </label>
            <label>Gravity Multiplier <span data-val="gravityMult">1.0</span>
              <input type="range" data-setting="gravityMult" min="0.2" max="2.0" step="0.1" />
            </label>
            <div class="subhead">Instant Vehicle Spawner</div>
            <div class="chip-grid" id="spawn-grid">
              <button type="button" data-spawn="car">Car</button>
              <button type="button" data-spawn="police">Police Cruiser</button>
              <button type="button" data-spawn="bus">VBZ Bus</button>
              <button type="button" data-spawn="train">SBB Train</button>
              <button type="button" data-spawn="boat">Lake Boat</button>
              <button type="button" data-spawn="plane">Plane</button>
              <button type="button" id="repair-vehicle" class="btn-secondary">Flip / Repair</button>
            </div>
          </section>

          <section class="tab-panel" data-panel="world">
            <label>Ambient Traffic Density <span data-val="trafficDensity">0.65</span>
              <input type="range" data-setting="trafficDensity" min="0" max="1" step="0.05" />
            </label>
            <label>Pedestrian Density <span data-val="pedDensity">0.75</span>
              <input type="range" data-setting="pedDensity" min="0" max="1" step="0.05" />
            </label>
            <label class="toggle-row"><input type="checkbox" data-setting="policeEnabled" /> Stadtpolizei Chases Enabled</label>
            <label>Police Aggression <span data-val="policeAggression">1.0</span>
              <input type="range" data-setting="policeAggression" min="0.5" max="2.0" step="0.1" />
            </label>
            <div class="subhead">Set Wanted Level</div>
            <div class="chip-grid" id="wanted-grid">
              <button type="button" data-wanted="0" class="btn-secondary">Clear (0★)</button>
              <button type="button" data-wanted="1">1★</button>
              <button type="button" data-wanted="2">2★</button>
              <button type="button" data-wanted="3">3★</button>
              <button type="button" data-wanted="4">4★</button>
              <button type="button" data-wanted="5">5★</button>
            </div>
            <label>Walk Speed Multiplier <span data-val="walkSpeedMult">1.0</span>
              <input type="range" data-setting="walkSpeedMult" min="0.5" max="2.5" step="0.1" />
            </label>
            <label>Sprint Speed Multiplier <span data-val="sprintSpeedMult">1.1</span>
              <input type="range" data-setting="sprintSpeedMult" min="0.5" max="2.5" step="0.1" />
            </label>
            <label>Jump Height Multiplier <span data-val="jumpMult">1.0</span>
              <input type="range" data-setting="jumpMult" min="0.5" max="2.5" step="0.1" />
            </label>
            <label class="toggle-row"><input type="checkbox" data-setting="missionsEnabled" /> Street Missions Enabled</label>
            <label>Mission Reward Multiplier <span data-val="rewardMult">1.0</span>
              <input type="range" data-setting="rewardMult" min="0.5" max="5.0" step="0.5" />
            </label>
          </section>

          <section class="tab-panel" data-panel="camera">
            <label>Field of View (°) <span data-val="fov">68</span>
              <input type="range" data-setting="fov" min="50" max="95" step="1" />
            </label>
            <label>Chase Camera Distance <span data-val="chaseDistance">8.5</span>
              <input type="range" data-setting="chaseDistance" min="4" max="16" step="0.5" />
            </label>
            <label>Chase Camera Height <span data-val="chaseHeight">2.8</span>
              <input type="range" data-setting="chaseHeight" min="1.2" max="6.0" step="0.2" />
            </label>
            <label>Mouse Sensitivity <span data-val="mouseSensitivity">1.0</span>
              <input type="range" data-setting="mouseSensitivity" min="0.3" max="2.5" step="0.1" />
            </label>
            <label class="toggle-row"><input type="checkbox" data-setting="invertY" /> Invert Mouse Y</label>
            <label>Master Volume <span data-val="masterVolume">0.8</span>
              <input type="range" data-setting="masterVolume" min="0" max="1" step="0.05" />
            </label>
            <label>SFX Volume <span data-val="sfxVolume">0.8</span>
              <input type="range" data-setting="sfxVolume" min="0" max="1" step="0.05" />
            </label>
            <label>Engine Volume <span data-val="engineVolume">0.6</span>
              <input type="range" data-setting="engineVolume" min="0" max="1" step="0.05" />
            </label>
            <label>Police Siren Volume <span data-val="sirenVolume">0.7</span>
              <input type="range" data-setting="sirenVolume" min="0" max="1" step="0.05" />
            </label>
          </section>
        </div>
      </div>
    `;
    parent.appendChild(this.root);

    const canvas = this.mustEl("#map");
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Minimap canvas missing");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Minimap context missing");
    this.ctx = ctx;

    this.elStart = this.mustEl("#start");
    this.elHealthFill = this.mustEl("#health span");
    this.elWanted = this.mustEl("#wanted");
    this.elCash = this.mustEl("#cash");
    this.elSpeed = this.mustEl("#speed");
    this.elWeapon = this.mustEl("#weapon");
    this.elPrompt = this.mustEl("#prompt");
    this.elBanner = this.mustEl("#banner");
    this.elPlace = this.mustEl("#place");
    this.elSettings = this.mustEl("#settings");
    this.elTileStatus = this.mustEl("#tile-status");
    this.elHelpList = this.mustEl("#start ul");
    this.elPerf = this.mustEl("#perf");
    const provider = this.mustEl("#provider");
    const tileset = this.mustEl("#tileset");
    if (!(provider instanceof HTMLSelectElement) || !(tileset instanceof HTMLInputElement)) {
      throw new Error("Settings map controls missing");
    }
    this.elProvider = provider;
    this.elTileset = tileset;

    const kinds: ProviderKind[] = ["live-swisstopo", "baked", "external"];
    for (const kind of kinds) {
      const option = document.createElement("option");
      option.value = kind;
      option.textContent = PROVIDER_LABEL[kind];
      this.elProvider.append(option);
    }

    const teleportGrid = this.mustEl("#teleport-grid");
    for (const lm of LANDMARKS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = lm.name;
      btn.addEventListener("click", () => this.actions?.onTeleport(lm.id));
      teleportGrid.append(btn);
    }

    this.wireSettingsEvents();
  }

  onStart(callback: () => void): void {
    this.root.querySelector("#play")?.addEventListener("click", callback);
  }

  onApply(callback: (kind: ProviderKind, url: string) => void): void {
    this.onProvider = callback;
  }

  bindActions(actions: HudActions): void {
    this.actions = actions;
  }

  syncSettings(settings: Readonly<GameSettings>): void {
    this.elProvider.value = settings.provider;
    this.elTileset.value = settings.externalUrl;

    const inputs = this.elSettings.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-setting]");
    for (const input of inputs) {
      const key = input.dataset.setting as keyof GameSettings | undefined;
      if (!key) continue;
      const value = settings[key];
      if (input instanceof HTMLInputElement && input.type === "checkbox") {
        input.checked = Boolean(value);
      } else {
        input.value = String(value);
      }
      const label = this.elSettings.querySelector(`[data-val="${key}"]`);
      if (label) label.textContent = typeof value === "number" ? String(Number(value.toFixed(2))) : String(value);
    }
  }

  render(state: HudState): void {
    if (this.prevStarted !== state.started) {
      this.prevStarted = state.started;
      this.elStart.style.display = state.started ? "none" : "grid";
    }
    const clampedHealth = Math.round(Math.max(0, Math.min(100, state.health)));
    if (this.prevHealth !== clampedHealth) {
      this.prevHealth = clampedHealth;
      this.elHealthFill.style.width = `${clampedHealth}%`;
    }
    const stars = Math.round(state.wanted);
    if (this.prevWanted !== stars) {
      this.prevWanted = stars;
      this.elWanted.textContent = "★".repeat(stars) + "☆".repeat(Math.max(0, 5 - stars));
    }
    const cashText = `CHF ${Math.round(state.cash)} · ${state.sights} sights`;
    if (this.prevCash !== cashText) {
      this.prevCash = cashText;
      this.elCash.textContent = cashText;
    }
    const kmh = Math.abs(state.speed) * 3.6;
    const speedText = state.vehicle
      ? `${state.vehicle}  ${kmh.toFixed(0)} km/h  ${state.altitude.toFixed(0)} m`
      : state.coords;
    if (this.prevSpeed !== speedText) {
      this.prevSpeed = speedText;
      this.elSpeed.textContent = speedText;
    }
    const weaponText = state.weapon ? `Weapon: ${state.weapon}` : "";
    if (this.prevWeapon !== weaponText && this.elWeapon) {
      this.prevWeapon = weaponText;
      this.elWeapon.textContent = weaponText;
    }
    if (this.prevPrompt !== state.prompt) {
      this.prevPrompt = state.prompt;
      this.elPrompt.textContent = state.prompt;
    }
    if (this.prevBanner !== state.banner) {
      this.prevBanner = state.banner;
      this.elBanner.textContent = state.banner;
      this.elBanner.style.display = state.banner ? "block" : "none";
    }
    const placeText = `${state.place} · ${state.chunks} chunks · ${PROVIDER_LABEL[state.provider]}`;
    if (this.prevPlace !== placeText) {
      this.prevPlace = placeText;
      this.elPlace.textContent = placeText;
    }
    if (this.prevSettings !== state.settings) {
      this.prevSettings = state.settings;
      this.elSettings.style.display = state.settings ? "grid" : "none";
    }
    if (this.prevTiles !== state.tiles) {
      this.prevTiles = state.tiles;
      this.elTileStatus.textContent = state.tiles;
    }
    if (this.prevShowPerf !== state.showPerf) {
      this.prevShowPerf = state.showPerf;
      this.elPerf.style.display = state.showPerf ? "block" : "none";
    }
    if (state.showPerf) {
      const perfText = `${state.perf.fps} FPS · ${state.perf.frameMs.toFixed(1)} ms · ${state.perf.calls} calls · ${(state.perf.triangles / 1000).toFixed(0)}k tris`;
      if (this.prevPerf !== perfText) {
        this.prevPerf = perfText;
        this.elPerf.textContent = perfText;
      }
    }
    if (state.started) {
      this.elHelpList.style.display = state.help ? "block" : "none";
    }
  }

  drawMap(
    playerX: number,
    playerZ: number,
    heading: number,
    roads: Array<{ ax: number; az: number; bx: number; bz: number }>,
    water: Array<{ ring: number[][] }>,
    blips: Array<{ x: number; z: number; color: string }>,
  ): void {
    const ctx = this.ctx;
    const size = 180;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(90, 90, 86, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#16324a";
    ctx.fillRect(0, 0, size, size);
    const scale = 0.42;
    const maxRange = 230;
    const rx = Math.cos(heading);
    const rz = Math.sin(heading);
    const fx = Math.sin(heading);
    const fz = -Math.cos(heading);

    ctx.strokeStyle = "#2f6f8f";
    ctx.lineWidth = 3;
    for (const polygon of water) {
      ctx.beginPath();
      for (let i = 0; i < polygon.ring.length; i += 1) {
        const pt = polygon.ring[i];
        const dx = (pt?.[0] ?? 0) - playerX;
        const dz = (pt?.[1] ?? 0) - playerZ;
        const mx = 90 + (dx * rx + dz * rz) * scale;
        const my = 90 - (dx * fx + dz * fz) * scale;
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = "#d7d2c8";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < roads.length; i += 1) {
      const road = roads[i];
      if (!road) continue;
      // Fast AABB cull before projecting onto the rotated minimap.
      if (
        Math.abs(road.ax - playerX) > maxRange &&
        Math.abs(road.bx - playerX) > maxRange
      ) continue;
      if (
        Math.abs(road.az - playerZ) > maxRange &&
        Math.abs(road.bz - playerZ) > maxRange
      ) continue;
      const adx = road.ax - playerX;
      const adz = road.az - playerZ;
      const bdx = road.bx - playerX;
      const bdz = road.bz - playerZ;
      ctx.moveTo(90 + (adx * rx + adz * rz) * scale, 90 - (adx * fx + adz * fz) * scale);
      ctx.lineTo(90 + (bdx * rx + bdz * rz) * scale, 90 - (bdx * fx + bdz * fz) * scale);
    }
    ctx.stroke();

    for (const blip of blips) {
      const dx = blip.x - playerX;
      const dz = blip.z - playerZ;
      const mx = 90 + (dx * rx + dz * rz) * scale;
      const my = 90 - (dx * fx + dz * fz) * scale;
      ctx.fillStyle = blip.color;
      ctx.fillRect(mx - 2.5, my - 2.5, 5, 5);
    }
    ctx.fillStyle = "#f0c14a";
    ctx.beginPath();
    ctx.moveTo(90, 78);
    ctx.lineTo(96, 98);
    ctx.lineTo(84, 98);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "#f0c14a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(90, 90, 86, 0, Math.PI * 2);
    ctx.stroke();
  }

  private wireSettingsEvents(): void {
    this.root.querySelector("#settings-btn")?.addEventListener("click", () => {
      this.actions?.onToggleSettings();
    });
    this.root.querySelector("#close-settings")?.addEventListener("click", () => {
      this.actions?.onToggleSettings();
    });
    this.root.querySelector("#reset-settings")?.addEventListener("click", () => {
      this.actions?.onResetSettings();
    });
    this.root.querySelector("#apply")?.addEventListener("click", () => {
      const kind = this.selectedKind();
      this.onProvider?.(kind, this.elTileset.value.trim());
    });
    this.root.querySelector("#repair-vehicle")?.addEventListener("click", () => {
      this.actions?.onRepairVehicle();
    });

    const tabButtons = this.elSettings.querySelectorAll<HTMLButtonElement>(".tab-btn");
    const tabPanels = this.elSettings.querySelectorAll<HTMLElement>(".tab-panel");
    for (const btn of tabButtons) {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab as SettingsTab | undefined;
        if (!target || target === this.activeTab) return;
        this.activeTab = target;
        for (const b of tabButtons) b.classList.toggle("active", b.dataset.tab === target);
        for (const p of tabPanels) p.classList.toggle("active", p.dataset.panel === target);
      });
    }

    const settingInputs = this.elSettings.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-setting]");
    for (const input of settingInputs) {
      const eventName = input instanceof HTMLInputElement && input.type === "range" ? "input" : "change";
      input.addEventListener(eventName, () => {
        const key = input.dataset.setting as keyof GameSettings | undefined;
        if (!key) return;
        let patch: Partial<GameSettings>;
        if (input instanceof HTMLInputElement && input.type === "checkbox") {
          patch = { [key]: input.checked } as Partial<GameSettings>;
        } else if (input instanceof HTMLSelectElement) {
          if (key === "shadowQuality") patch = { shadowQuality: input.value as ShadowQuality };
          else if (key === "handlingPreset") patch = { handlingPreset: input.value as HandlingPreset };
          else return;
        } else {
          const parsed = Number(input.value);
          patch = { [key]: parsed } as Partial<GameSettings>;
        }
        const label = this.elSettings.querySelector(`[data-val="${key}"]`);
        if (label) label.textContent = input.value;
        this.actions?.onSettingsPatch(patch);
      });
    }

    const spawnButtons = this.elSettings.querySelectorAll<HTMLButtonElement>("[data-spawn]");
    for (const btn of spawnButtons) {
      btn.addEventListener("click", () => {
        const kind = btn.dataset.spawn as SpawnKind | undefined;
        if (kind) this.actions?.onSpawnVehicle(kind);
      });
    }

    const wantedButtons = this.elSettings.querySelectorAll<HTMLButtonElement>("[data-wanted]");
    for (const btn of wantedButtons) {
      btn.addEventListener("click", () => {
        const stars = Number(btn.dataset.wanted ?? 0);
        this.actions?.onSetWanted(stars);
      });
    }
  }

  private mustEl(selector: string): HTMLElement {
    const el = this.root.querySelector(selector);
    if (!(el instanceof HTMLElement)) throw new Error(`Missing HUD element: ${selector}`);
    return el;
  }

  private selectedKind(): ProviderKind {
    const value = this.elProvider.value;
    if (value === "live-swisstopo" || value === "external" || value === "baked") return value;
    return "live-swisstopo";
  }
}
