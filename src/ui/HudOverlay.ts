import type { ProviderKind } from "../world/types";
import { PROVIDER_LABEL } from "../config/zurichConfig";

export interface HudState {
  health: number;
  wanted: number;
  cash: number;
  sights: number;
  speed: number;
  altitude: number;
  vehicle: string;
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
}

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly ctx: CanvasRenderingContext2D;
  private onProvider: ((kind: ProviderKind, url: string) => void) | null = null;

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.id = "hud";
    this.root.innerHTML = `
      <div id="start">
        <h1>Zürich</h1>
        <p>Walk the real streets, then take a car, a VBZ bus, an SBB train, a lake boat, or a plane.</p>
        <button type="button" id="play">Enter the city</button>
        <ul>
          <li>WASD move · Shift sprint · Space jump</li>
          <li>Mouse look · F vehicle · E interact · Q punch</li>
          <li>R horn or reset · G landing gear · C camera</li>
          <li>/ spawn car, bus, boat, or plane in front of you</li>
        </ul>
      </div>
      <canvas id="map" width="180" height="180"></canvas>
      <div id="bars">
        <div id="health"><span></span></div>
        <div id="wanted"></div>
        <div id="cash"></div>
      </div>
      <div id="speed"></div>
      <div id="prompt"></div>
      <div id="banner"></div>
      <div id="place"></div>
      <div id="credits">Buildings and terrain © swisstopo · Streets © OpenStreetMap</div>
      <div id="settings">
        <h2>City data</h2>
        <label>Source <select id="provider"></select></label>
        <label>Custom tileset URL <input id="tileset" type="url" placeholder="https://…/tileset.json" /></label>
        <p id="tile-status"></p>
        <button type="button" id="apply">Apply</button>
      </div>
    `;
    parent.appendChild(this.root);
    const canvas = this.root.querySelector("#map");
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Minimap canvas missing");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Minimap context missing");
    this.ctx = ctx;
    const select = this.root.querySelector("#provider");
    if (select instanceof HTMLSelectElement) {
      const kinds: ProviderKind[] = ["baked", "live-swisstopo", "external"];
      for (const kind of kinds) {
        const option = document.createElement("option");
        option.value = kind;
        option.textContent = PROVIDER_LABEL[kind];
        select.append(option);
      }
    }
    this.root.querySelector("#apply")?.addEventListener("click", () => {
      const kind = this.selectedKind();
      const url = this.root.querySelector("#tileset");
      this.onProvider?.(kind, url instanceof HTMLInputElement ? url.value : "");
    });
  }

  onStart(callback: () => void): void {
    this.root.querySelector("#play")?.addEventListener("click", callback);
  }

  onApply(callback: (kind: ProviderKind, url: string) => void): void {
    this.onProvider = callback;
  }

  render(state: HudState): void {
    const start = this.root.querySelector("#start");
    if (start instanceof HTMLElement) start.style.display = state.started ? "none" : "grid";
    const health = this.root.querySelector("#health span");
    if (health instanceof HTMLElement) health.style.width = `${Math.max(0, Math.min(100, state.health))}%`;
    const wanted = this.root.querySelector("#wanted");
    if (wanted) {
      wanted.textContent = "★".repeat(Math.round(state.wanted)) + "☆".repeat(Math.max(0, 5 - Math.round(state.wanted)));
    }
    const cash = this.root.querySelector("#cash");
    if (cash) cash.textContent = `CHF ${Math.round(state.cash)} · ${state.sights} sights`;
    const speed = this.root.querySelector("#speed");
    if (speed) {
      const kmh = Math.abs(state.speed) * 3.6;
      speed.textContent = state.vehicle
        ? `${state.vehicle}  ${kmh.toFixed(0)} km/h  ${state.altitude.toFixed(0)} m`
        : state.coords;
    }
    const prompt = this.root.querySelector("#prompt");
    if (prompt) prompt.textContent = state.prompt;
    const banner = this.root.querySelector("#banner");
    if (banner instanceof HTMLElement) {
      banner.textContent = state.banner;
      banner.style.display = state.banner ? "block" : "none";
    }
    const place = this.root.querySelector("#place");
    if (place) place.textContent = `${state.place} · ${state.chunks} chunks · ${PROVIDER_LABEL[state.provider]}`;
    const settings = this.root.querySelector("#settings");
    if (settings instanceof HTMLElement) settings.style.display = state.settings ? "grid" : "none";
    const status = this.root.querySelector("#tile-status");
    if (status) status.textContent = state.tiles;
    const help = this.root.querySelector("#start ul");
    if (help instanceof HTMLElement && state.started) help.style.display = state.help ? "block" : "none";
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
    const project = (x: number, z: number) => {
      const dx = x - playerX;
      const dz = z - playerZ;
      const rx = Math.cos(heading);
      const rz = Math.sin(heading);
      const fx = Math.sin(heading);
      const fz = -Math.cos(heading);
      return { x: 90 + (dx * rx + dz * rz) * scale, y: 90 - (dx * fx + dz * fz) * scale };
    };
    ctx.strokeStyle = "#2f6f8f";
    ctx.lineWidth = 3;
    for (const polygon of water) {
      ctx.beginPath();
      polygon.ring.forEach((point, index) => {
        const mapped = project(point[0] ?? 0, point[1] ?? 0);
        if (index === 0) ctx.moveTo(mapped.x, mapped.y);
        else ctx.lineTo(mapped.x, mapped.y);
      });
      ctx.stroke();
    }
    ctx.strokeStyle = "#d7d2c8";
    ctx.lineWidth = 1.4;
    for (const road of roads) {
      const a = project(road.ax, road.az);
      const b = project(road.bx, road.bz);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const blip of blips) {
      const mapped = project(blip.x, blip.z);
      ctx.fillStyle = blip.color;
      ctx.fillRect(mapped.x - 2, mapped.y - 2, 4, 4);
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

  private selectedKind(): ProviderKind {
    const select = this.root.querySelector("#provider");
    const value = select instanceof HTMLSelectElement ? select.value : "baked";
    if (value === "live-swisstopo" || value === "external" || value === "baked") return value;
    return "baked";
  }
}
