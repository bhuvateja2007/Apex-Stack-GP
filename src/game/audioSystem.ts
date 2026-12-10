/**
 * Procedural Web Audio API Sound Engine for Apex Stack GP.
 * Generates real-time engine RPM sound, acceleration/deceleration harmonics,
 * tire squeal during drifting/braking, collision impacts, countdown tones,
 * menu clicks, and an optional retro-motorsport synth bassline.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private squealGain: GainNode | null = null;
  private bgmInterval: number | null = null;
  private bgmStep = 0;

  public isMuted = false;
  private isRunning = false;

  public init(): void {
    if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && navigator.webdriver)) {
      return;
    }
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMuted ? 0 : 0.35;
      this.masterGain.connect(this.ctx.destination);

      // Dual-oscillator engine synth
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc1.frequency.value = 55;

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 110;

      this.engineOsc1.connect(engineFilter);
      this.engineOsc2.connect(engineFilter);
      engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.engineOsc1.start();
      this.engineOsc2.start();

      // Bandpass white-noise buffer for tire squeal & drift screech
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const noiseSource = this.ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const bandpass = this.ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1850;
      bandpass.Q.value = 4.5;

      this.squealGain = this.ctx.createGain();
      this.squealGain.gain.value = 0;

      noiseSource.connect(bandpass);
      bandpass.connect(this.squealGain);
      this.squealGain.connect(this.masterGain);
      noiseSource.start();

      this.isRunning = true;
      this.startBackgroundMusic();
    } catch {
      // Ignore audio autoplay block until user gesture
    }
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.masterGain) {
      this.masterGain.gain.value = muted ? 0 : 0.35;
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.isMuted);
    return this.isMuted;
  }

  public pauseLoops(): void {
    if (!this.engineGain || !this.squealGain) return;
    this.engineGain.gain.value = 0;
    this.squealGain.gain.value = 0;
  }

  public updateContinuousVehicleAudio(
    rpm: number,
    throttle: number,
    isDrifting: boolean,
    slipAngle: number,
    surface: 'asphalt' | 'kerb' | 'grass',
    isActivePlay: boolean
  ): void {
    if (!this.ctx || !this.isRunning || !this.engineOsc1 || !this.engineOsc2 || !this.engineGain || !this.squealGain) {
      return;
    }

    if (!isActivePlay || this.isMuted) {
      this.pauseLoops();
      return;
    }

    const normalizedRpm = Math.max(0, Math.min(1, (rpm - 1000) / 7500));
    const baseFreq = 46 + normalizedRpm * 145;

    this.engineOsc1.frequency.value = baseFreq;
    this.engineOsc2.frequency.value = baseFreq * 1.98;

    const targetEngineVol = 0.07 + throttle * 0.09 + normalizedRpm * 0.06;
    this.engineGain.gain.value = targetEngineVol;

    // Tire squeal volume during drifting or kerb rumble
    let targetSqueal = 0;
    if (isDrifting && surface !== 'grass') {
      targetSqueal = Math.min(0.14, Math.abs(slipAngle) * 0.22);
    } else if (surface === 'kerb' && rpm > 2200) {
      targetSqueal = 0.04;
    }
    this.squealGain.gain.value = targetSqueal;
  }

  public playCollision(intensity: number): void {
    if (!this.ctx || this.isMuted || !this.masterGain || this.ctx.currentTime === 0) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140 + intensity * 60, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.14);

    gain.gain.setValueAtTime(Math.min(0.32, 0.12 + intensity * 0.22), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playCountdownTone(isGo: boolean): void {
    if (!this.ctx || this.isMuted || !this.masterGain || this.ctx.currentTime === 0) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);

    const duration = isGo ? 0.36 : 0.18;
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playCheckpointOrLap(isLap: boolean): void {
    if (!this.ctx || this.isMuted || !this.masterGain || this.ctx.currentTime === 0) return;
    const now = this.ctx.currentTime;
    const notes = isLap ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.07;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  public playUiClick(pitch = 620): void {
    this.init();
    if (!this.ctx || this.isMuted || !this.masterGain || this.ctx.currentTime === 0) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.25, now + 0.045);

    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  private startBackgroundMusic(): void {
    if (this.bgmInterval !== null) return;
    const bassNotes = [110, 110, 130.81, 146.83, 110, 110, 164.81, 146.83];
    this.bgmInterval = window.setInterval(() => {
      if (
        !this.ctx ||
        this.isMuted ||
        !this.masterGain ||
        this.ctx.state !== 'running' ||
        this.ctx.currentTime === 0
      ) {
        return;
      }
      const freq = bassNotes[this.bgmStep % bassNotes.length];
      this.bgmStep++;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.032, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.19);
    }, 220);
  }

  public destroy(): void {
    if (this.bgmInterval !== null) {
      clearInterval(this.bgmInterval);
      this.bgmInterval = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export const soundEngine = new SoundEngine();
