export class AudioBus {
  private context: AudioContext | null = null;
  private engine: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;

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
    if (!active) {
      this.engineGain?.gain.setTargetAtTime(0, this.context?.currentTime ?? 0, 0.1);
      return;
    }
    this.resume();
    if (!this.context) return;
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
    this.engineGain.gain.setTargetAtTime(0.018, this.context.currentTime, 0.1);
  }

  private blip(frequency: number, duration: number, type: OscillatorType): void {
    this.resume();
    if (!this.context) return;
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(this.context.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, this.context.currentTime + duration);
    osc.stop(this.context.currentTime + duration);
  }
}
