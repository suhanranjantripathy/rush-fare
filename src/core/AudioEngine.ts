export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private muted = false;
  private started = false;

  public unlock() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.35;
      this.masterGain.connect(this.ctx.destination);

      // Engine synth (sawtooth + sub triangle through lowpass)
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 320;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;
      this.engineOsc.connect(this.engineFilter);
      this.engineOsc.start();

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'triangle';
      this.engineSubOsc.frequency.value = 28;
      this.engineSubOsc.connect(this.engineFilter);
      this.engineSubOsc.start();

      // Shared white noise buffer for tire screech & nitro whoosh
      const sampleRate = this.ctx.sampleRate;
      const noiseBuf = this.ctx.createBuffer(1, sampleRate * 2, sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Drift tire screech (bandpass noise)
      const driftSrc = this.ctx.createBufferSource();
      driftSrc.buffer = noiseBuf;
      driftSrc.loop = true;
      const driftFilter = this.ctx.createBiquadFilter();
      driftFilter.type = 'bandpass';
      driftFilter.frequency.value = 1850;
      driftFilter.Q.value = 6.0;
      this.driftGain = this.ctx.createGain();
      this.driftGain.gain.value = 0.0;
      driftSrc.connect(driftFilter);
      driftFilter.connect(this.driftGain);
      this.driftGain.connect(this.masterGain);
      driftSrc.start();

      // Nitro whoosh (highpass noise)
      const nitroSrc = this.ctx.createBufferSource();
      nitroSrc.buffer = noiseBuf;
      nitroSrc.loop = true;
      const nitroFilter = this.ctx.createBiquadFilter();
      nitroFilter.type = 'bandpass';
      nitroFilter.frequency.value = 520;
      nitroFilter.Q.value = 0.8;
      this.nitroGain = this.ctx.createGain();
      this.nitroGain.gain.value = 0.0;
      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(this.masterGain);
      nitroSrc.start();

      this.started = true;
    } catch {
      // Ignore audio errors on restricted environments
    }
  }

  public isMuted() {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.35, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  public update(speedRatio: number, isDrifting: boolean, isBoosting: boolean, active: boolean) {
    if (!this.started || !this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineGain || !this.engineFilter || !this.driftGain || !this.nitroGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const clamped = Math.min(1.4, Math.max(0, speedRatio));
    const targetVol = active ? 0.14 + clamped * 0.12 : 0.0;
    const freq = 50 + clamped * 165 + (isBoosting ? 45 : 0);

    this.engineGain.gain.setTargetAtTime(targetVol, now, 0.06);
    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.05);
    this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(240 + clamped * 900 + (isBoosting ? 500 : 0), now, 0.06);

    const driftVol = active && isDrifting && clamped > 0.18 ? 0.18 : 0.0;
    this.driftGain.gain.setTargetAtTime(driftVol, now, 0.05);

    const nitroVol = active && isBoosting ? 0.24 : 0.0;
    this.nitroGain.gain.setTargetAtTime(nitroVol, now, 0.05);
  }

  public playPickup() {
    this.playToneSequence([523.25, 659.25, 783.99], 0.075, 'triangle', 0.22);
  }

  public playDropoff() {
    this.playToneSequence([523.25, 659.25, 783.99, 1046.5], 0.09, 'triangle', 0.28);
  }

  public playFail() {
    this.playToneSequence([293.66, 220.0], 0.14, 'sawtooth', 0.14);
  }

  public playCrash(intensity = 0.6) {
    if (!this.started || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    g.gain.setValueAtTime(Math.min(0.4, 0.18 + intensity * 0.2), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  private playToneSequence(freqs: number[], stepSec: number, type: OscillatorType, vol: number) {
    if (!this.started || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    freqs.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f, now + idx * stepSec);
      g.gain.setValueAtTime(0.001, now + idx * stepSec);
      g.gain.linearRampToValueAtTime(vol, now + idx * stepSec + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + (idx + 1) * stepSec + 0.08);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + idx * stepSec);
      osc.stop(now + (idx + 1) * stepSec + 0.1);
    });
  }
}
