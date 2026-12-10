import { GameState } from './types';

export interface CircuitMusicProfile {
  trackId: string;
  title: string;
  style: string;
  bpm: number;
  bassWave: OscillatorType;
  leadWave: OscillatorType;
  bassNotes: number[];
  leadNotes: (number | null)[];
  highLeadNotes: (number | null)[];
  padChord: number[];
  kickPattern: number[];
  snarePattern: number[];
  hatPattern: number[];
  baseFilterCutoff: number;
}

export const CIRCUIT_MUSIC_PROFILES: Record<string, CircuitMusicProfile> = {
  neon_metropolis: {
    trackId: 'neon_metropolis',
    title: 'Midnight Shinjuku Pulse',
    style: 'Cyberpunk Synthwave · 132 BPM',
    bpm: 132,
    bassWave: 'sawtooth',
    leadWave: 'sawtooth',
    bassNotes: [
      73.42, 73.42, 146.83, 73.42, 87.31, 87.31, 174.61, 87.31,
      65.41, 65.41, 130.81, 65.41, 82.41, 82.41, 110.0, 98.0,
    ],
    leadNotes: [
      293.66, null, 349.23, 440.0, 523.25, null, 440.0, 349.23,
      261.63, null, 329.63, 392.0, 440.0, 392.0, 349.23, 329.63,
    ],
    highLeadNotes: [
      587.33, 440.0, 698.46, 587.33, 880.0, 698.46, 587.33, 523.25,
      523.25, 392.0, 659.25, 523.25, 698.46, 659.25, 587.33, 440.0,
    ],
    padChord: [146.83, 220.0, 261.63, 349.23],
    kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
    snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hatPattern: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    baseFilterCutoff: 1450,
  },
  alpine_pass: {
    trackId: 'alpine_pass',
    title: 'Akina Hairpin Overdrive',
    style: 'High-Tempo Touge Euro-Synth · 138 BPM',
    bpm: 138,
    bassWave: 'sawtooth',
    leadWave: 'square',
    bassNotes: [
      82.41, 164.81, 82.41, 164.81, 98.0, 196.0, 98.0, 196.0,
      110.0, 220.0, 110.0, 220.0, 123.47, 246.94, 110.0, 98.0,
    ],
    leadNotes: [
      329.63, 392.0, 493.88, 659.25, 587.33, 493.88, 392.0, 493.88,
      440.0, 523.25, 659.25, 587.33, 493.88, 440.0, 392.0, 370.0,
    ],
    highLeadNotes: [
      659.25, 783.99, 987.77, 783.99, 739.99, 659.25, 587.33, 659.25,
      880.0, 783.99, 659.25, 587.33, 739.99, 659.25, 587.33, 493.88,
    ],
    padChord: [164.81, 246.94, 329.63, 392.0],
    kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snarePattern: [0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0],
    hatPattern: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    baseFilterCutoff: 1650,
  },
  coastline_drive: {
    trackId: 'coastline_drive',
    title: 'Pacific Causeway Horizon',
    style: 'Melodic Coastal Outrun · 124 BPM',
    bpm: 124,
    bassWave: 'triangle',
    leadWave: 'sawtooth',
    bassNotes: [
      110.0, 110.0, 164.81, 110.0, 73.42, 73.42, 146.83, 73.42,
      82.41, 82.41, 164.81, 82.41, 98.0, 98.0, 146.83, 123.47,
    ],
    leadNotes: [
      440.0, null, 554.37, 659.25, 587.33, null, 493.88, 440.0,
      329.63, null, 440.0, 554.37, 493.88, 440.0, 370.0, 329.63,
    ],
    highLeadNotes: [
      880.0, 659.25, 739.99, 880.0, 739.99, 659.25, 587.33, 659.25,
      659.25, 554.37, 659.25, 739.99, 659.25, 587.33, 554.37, 493.88,
    ],
    padChord: [220.0, 277.18, 329.63, 440.0],
    kickPattern: [1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hatPattern: [1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1],
    baseFilterCutoff: 1550,
  },
  desert_run: {
    trackId: 'desert_run',
    title: 'Red Canyon Mirage',
    style: 'Arid Electro-Drive · 128 BPM',
    bpm: 128,
    bassWave: 'sawtooth',
    leadWave: 'triangle',
    bassNotes: [
      82.41, 82.41, 87.31, 82.41, 110.0, 82.41, 87.31, 98.0,
      82.41, 82.41, 87.31, 82.41, 123.47, 110.0, 98.0, 87.31,
    ],
    leadNotes: [
      329.63, 349.23, 415.3, 440.0, 493.88, null, 440.0, 415.3,
      349.23, 329.63, 293.66, 329.63, 415.3, 349.23, 329.63, null,
    ],
    highLeadNotes: [
      659.25, 698.46, 830.61, 880.0, 783.99, 698.46, 659.25, 587.33,
      698.46, 659.25, 587.33, 659.25, 830.61, 698.46, 659.25, 587.33,
    ],
    padChord: [164.81, 207.65, 246.94, 329.63],
    kickPattern: [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0],
    snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hatPattern: [1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1],
    baseFilterCutoff: 1380,
  },
  industrial_district: {
    trackId: 'industrial_district',
    title: 'Sector 7 Foundry Turbine',
    style: 'Industrial Electro-Techno · 135 BPM',
    bpm: 135,
    bassWave: 'sawtooth',
    leadWave: 'square',
    bassNotes: [
      65.41, 65.41, 65.41, 130.81, 65.41, 65.41, 77.78, 69.3,
      65.41, 65.41, 65.41, 130.81, 98.0, 87.31, 77.78, 69.3,
    ],
    leadNotes: [
      261.63, 311.13, 261.63, null, 349.23, 311.13, 261.63, 233.08,
      261.63, 311.13, 392.0, 349.23, 311.13, 277.18, 261.63, null,
    ],
    highLeadNotes: [
      523.25, 622.25, 523.25, 698.46, 783.99, 698.46, 622.25, 523.25,
      523.25, 622.25, 783.99, 698.46, 622.25, 554.37, 523.25, 466.16,
    ],
    padChord: [130.81, 196.0, 261.63, 311.13],
    kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1],
    snarePattern: [0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hatPattern: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    baseFilterCutoff: 1280,
  },
  forest_circuit: {
    trackId: 'forest_circuit',
    title: 'Blackwood Canopy Rush',
    style: 'Atmospheric Breakbeat Synth · 126 BPM',
    bpm: 126,
    bassWave: 'triangle',
    leadWave: 'triangle',
    bassNotes: [
      98.0, 98.0, 146.83, 98.0, 116.54, 116.54, 174.61, 116.54,
      130.81, 130.81, 196.0, 130.81, 146.83, 130.81, 116.54, 110.0,
    ],
    leadNotes: [
      392.0, 440.0, 466.16, 587.33, 523.25, 466.16, 440.0, 392.0,
      466.16, 523.25, 587.33, 698.46, 659.25, 587.33, 523.25, 440.0,
    ],
    highLeadNotes: [
      783.99, 880.0, 932.33, 783.99, 698.46, 587.33, 698.46, 783.99,
      932.33, 880.0, 783.99, 698.46, 659.25, 587.33, 523.25, 587.33,
    ],
    padChord: [196.0, 233.08, 293.66, 392.0],
    kickPattern: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0],
    snarePattern: [0, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0],
    hatPattern: [1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1],
    baseFilterCutoff: 1520,
  },
  grand_prix_circuit: {
    trackId: 'grand_prix_circuit',
    title: 'Apex Championship Grid',
    style: 'Stadium Motorsport Electro · 140 BPM',
    bpm: 140,
    bassWave: 'sawtooth',
    leadWave: 'sawtooth',
    bassNotes: [
      130.81, 130.81, 130.81, 130.81, 103.83, 103.83, 103.83, 103.83,
      116.54, 116.54, 116.54, 116.54, 98.0, 98.0, 116.54, 123.47,
    ],
    leadNotes: [
      523.25, null, 622.25, 783.99, 698.46, null, 622.25, 523.25,
      466.16, null, 587.33, 698.46, 622.25, 587.33, 523.25, 493.88,
    ],
    highLeadNotes: [
      1046.5, 783.99, 932.33, 1046.5, 932.33, 783.99, 698.46, 783.99,
      932.33, 698.46, 783.99, 932.33, 783.99, 698.46, 622.25, 783.99,
    ],
    padChord: [130.81, 196.0, 261.63, 311.13],
    kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
    snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1],
    hatPattern: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    baseFilterCutoff: 1700,
  },
  night_drift_docks: {
    trackId: 'night_drift_docks',
    title: 'Yokohama Pier 9 Drift',
    style: 'Midnight Dockyard Phonk-Synth · 130 BPM',
    bpm: 130,
    bassWave: 'sawtooth',
    leadWave: 'square',
    bassNotes: [
      61.74, 61.74, 123.47, 61.74, 73.42, 73.42, 146.83, 73.42,
      82.41, 82.41, 164.81, 82.41, 92.5, 82.41, 73.42, 65.41,
    ],
    leadNotes: [
      246.94, 293.66, 370.0, null, 329.63, 293.66, 246.94, null,
      293.66, 370.0, 440.0, 370.0, 329.63, 293.66, 246.94, 220.0,
    ],
    highLeadNotes: [
      493.88, 587.33, 739.99, 659.25, 587.33, 493.88, 440.0, 493.88,
      587.33, 739.99, 880.0, 739.99, 659.25, 587.33, 493.88, 440.0,
    ],
    padChord: [123.47, 185.0, 246.94, 293.66],
    kickPattern: [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0],
    snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hatPattern: [1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1],
    baseFilterCutoff: 1420,
  },
};

