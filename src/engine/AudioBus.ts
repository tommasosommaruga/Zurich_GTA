export interface AudioVolumes {
  master: number;
  sfx: number;
  engine: number;
  siren: number;
}

export class AudioBus {
  private context: AudioContext | null = null;
  private engine: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private siren: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private volumes: AudioVolumes = { master: 0.8, sfx: 0.8, engine: 0.6, siren: 0.7 };

  setVolumes(volumes: AudioVolumes): void {
    this.volumes = { ...volumes };
    if (this.context && this.volumes.master <= 0.001) {
      this.engineGain?.gain.setTargetAtTime(0, this.context.currentTime, 0.08);
      this.sirenGain?.gain.setTargetAtTime(0, this.context.currentTime, 0.08);
    }
  }

  resume(): void {
    if (!this.context) this.context = new AudioContext();
    if (this.context.state === "suspended") void this.context.resume();
  }

  horn(): void {
    this.blip(220, 0.18, "square");
  }

  splash(): void {
    this.blip(140, 0.12, "sine");
  }

  setEngine(active: boolean, speed: number): void {
    const level = this.volumes.master * this.volumes.engine;
    if (!active || level <= 0.001) {
      this.engineGain?.gain.setTargetAtTime(0, this.context?.currentTime ?? 0, 0.1);
      return;
    }
    if (!this.context || this.context.state !== "running") return;
    if (!this.engine || !this.engineGain) {
      this.engine = this.context.createOscillator();
      this.engine.type = "sawtooth";
      this.engineGain = this.context.createGain();
      this.engineGain.gain.value = 0;
      this.engine.connect(this.engineGain);
      this.engineGain.connect(this.context.destination);
      this.engine.start();
    }
    const rate = 48 + Math.min(140, Math.abs(speed) * 3);
    this.engine.frequency.setTargetAtTime(rate, this.context.currentTime, 0.1);
    this.engineGain.gain.setTargetAtTime(0.022 * level, this.context.currentTime, 0.1);
  }

  setSiren(active: boolean, timeSec: number): void {
    const level = this.volumes.master * this.volumes.siren;
    if (!active || level <= 0.001) {
      this.sirenGain?.gain.setTargetAtTime(0, this.context?.currentTime ?? 0, 0.12);
      return;
    }
    if (!this.context || this.context.state !== "running") return;
    if (!this.siren || !this.sirenGain) {
      this.siren = this.context.createOscillator();
      this.siren.type = "triangle";
      this.sirenGain = this.context.createGain();
      this.sirenGain.gain.value = 0;
      this.siren.connect(this.sirenGain);
      this.sirenGain.connect(this.context.destination);
      this.siren.start();
    }
    // European two-tone police siren (Stadtpolizei style)
    const freq = Math.floor(timeSec * 2.2) % 2 === 0 ? 587 : 440;
    this.siren.frequency.setTargetAtTime(freq, this.context.currentTime, 0.04);
    this.sirenGain.gain.setTargetAtTime(0.026 * level, this.context.currentTime, 0.08);
  }

  private blip(frequency: number, duration: number, type: OscillatorType): void {
    const level = this.volumes.master * this.volumes.sfx;
    if (level <= 0.001) return;
    this.resume();
    if (!this.context) return;
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.value = 0.05 * level;
    osc.connect(gain);
    gain.connect(this.context.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, this.context.currentTime + duration);
    osc.stop(this.context.currentTime + duration);
  }
}