export interface AudioVolumeSettings {
  masterVolume: number;
  musicVolume: number;
  vehicleVolume: number;
  ambientVolume: number;
  audioMuted: boolean;
}

/**
 * Multi-Voice Web Audio API Racing Sound & Music Synthesizer for Apex Stack GP.
 *
 * Architecture:
 * - 4 independent gain buses (`masterGain`, `musicBusGain`, `vehicleBusGain`, `ambientBusGain`)
 * - 8 original circuit-specific electronic racing compositions with adaptive transitions
 *   for title, countdown, normal racing, high-speed driving, final lap, pause ducking, and finish fanfares
 * - Physics-driven vehicle synthesis: engine idle/RPM/throttle harmonics, gear-shift transients,
 *   surface-dependent tire rolling road noise (`asphalt`, `kerb`, `grass`), and tire squeal/drift/braking screech
 * - Circuit-specific environmental ambience synthesis
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBusGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private vehicleBusGain: GainNode | null = null;
  private ambientBusGain: GainNode | null = null;

  // Vehicle synthesis nodes
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private roadNoiseFilter: BiquadFilterNode | null = null;
  private roadNoiseGain: GainNode | null = null;

  private squealFilter: BiquadFilterNode | null = null;
  private squealGain: GainNode | null = null;

  // Environmental ambience nodes
  private ambientNoiseFilter: BiquadFilterNode | null = null;
  private ambientLoopGain: GainNode | null = null;
  private ambientDroneOsc: OscillatorNode | null = null;
  private ambientDroneGain: GainNode | null = null;

  private sharedNoiseBuffer: AudioBuffer | null = null;

  // Adaptive music sequencer state
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private activeTrackId = 'neon_metropolis';
  private activeGameState: GameState = 'title';
  private isCountdownActive = false;
  private musicSpeedRatio = 0;
  private isFinalLapActive = false;
  private lastVehicleGear = 1;

  // 4-Channel Mixer state
  public isMuted = false;
  private masterVolume = 0.8;
  private musicVolume = 0.7;
  private vehicleVolume = 0.85;
  private ambientVolume = 0.65;
  private isRunning = false;

  public getCircuitMusicProfile(trackId: string): CircuitMusicProfile {
    return CIRCUIT_MUSIC_PROFILES[trackId] || CIRCUIT_MUSIC_PROFILES.neon_metropolis;
  }

  public getVolumes(): AudioVolumeSettings {
    return {
      masterVolume: this.masterVolume,
      musicVolume: this.musicVolume,
      vehicleVolume: this.vehicleVolume,
      ambientVolume: this.ambientVolume,
      audioMuted: this.isMuted,
    };
  }

  public setVolumes(partial: Partial<AudioVolumeSettings>): void {
    if (partial.masterVolume !== undefined) {
      this.masterVolume = Math.max(0, Math.min(1, partial.masterVolume));
    }
    if (partial.musicVolume !== undefined) {
      this.musicVolume = Math.max(0, Math.min(1, partial.musicVolume));
    }
    if (partial.vehicleVolume !== undefined) {
      this.vehicleVolume = Math.max(0, Math.min(1, partial.vehicleVolume));
    }
    if (partial.ambientVolume !== undefined) {
      this.ambientVolume = Math.max(0, Math.min(1, partial.ambientVolume));
    }
    if (partial.audioMuted !== undefined) {
      this.isMuted = Boolean(partial.audioMuted);
    }
    this.applyMixerGains();
  }

  private applyMixerGains(): void {
    if (!this.ctx) return;
    if (this.masterGain) {
      this.masterGain.gain.value = this.isMuted ? 0 : this.masterVolume * 0.48;
    }
    if (this.musicBusGain) {
      const pauseDuck = this.activeGameState === 'paused' ? 0.38 : 1.0;
      this.musicBusGain.gain.value = this.musicVolume * pauseDuck;
    }
    if (this.vehicleBusGain) {
      this.vehicleBusGain.gain.value = this.vehicleVolume;
    }
    if (this.ambientBusGain) {
      this.ambientBusGain.gain.value = this.ambientVolume;
    }
  }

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

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();

      // Master & 3 Sub-Buses (Music, Vehicle, Ambient)
      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);

      this.musicBusGain = this.ctx.createGain();
      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 1600;
      this.musicFilter.Q.value = 0.9;
      this.musicFilter.connect(this.musicBusGain);
      this.musicBusGain.connect(this.masterGain);

      this.vehicleBusGain = this.ctx.createGain();
      this.vehicleBusGain.connect(this.masterGain);

      this.ambientBusGain = this.ctx.createGain();
      this.ambientBusGain.connect(this.masterGain);

      this.applyMixerGains();

      // Shared white-noise buffer for percussion, road rolling noise, tire squeal, and biome wind/rain
      const bufferSize = this.ctx.sampleRate * 2;
      this.sharedNoiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = this.sharedNoiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // 1. Multi-harmonic vehicle engine synthesizer
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 450;

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc1.frequency.value = 55;

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 110;

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'sine';
      this.engineSubOsc.frequency.value = 27.5;

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineSubOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.vehicleBusGain);

      this.engineOsc1.start();
      this.engineOsc2.start();
      this.engineSubOsc.start();

      // 2. Continuous surface-dependent tire rolling road noise
      const roadNoiseSource = this.ctx.createBufferSource();
      roadNoiseSource.buffer = this.sharedNoiseBuffer;
      roadNoiseSource.loop = true;

      this.roadNoiseFilter = this.ctx.createBiquadFilter();
      this.roadNoiseFilter.type = 'bandpass';
      this.roadNoiseFilter.frequency.value = 320;
      this.roadNoiseFilter.Q.value = 1.4;

      this.roadNoiseGain = this.ctx.createGain();
      this.roadNoiseGain.gain.value = 0;

      roadNoiseSource.connect(this.roadNoiseFilter);
      this.roadNoiseFilter.connect(this.roadNoiseGain);
      this.roadNoiseGain.connect(this.vehicleBusGain);
      roadNoiseSource.start();

      // 3. Bandpass tire squeal / drift / heavy braking screech
      const squealSource = this.ctx.createBufferSource();
      squealSource.buffer = this.sharedNoiseBuffer;
      squealSource.loop = true;

      this.squealFilter = this.ctx.createBiquadFilter();
      this.squealFilter.type = 'bandpass';
      this.squealFilter.frequency.value = 1850;
      this.squealFilter.Q.value = 5.2;

      this.squealGain = this.ctx.createGain();
      this.squealGain.gain.value = 0;

      squealSource.connect(this.squealFilter);
      this.squealFilter.connect(this.squealGain);
      this.squealGain.connect(this.vehicleBusGain);
      squealSource.start();

      // 4. Circuit-specific continuous environmental ambience (wind/rain/surf/crowd texture + subtle biome drone)
      const ambientNoiseSrc = this.ctx.createBufferSource();
      ambientNoiseSrc.buffer = this.sharedNoiseBuffer;
      ambientNoiseSrc.loop = true;

      this.ambientNoiseFilter = this.ctx.createBiquadFilter();
      this.ambientNoiseFilter.type = 'bandpass';
      this.ambientNoiseFilter.frequency.value = 600;
      this.ambientNoiseFilter.Q.value = 1.8;

      this.ambientLoopGain = this.ctx.createGain();
      this.ambientLoopGain.gain.value = 0;

      ambientNoiseSrc.connect(this.ambientNoiseFilter);
      this.ambientNoiseFilter.connect(this.ambientLoopGain);
      this.ambientLoopGain.connect(this.ambientBusGain);
      ambientNoiseSrc.start();

      this.ambientDroneOsc = this.ctx.createOscillator();
      this.ambientDroneOsc.type = 'sine';
      this.ambientDroneOsc.frequency.value = 82.41;

      this.ambientDroneGain = this.ctx.createGain();
      this.ambientDroneGain.gain.value = 0;

      this.ambientDroneOsc.connect(this.ambientDroneGain);
      this.ambientDroneGain.connect(this.ambientBusGain);
      this.ambientDroneOsc.start();

      this.isRunning = true;
      this.scheduleNextMusicStep();
    } catch {
      // Ignore audio autoplay block until user gesture
    }
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    this.applyMixerGains();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.isMuted);
    return this.isMuted;
  }

  public pauseLoops(): void {
    if (this.engineGain) this.engineGain.gain.value = 0;
    if (this.roadNoiseGain) this.roadNoiseGain.gain.value = 0;
    if (this.squealGain) this.squealGain.gain.value = 0;
    if (this.ambientLoopGain) this.ambientLoopGain.gain.value = 0;
    if (this.ambientDroneGain) this.ambientDroneGain.gain.value = 0;
  }

  /**
   * Updates the adaptive soundtrack state so circuit music responds dynamically to
   * track selection, countdown, vehicle speed, final-lap boost, and pause ducking.
   */
  public setMusicContext(context: {
    trackId: string;
    gameState: GameState;
    isCountdown: boolean;
    speedRatio: number;
    isFinalLap: boolean;
  }): void {
    const wasFinalLap = this.isFinalLapActive;
    const prevState = this.activeGameState;

    if (context.trackId && context.trackId !== this.activeTrackId) {
      this.activeTrackId = context.trackId;
      this.bgmStep = 0;
    }

    this.activeGameState = context.gameState;
    this.isCountdownActive = context.isCountdown;
    this.musicSpeedRatio = Math.max(0, Math.min(1, context.speedRatio));
    this.isFinalLapActive = context.isFinalLap;

    if (prevState !== context.gameState) {
      this.applyMixerGains();
    }

    if (!wasFinalLap && context.isFinalLap && context.gameState === 'playing') {
      this.playFinalLapStinger();
    }

    if (this.ctx && this.musicFilter) {
      const profile = this.getCircuitMusicProfile(this.activeTrackId);
      let targetCutoff = profile.baseFilterCutoff;
      if (this.activeGameState === 'paused') {
        targetCutoff = 520;
      } else if (this.activeGameState === 'title') {
        targetCutoff = profile.baseFilterCutoff * 0.78;
      } else if (this.isCountdownActive) {
        targetCutoff = profile.baseFilterCutoff * 0.65;
      } else {
        targetCutoff =
          profile.baseFilterCutoff +
          this.musicSpeedRatio * 1150 +
          (this.isFinalLapActive ? 450 : 0);
      }
      this.musicFilter.frequency.value = Math.min(4800, Math.max(380, targetCutoff));
    }
  }

  /**
   * Updates continuous vehicle engine RPM, throttle harmonics, gear-shift transients,
   * tire rolling noise across asphalt/kerb/grass, and tire drift/brake squealing.
   */
  public updateContinuousVehicleAudio(
    rpm: number,
    throttle: number,
    isDrifting: boolean,
    slipAngle: number,
    surface: 'asphalt' | 'kerb' | 'grass',
    isActivePlay: boolean,
    gear = 1,
    speed = 0,
    brake = 0
  ): void {
    if (
      !this.ctx ||
      !this.isRunning ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineSubOsc ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.roadNoiseFilter ||
      !this.roadNoiseGain ||
      !this.squealFilter ||
      !this.squealGain
    ) {
      return;
    }

    if (!isActivePlay || this.isMuted) {
      this.pauseLoops();
      return;
    }

    // Detect gear shifts for crisp transmission shift transients
    if (gear !== this.lastVehicleGear && gear > 0 && this.lastVehicleGear > 0 && speed > 45) {
      this.playGearShiftTransient(gear > this.lastVehicleGear);
    }
    this.lastVehicleGear = gear;

    const normalizedRpm = Math.max(0, Math.min(1, (rpm - 1000) / 7500));
    const speedRatio = Math.max(0, Math.min(1, Math.abs(speed) / 780));
    const baseFreq = 46 + normalizedRpm * 148;

    this.engineOsc1.frequency.value = baseFreq;
    this.engineOsc2.frequency.value = baseFreq * 1.98;
    this.engineSubOsc.frequency.value = baseFreq * 0.5;
    this.engineFilter.frequency.value = 340 + throttle * 640 + normalizedRpm * 780;

    const targetEngineVol = 0.065 + throttle * 0.095 + normalizedRpm * 0.065;
    this.engineGain.gain.value = targetEngineVol;

    // Surface-dependent tire rolling road noise
    if (speedRatio > 0.03) {
      if (surface === 'kerb') {
        this.roadNoiseFilter.frequency.value = 240 + speedRatio * 360;
        this.roadNoiseGain.gain.value = 0.055 + speedRatio * 0.065;
      } else if (surface === 'grass') {
        this.roadNoiseFilter.frequency.value = 680 + speedRatio * 420;
        this.roadNoiseGain.gain.value = 0.05 + speedRatio * 0.06;
      } else {
        this.roadNoiseFilter.frequency.value = 340 + speedRatio * 280;
        this.roadNoiseGain.gain.value = 0.02 + speedRatio * 0.035;
      }
    } else {
      this.roadNoiseGain.gain.value = 0;
    }

    // Tire squeal during drifting, cornering slip, or heavy braking
    let targetSqueal = 0;
    const isHeavyBraking = brake > 0.55 && Math.abs(speed) > 175 && surface === 'asphalt';
    if (isDrifting && surface !== 'grass') {
      targetSqueal = Math.min(0.15, Math.abs(slipAngle) * 0.24);
      this.squealFilter.frequency.value = 1750 + Math.min(600, Math.abs(slipAngle) * 420);
    } else if (isHeavyBraking) {
      targetSqueal = Math.min(0.11, brake * 0.12);
      this.squealFilter.frequency.value = 1620 + speedRatio * 320;
    } else if (surface === 'kerb' && rpm > 2100) {
      targetSqueal = 0.045;
      this.squealFilter.frequency.value = 920;
    }
    this.squealGain.gain.value = targetSqueal;
  }

  /**
   * Updates circuit-specific environmental ambience (city rain/hum, alpine wind, coastal surf,
   * desert canyon wind, industrial machinery hum, forest breeze, stadium crowd roar, harbour dockyard).
   */
  public updateEnvironmentAmbience(
    trackId: string,
    speedRatio: number,
    isActive: boolean
  ): void {
    if (
      !this.ctx ||
      !this.isRunning ||
      !this.ambientNoiseFilter ||
      !this.ambientLoopGain ||
      !this.ambientDroneOsc ||
      !this.ambientDroneGain
    ) {
      return;
    }

    if (!isActive || this.isMuted) {
      this.ambientLoopGain.gain.value = 0;
      this.ambientDroneGain.gain.value = 0;
      return;
    }

    const t = this.ctx.currentTime;
    const lfo = 0.5 + 0.5 * Math.sin(t * 1.1);
    const clampedSpeed = Math.max(0, Math.min(1, speedRatio));

    switch (trackId) {
      case 'neon_metropolis':
        // Midnight urban rain hiss + neon transformer hum
        this.ambientNoiseFilter.frequency.value = 1250 + clampedSpeed * 450;
        this.ambientNoiseFilter.Q.value = 1.2;
        this.ambientLoopGain.gain.value = 0.032 + clampedSpeed * 0.02;
        this.ambientDroneOsc.frequency.value = 73.42;
        this.ambientDroneGain.gain.value = 0.018;
        break;
      case 'alpine_pass':
        // High-altitude mountain wind gusting across the ridge
        this.ambientNoiseFilter.frequency.value = 480 + lfo * 340 + clampedSpeed * 520;
        this.ambientNoiseFilter.Q.value = 3.2;
        this.ambientLoopGain.gain.value = 0.035 + lfo * 0.015 + clampedSpeed * 0.025;
        this.ambientDroneOsc.frequency.value = 82.41;
        this.ambientDroneGain.gain.value = 0.012;
        break;
      case 'coastline_drive':
        // Rhythmic ocean surf waves & coastal breeze
        this.ambientNoiseFilter.frequency.value = 360 + lfo * 280 + clampedSpeed * 320;
        this.ambientNoiseFilter.Q.value = 1.5;
        this.ambientLoopGain.gain.value = 0.028 + lfo * 0.022;
        this.ambientDroneOsc.frequency.value = 110.0;
        this.ambientDroneGain.gain.value = 0.01;
        break;
      case 'desert_run':
        // Dry canyon wind & blowing sand shimmer
        this.ambientNoiseFilter.frequency.value = 720 + lfo * 260 + clampedSpeed * 480;
        this.ambientNoiseFilter.Q.value = 2.6;
        this.ambientLoopGain.gain.value = 0.026 + clampedSpeed * 0.024;
        this.ambientDroneOsc.frequency.value = 82.41;
        this.ambientDroneGain.gain.value = 0.014;
        break;
      case 'industrial_district':
        // Heavy foundry machinery & turbine resonance
        this.ambientNoiseFilter.frequency.value = 290 + clampedSpeed * 260;
        this.ambientNoiseFilter.Q.value = 2.1;
        this.ambientLoopGain.gain.value = 0.03;
        this.ambientDroneOsc.frequency.value = 65.41;
        this.ambientDroneGain.gain.value = 0.026;
        break;
      case 'forest_circuit':
        // Rustling woodland canopy breeze
        this.ambientNoiseFilter.frequency.value = 840 + lfo * 220 + clampedSpeed * 320;
        this.ambientNoiseFilter.Q.value = 1.7;
        this.ambientLoopGain.gain.value = 0.024 + lfo * 0.012;
        this.ambientDroneOsc.frequency.value = 98.0;
        this.ambientDroneGain.gain.value = 0.01;
        break;
      case 'grand_prix_circuit':
        // Stadium grandstand crowd roar & PA atmosphere
        this.ambientNoiseFilter.frequency.value = 540 + lfo * 180 + clampedSpeed * 350;
        this.ambientNoiseFilter.Q.value = 1.3;
        this.ambientLoopGain.gain.value = 0.034 + lfo * 0.014;
        this.ambientDroneOsc.frequency.value = 130.81;
        this.ambientDroneGain.gain.value = 0.016;
        break;
      case 'night_drift_docks':
      default:
        // Harbour rain & container yard generator hum
        this.ambientNoiseFilter.frequency.value = 980 + lfo * 210 + clampedSpeed * 380;
        this.ambientNoiseFilter.Q.value = 1.6;
        this.ambientLoopGain.gain.value = 0.032 + clampedSpeed * 0.018;
        this.ambientDroneOsc.frequency.value = 61.74;
        this.ambientDroneGain.gain.value = 0.022;
        break;
    }
  }

  public playGearShiftTransient(isUpshift: boolean): void {
    if (!this.ctx || this.isMuted || !this.vehicleBusGain || this.ctx.currentTime === 0) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isUpshift ? 240 : 180, now);
    osc.frequency.exponentialRampToValueAtTime(isUpshift ? 110 : 260, now + 0.065);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    osc.connect(gain);
    gain.connect(this.vehicleBusGain);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playCollision(intensity: number): void {
    if (!this.ctx || this.isMuted || !this.vehicleBusGain || this.ctx.currentTime === 0) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145 + intensity * 65, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.15);

    gain.gain.setValueAtTime(Math.min(0.34, 0.12 + intensity * 0.22), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(this.vehicleBusGain);
    osc.start(now);
    osc.stop(now + 0.17);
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

  public playFinalLapStinger(): void {
    if (!this.ctx || this.isMuted || !this.musicBusGain || this.ctx.currentTime === 0) return;
    const now = this.ctx.currentTime;
    const stingerNotes = [440, 554.37, 659.25, 880, 1108.73];
    stingerNotes.forEach((freq, idx) => {
      if (!this.ctx || !this.musicBusGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const t = now + idx * 0.055;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(this.musicBusGain);
      osc.start(t);
      osc.stop(t + 0.19);
    });
  }

  public playRaceFinishFanfare(isVictory: boolean): void {
    if (!this.ctx || this.isMuted || !this.musicBusGain || this.ctx.currentTime === 0) return;
    const now = this.ctx.currentTime;
    const sequence = isVictory
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [440.0, 392.0, 349.23, 329.63];

    sequence.forEach((freq, idx) => {
      if (!this.ctx || !this.musicBusGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isVictory ? 'sawtooth' : 'triangle';
      const t = now + idx * 0.095;
      const dur = idx === sequence.length - 1 ? 0.42 : 0.18;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.13, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain);
      gain.connect(this.musicBusGain);
      osc.start(t);
      osc.stop(t + dur + 0.02);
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

  private scheduleNextMusicStep(): void {
    if (this.bgmTimer !== null) {
      window.clearTimeout(this.bgmTimer);
      this.bgmTimer = null;
    }

    const profile = this.getCircuitMusicProfile(this.activeTrackId);
    const effectiveBpm = profile.bpm * (this.isFinalLapActive ? 1.06 : 1.0);
    const sixteenthMs = Math.max(85, Math.round((60000 / effectiveBpm) / 4));

    this.triggerSynthesizedMusicStep(profile, sixteenthMs / 1000);

    this.bgmTimer = window.setTimeout(() => {
      this.scheduleNextMusicStep();
    }, sixteenthMs);
  }

  private triggerSynthesizedMusicStep(profile: CircuitMusicProfile, stepDurationSec: number): void {
    if (
      !this.ctx ||
      this.isMuted ||
      this.musicVolume <= 0.01 ||
      !this.musicFilter ||
      this.ctx.state !== 'running' ||
      this.ctx.currentTime === 0
    ) {
      return;
    }

    const step = this.bgmStep % 16;
    this.bgmStep++;
    const now = this.ctx.currentTime;
    const isPlayingRace = this.activeGameState === 'playing' && !this.isCountdownActive;

    // 1. Electronic Kick Drum
    if (profile.kickPattern[step]) {
      const kickOsc = this.ctx.createOscillator();
      const kickGain = this.ctx.createGain();
      kickOsc.type = 'sine';
      kickOsc.frequency.setValueAtTime(135, now);
      kickOsc.frequency.exponentialRampToValueAtTime(38, now + 0.09);
      kickGain.gain.setValueAtTime(isPlayingRace ? 0.14 : 0.08, now);
      kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      kickOsc.connect(kickGain);
      kickGain.connect(this.musicFilter);
      kickOsc.start(now);
      kickOsc.stop(now + 0.12);
    }

    // 2. Electronic Snare Drum (noise burst + body tone)
    if (isPlayingRace && profile.snarePattern[step] && this.sharedNoiseBuffer) {
      const snareNoise = this.ctx.createBufferSource();
      snareNoise.buffer = this.sharedNoiseBuffer;
      const snareFilter = this.ctx.createBiquadFilter();
      snareFilter.type = 'highpass';
      snareFilter.frequency.value = 950;
      const snareGain = this.ctx.createGain();
      snareGain.gain.setValueAtTime(0.065, now);
      snareGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      snareNoise.connect(snareFilter);
      snareFilter.connect(snareGain);
      snareGain.connect(this.musicFilter);
      snareNoise.start(now);
      snareNoise.stop(now + 0.1);
    }

    // 3. Crisp Hi-Hat groove
    if (profile.hatPattern[step] && this.sharedNoiseBuffer && this.activeGameState !== 'paused') {
      const hatNoise = this.ctx.createBufferSource();
      hatNoise.buffer = this.sharedNoiseBuffer;
      const hatFilter = this.ctx.createBiquadFilter();
      hatFilter.type = 'highpass';
      hatFilter.frequency.value = 5200;
      const hatGain = this.ctx.createGain();
      const hatVol = step % 2 === 0 ? 0.025 : 0.015;
      hatGain.gain.setValueAtTime(hatVol * (0.65 + this.musicSpeedRatio * 0.55), now);
      hatGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      hatNoise.connect(hatFilter);
      hatFilter.connect(hatGain);
      hatGain.connect(this.musicFilter);
      hatNoise.start(now);
      hatNoise.stop(now + 0.04);
    }

    // 4. Driving Synth Bassline
    const bassFreq = profile.bassNotes[step % profile.bassNotes.length];
    if (bassFreq) {
      const bassOsc = this.ctx.createOscillator();
      const bassGain = this.ctx.createGain();
      bassOsc.type = profile.bassWave;
      bassOsc.frequency.setValueAtTime(bassFreq, now);
      const bassDur = Math.max(0.08, stepDurationSec * 0.88);
      bassGain.gain.setValueAtTime(isPlayingRace ? 0.068 : 0.042, now);
      bassGain.gain.exponentialRampToValueAtTime(0.001, now + bassDur);
      bassOsc.connect(bassGain);
      bassGain.connect(this.musicFilter);
      bassOsc.start(now);
      bassOsc.stop(now + bassDur + 0.01);
    }

    // 5. Melodic Racing Synth Lead (plus high-octave harmony during high-speed / final lap)
    const leadFreq = profile.leadNotes[step % profile.leadNotes.length];
    if (leadFreq && !this.isCountdownActive) {
      const leadOsc = this.ctx.createOscillator();
      const leadGain = this.ctx.createGain();
      leadOsc.type = profile.leadWave;
      leadOsc.frequency.setValueAtTime(leadFreq, now);
      const leadDur = Math.max(0.09, stepDurationSec * 0.92);
      const leadVol = isPlayingRace ? 0.045 + this.musicSpeedRatio * 0.022 : 0.028;
      leadGain.gain.setValueAtTime(leadVol, now);
      leadGain.gain.exponentialRampToValueAtTime(0.001, now + leadDur);
      leadOsc.connect(leadGain);
      leadGain.connect(this.musicFilter);
      leadOsc.start(now);
      leadOsc.stop(now + leadDur + 0.01);
    }

    if (isPlayingRace && (this.isFinalLapActive || this.musicSpeedRatio > 0.62)) {
      const hiFreq = profile.highLeadNotes[step % profile.highLeadNotes.length];
      if (hiFreq && (this.isFinalLapActive || step % 2 === 0)) {
        const hiOsc = this.ctx.createOscillator();
        const hiGain = this.ctx.createGain();
        hiOsc.type = 'triangle';
        hiOsc.frequency.setValueAtTime(hiFreq, now);
        const hiDur = Math.max(0.08, stepDurationSec * 0.85);
        hiGain.gain.setValueAtTime(this.isFinalLapActive ? 0.036 : 0.022, now);
        hiGain.gain.exponentialRampToValueAtTime(0.001, now + hiDur);
        hiOsc.connect(hiGain);
        hiGain.connect(this.musicFilter);
        hiOsc.start(now);
        hiOsc.stop(now + hiDur + 0.01);
      }
    }

    // 6. Atmospheric Synth Pad Chord on bar downbeat (step === 0)
    if (step === 0) {
      const barDur = Math.max(0.6, stepDurationSec * 14);
      for (const chordFreq of profile.padChord) {
        const padOsc = this.ctx.createOscillator();
        const padGain = this.ctx.createGain();
        padOsc.type = 'triangle';
        padOsc.frequency.setValueAtTime(chordFreq, now);
        padGain.gain.setValueAtTime(0.001, now);
        padGain.gain.linearRampToValueAtTime(0.018, now + 0.12);
        padGain.gain.exponentialRampToValueAtTime(0.001, now + barDur);
        padOsc.connect(padGain);
        padGain.connect(this.musicFilter);
        padOsc.start(now);
        padOsc.stop(now + barDur + 0.02);
      }
    }
  }

  public destroy(): void {
    if (this.bgmTimer !== null) {
      clearTimeout(this.bgmTimer);
      this.bgmTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export const soundEngine = new SoundEngine();

