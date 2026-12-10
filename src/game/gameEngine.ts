import { computeOpponentAiInput } from './aiController';
import { soundEngine } from './audioSystem';
import {
  addCameraTrauma,
  createCameraState,
  normalizeCameraMode,
  updateCamera,
  worldToScreen25D,
} from './cameraSystem';
import { InputController } from './inputSystem';
import {
  multiplayerClient,
  MultiplayerRoomState,
  RemoteRacerPacket,
} from './multiplayerClient';
import {
  createVehicleState,
  normalizeAngle,
  resolveCarToCarCollisions,
  stepVehiclePhysics,
} from './physicsEngine';
import {
  prewarmTrackPropSprites,
  renderFrontViewVehicleHood,
  renderSpriteStackedProp,
  renderSpriteStackedVehicle,
} from './spriteStackRenderer';
import { renderContinuousTrack, renderParallaxAtmosphereLayer } from './trackRenderer';
import { getStartingGridPositions, getTrackById, queryTrackProjection } from './trackSystem';
import {
  AiDifficulty,
  AiPersonality,
  CameraMode,
  CameraState,
  GameMode,
  GameState,
  GraphicsQuality,
  Particle,
  RaceTelemetry,
  Skidmark,
  TrackDefinition,
  VehicleCustomization,
  VehicleState,
} from './types';
import { getDefaultCustomization, getVehicleSpec, VEHICLES } from './vehicles';

const FIXED_DT = 1 / 60;
const MAX_PARTICLES = 180;
const MAX_SKIDMARKS = 380;

export class RacingGameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public input: InputController;

  public gameState: GameState = 'title';
  public gameMode: GameMode = 'circuit_race';
  public track: TrackDefinition;
  public selectedVehicleId: string = VEHICLES[0].id;
  public playerCustomizations: Record<string, VehicleCustomization> = {};
  public aiDifficulty: AiDifficulty = 'pro';
  public weatherParticlesEnabled = true;
  public graphicsQuality: GraphicsQuality = 'high';
  public vibrationEnabled = true;
  public steeringSensitivity = 1.0;
  public overlayHoldActive = false;
  public activeCareerEventId: string | null = null;
  public customLapCount: number | null = null;

  // Multiplayer session fields
  public isMultiplayerRace = false;
  public activeRoomCode: string | null = null;
  public localPlayerId = 'player';
  public localDisplayName = 'YOU';
  public collisionsEnabled = true;
  private mpRaceStartServerTimestamp: number | null = null;
  private mpSyncTimer = 0;

  public vehicles: VehicleState[] = [];
  public camera: CameraState;

  private particles: Particle[] = [];
  private particleCursor = 0;
  private skidmarks: Skidmark[] = [];
  private skidmarkCursor = 0;

  private rafId: number | null = null;
  private loopTimerId: number | null = null;
  private lastFrameTime = 0;
  private physicsAccumulator = 0;
  private hitstopTimer = 0;
  private tourTime = 0;

  private countdownTimer = 0;
  private lastCountdownInt = 4;
  private raceTimer = 0;
  private modeTimer = 0;
  private eliminatedCount = 0;

  private lastEarnedCredits = 0;
  private lastEarnedStars = 0;
  private lastChampionshipPoints = 0;

  private onTelemetryUpdate: (telemetry: RaceTelemetry) => void;
  private onSessionComplete?: (summary: {
    trackId: string;
    gameMode: GameMode;
    position: number;
    bestLapTime: number | null;
    driftScore: number;
    playerEliminated: boolean;
    careerEventId: string | null;
    distanceMeters: number;
    isMultiplayer: boolean;
  }) => {
    earnedCredits: number;
    earnedStars: number;
    championshipPoints: number;
  };
  private telemetryBroadcastTimer = 0;

  constructor(
    canvas: HTMLCanvasElement,
    onTelemetryUpdate: (telemetry: RaceTelemetry) => void,
    onSessionComplete?: RacingGameEngine['onSessionComplete']
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.input = new InputController();
    this.track = getTrackById('neon_metropolis');
    this.camera = createCameraState('mirror_view');
    this.onTelemetryUpdate = onTelemetryUpdate;
    this.onSessionComplete = onSessionComplete;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 3,
        color: '#ffffff',
        alpha: 0,
        life: 0,
        maxLife: 1,
      });
    }

    this.setupShowcaseOrRace(true);
  }

  private lastCssWidth = 0;
  private lastCssHeight = 0;

  public getViewportZoomScale(): number {
    const minDim = Math.min(this.canvas.width || 800, this.canvas.height || 450);
    if (minDim < 360) return 0.82;
    if (minDim < 480) return 0.88;
    if ((this.canvas.width || 800) < 980) return 0.94;
    return 1.0;
  }

  public updateViewportSize(cssWidth: number, cssHeight: number): void {
    const wasPortrait = this.lastCssHeight > this.lastCssWidth;
    const isPortrait = cssHeight > cssWidth;
    const orientationChanged = wasPortrait !== isPortrait;

    // Ignore minor 1px mobile browser chrome fluctuations unless orientation changed or initial setup
    if (
      this.lastCssWidth > 0 &&
      !orientationChanged &&
      Math.abs(cssWidth - this.lastCssWidth) < 2 &&
      Math.abs(cssHeight - this.lastCssHeight) < 2
    ) {
      return;
    }

    this.lastCssWidth = cssWidth;
    this.lastCssHeight = cssHeight;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const scaleFactor =
      this.graphicsQuality === 'performance'
        ? 0.78
        : this.graphicsQuality === 'balanced'
          ? 1.0
          : Math.min(1.25, dpr);

    const nextW = Math.max(320, Math.round(cssWidth * scaleFactor));
    const nextH = Math.max(240, Math.round(cssHeight * scaleFactor));

    if (this.canvas.width !== nextW || this.canvas.height !== nextH) {
      this.canvas.width = nextW;
      this.canvas.height = nextH;
    }
  }

  public isLoopRunning(): boolean {
    return this.rafId !== null;
  }

  public startLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.input.detach();
    this.input.attach();
    this.lastFrameTime = performance.now();
    const tick = (now: number) => {
      const elapsedMs = now - this.lastFrameTime;
      this.lastFrameTime = now;

      // Guard against background tab resume or mobile lock-screen wake spikes:
      // reset accumulator so resuming never bursts multiple physics steps at once.
      let clampedDt: number;
      if (elapsedMs > 120 || elapsedMs < 0) {
        this.physicsAccumulator = 0;
        clampedDt = FIXED_DT;
      } else {
        clampedDt = Math.min(Math.max(0.001, elapsedMs / 1000), 0.05);
      }

      const pausedForShot =
        typeof window !== 'undefined' &&
        (window as unknown as { __pauseRenderLoop?: boolean }).__pauseRenderLoop === true;
      if (!pausedForShot) {
        this.update(clampedDt);
        this.render();
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stopLoop(): void {
    this.input.detach();
    if (this.loopTimerId !== null) {
      clearTimeout(this.loopTimerId);
      this.loopTimerId = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    soundEngine.pauseLoops();
  }

  public configureSession(config: {
    vehicleId?: string;
    trackId?: string;
    gameMode?: GameMode;
    cameraMode?: CameraMode;
    aiDifficulty?: AiDifficulty;
    weatherParticles?: boolean;
    graphicsQuality?: GraphicsQuality;
    vibrationEnabled?: boolean;
    steeringSensitivity?: number;
    customizations?: Record<string, VehicleCustomization>;
    careerEventId?: string | null;
    laps?: number | null;
    localPlayerId?: string;
    localDisplayName?: string;
  }): void {
    const prevTrackId = this.track.id;
    if (config.vehicleId) this.selectedVehicleId = config.vehicleId;
    if (config.trackId) this.track = getTrackById(config.trackId);
    if (config.gameMode) this.gameMode = config.gameMode;
    if (config.cameraMode) {
      this.camera.mode = normalizeCameraMode(config.cameraMode);
    }
    if (config.aiDifficulty) this.aiDifficulty = config.aiDifficulty;
    if (config.weatherParticles !== undefined) {
      this.weatherParticlesEnabled = config.weatherParticles;
    }
    if (config.graphicsQuality) {
      this.graphicsQuality = config.graphicsQuality;
      if (typeof window !== 'undefined') {
        this.updateViewportSize(window.innerWidth, window.innerHeight);
      }
    }
    if (config.vibrationEnabled !== undefined) {
      this.vibrationEnabled = config.vibrationEnabled;
    }
    if (config.steeringSensitivity !== undefined) {
      this.steeringSensitivity = Math.max(0.65, Math.min(1.4, config.steeringSensitivity));
    }
    if (config.customizations) {
      this.playerCustomizations = config.customizations;
    }
    if (config.careerEventId !== undefined) {
      this.activeCareerEventId = config.careerEventId;
    }
    if (config.laps !== undefined) {
      this.customLapCount = config.laps;
    }
    if (config.localPlayerId) {
      this.localPlayerId = config.localPlayerId;
    }
    if (config.localDisplayName) {
      this.localDisplayName = config.localDisplayName;
    }

    if (this.gameState === 'title') {
      const trackChanged = Boolean(config.trackId && this.track.id !== prevTrackId);
      if (trackChanged || this.vehicles.length === 0) {
        this.setupShowcaseOrRace(true);
      } else if (config.vehicleId || config.customizations) {
        const playerSpec = getVehicleSpec(this.selectedVehicleId);
        const playerVehicle = this.vehicles[0];
        if (playerVehicle) {
          playerVehicle.specId = playerSpec.id;
          playerVehicle.customization =
            this.playerCustomizations[playerSpec.id] || getDefaultCustomization(playerSpec);
        }
      }
    }
  }

  public setOverlayHold(held: boolean): void {
    if (this.overlayHoldActive === held) return;
    this.overlayHoldActive = held;
    if (held) {
      this.input.clearAll();
      soundEngine.pauseLoops();
    }
  }

  public startNewRace(): void {
    this.isMultiplayerRace = false;
    this.activeRoomCode = null;
    this.collisionsEnabled = true;
    this.mpRaceStartServerTimestamp = null;
    this.input.clearAll();
    this.gameState = 'playing';
    document.body.dataset.state = 'playing';
    this.setupShowcaseOrRace(false);
    this.broadcastTelemetry(true);
  }

  /**
   * Starts a synchronized online multiplayer race using the authoritative room state.
   */
  public startMultiplayerRace(room: MultiplayerRoomState, localPlayerId: string): void {
    this.isMultiplayerRace = true;
    this.activeRoomCode = room.code;
    this.localPlayerId = localPlayerId;
    this.track = getTrackById(room.settings.trackId);
    this.gameMode = room.settings.gameMode;
    this.customLapCount = room.settings.laps;
    this.aiDifficulty = room.settings.aiDifficulty;
    this.collisionsEnabled = room.settings.collisionsEnabled;
    this.mpRaceStartServerTimestamp = room.raceStartTimestamp;
    this.mpSyncTimer = 0;

    this.input.clearAll();
    this.gameState = 'playing';
    document.body.dataset.state = 'playing';

    this.skidmarks = [];
    this.skidmarkCursor = 0;
    for (const p of this.particles) p.active = false;

    const totalLaps =
      this.gameMode === 'free_drive'
        ? 0
        : this.gameMode === 'sprint_race'
          ? 1
          : room.settings.laps || this.track.defaultLaps;

    const sortedMembers = [...room.members].sort((a, b) => a.gridSlot - b.gridSlot);
    const totalGridCount = Math.max(4, sortedMembers.length + room.settings.aiCount);
    const gridSlots = getStartingGridPositions(this.track, totalGridCount);

    this.vehicles = [];

    for (let i = 0; i < sortedMembers.length; i++) {
      const m = sortedMembers[i];
      const slot = gridSlots[Math.min(i, gridSlots.length - 1)];
      const spec = getVehicleSpec(m.vehicleId);
      const isLocal = m.playerId === localPlayerId;

      const car = createVehicleState({
        id: m.playerId,
        specId: spec.id,
        name: isLocal ? `${m.displayName} (YOU)` : m.displayName,
        isPlayer: isLocal,
        customization: m.customization || getDefaultCustomization(spec),
        x: slot.x,
        y: slot.y,
        heading: slot.heading,
        totalLaps,
        aiSkill: 0.94,
        aiTargetOffset: 0,
        aiPersonality: 'apex_precision',
      });

      if (!isLocal) {
        car.isRemoteHuman = true;
        car.remotePlayerId = m.playerId;
        car.connectionStatus = m.connectionStatus;
        car.netTargetX = slot.x;
        car.netTargetY = slot.y;
        car.netTargetHeading = slot.heading;
        car.netTargetVx = 0;
        car.netTargetVy = 0;
        car.netTargetSpeed = 0;
        car.netTargetSteer = 0;
        car.netTargetDriftAngle = 0;
      }

      this.vehicles.push(car);
    }

    // Add configured AI opponents in remaining grid slots
    const aiCount = Math.max(0, Math.min(3, room.settings.aiCount));
    const aiDriverNames = ['K. TAKAHASHI (AI)', 'M. ROSSI (AI)', 'S. VANCE (AI)'];
    const personalities: AiPersonality[] = ['apex_precision', 'late_braker', 'drift_stylist'];
    const baseSkill =
      this.aiDifficulty === 'elite' ? 0.95 : this.aiDifficulty === 'pro' ? 0.89 : 0.82;

    for (let a = 0; a < aiCount; a++) {
      const slotIdx = sortedMembers.length + a;
      if (slotIdx >= gridSlots.length) break;
      const slot = gridSlots[slotIdx];
      const spec = VEHICLES[(a + 1) % VEHICLES.length];
      this.vehicles.push(
        createVehicleState({
          id: `ai_${a}`,
          specId: spec.id,
          name: aiDriverNames[a % aiDriverNames.length],
          isPlayer: false,
          x: slot.x,
          y: slot.y,
          heading: slot.heading,
          totalLaps,
          aiSkill: baseSkill + a * 0.02,
          aiTargetOffset: (a - 1) * 26,
          aiPersonality: personalities[a % personalities.length],
        })
      );
    }

    const playerCar = this.getPlayerVehicle() || this.vehicles[0];
    this.camera.x = playerCar.x;
    this.camera.y = playerCar.y;
    this.camera.lookAheadX = 0;
    this.camera.lookAheadY = 0;
    this.camera.zoom = 1.12 * this.getViewportZoomScale();
    this.camera.yaw =
      this.camera.mode === 'front_view' ? playerCar.heading + Math.PI * 0.5 : -0.18;

    if (room.raceStartTimestamp) {
      const remainingSec =
        (room.raceStartTimestamp - multiplayerClient.getSynchronizedServerNow()) / 1000;
      this.countdownTimer = Math.max(0, Math.min(3.5, remainingSec));
    } else {
      this.countdownTimer = 3.0;
    }
    this.lastCountdownInt = 4;
    this.raceTimer = 0;
    this.eliminatedCount = 0;
    this.lastEarnedCredits = 0;
    this.lastEarnedStars = 0;
    this.lastChampionshipPoints = 0;
    this.modeTimer =
      this.gameMode === 'checkpoint_challenge'
        ? 15.0
        : this.gameMode === 'elimination_race'
          ? 18.0
          : 0;
    this.physicsAccumulator = 0;
    this.hitstopTimer = 0;
    prewarmTrackPropSprites(this.track.props, this.camera.pitchScale);

    this.broadcastTelemetry(true);
  }

  /**
   * Receives incoming network packets for remote human racers and updates their interpolation targets.
   */
  public applyMultiplayerRacers(racers: RemoteRacerPacket[], localPlayerId: string): void {
    if (!this.isMultiplayerRace) return;

    for (const r of racers) {
      if (r.playerId === localPlayerId) continue;

      let v = this.vehicles.find((car) => car.id === r.playerId);
      if (!v) {
        const spec = getVehicleSpec(r.vehicleId);
        const grid = getStartingGridPositions(this.track, 4)[r.gridSlot % 4];
        v = createVehicleState({
          id: r.playerId,
          specId: spec.id,
          name: r.displayName,
          isPlayer: false,
          customization: r.customization || getDefaultCustomization(spec),
          x: r.telemetry?.x ?? grid.x,
          y: r.telemetry?.y ?? grid.y,
          heading: r.telemetry?.heading ?? grid.heading,
          totalLaps: this.customLapCount || this.track.defaultLaps,
        });
        v.isRemoteHuman = true;
        v.remotePlayerId = r.playerId;
        this.vehicles.push(v);
      }

      v.connectionStatus = r.connectionStatus;
      v.name = r.displayName;
      if (r.customization) {
        v.customization = r.customization;
      }

      if (r.telemetry) {
        const t = r.telemetry;
        const dist = Math.hypot(t.x - v.x, t.y - v.y);
        // If remote car is very far away (e.g., initial spawn or reset), snap smoothly
        if (dist > 450) {
          v.x = t.x;
          v.y = t.y;
          v.heading = t.heading;
        }
        v.netTargetX = t.x;
        v.netTargetY = t.y;
        v.netTargetHeading = t.heading;
        v.netTargetVx = t.vx;
        v.netTargetVy = t.vy;
        v.netTargetSpeed = t.speed;
        v.netTargetSteer = t.steerAngle;
        v.netTargetDriftAngle = t.driftAngle;
        v.drift.isDrifting = t.isDrifting;
        v.drift.totalDriftScore = t.driftScore;
        v.lap = t.lap;
        v.lastCheckpoint = t.checkpointIndex;
        v.totalRaceProgress = t.totalProgress;
        v.finished = t.finished;
        v.finishTime = t.finishTime;
        v.eliminated = t.eliminated;
      }
    }
  }

  public pauseGame(): void {
    if (this.gameState !== 'playing') return;
    // In live online multiplayer, keep physics running or show overlay
    this.gameState = 'paused';
    document.body.dataset.state = 'paused';
    this.input.clearAll();
    soundEngine.pauseLoops();
    this.broadcastTelemetry(true);
  }

  public resumeGame(): void {
    if (this.gameState !== 'paused') return;
    this.gameState = 'playing';
    document.body.dataset.state = 'playing';
    this.input.clearAll();
    this.broadcastTelemetry(true);
  }

  public returnToTitle(): void {
    this.isMultiplayerRace = false;
    this.activeRoomCode = null;
    this.gameState = 'title';
    document.body.dataset.state = 'title';
    this.input.clearAll();
    soundEngine.pauseLoops();
    this.setupShowcaseOrRace(true);
    this.broadcastTelemetry(true);
  }

  public setCameraMode(mode: CameraMode): CameraMode {
    this.camera.mode = normalizeCameraMode(mode);
    const player = this.getPlayerVehicle();
    if (player && this.gameState !== 'title') {
      const vHeading = player.renderHeading ?? player.heading;
      if (this.camera.mode === 'front_view') {
        this.camera.yaw = vHeading + Math.PI * 0.5;
      } else {
        this.camera.yaw = -0.18;
      }
    }
    this.broadcastTelemetry(true);
    return this.camera.mode;
  }

  public toggleCameraMode(): CameraMode {
    const nextMode: CameraMode =
      this.camera.mode === 'mirror_view' ? 'front_view' : 'mirror_view';
    return this.setCameraMode(nextMode);
  }

  public resetPlayerToTrack(): void {
    const player = this.getPlayerVehicle();
    if (!player) return;
    const proj = queryTrackProjection(this.track, player.x, player.y);
    const s = this.track.samples[proj.sampleIndex];
    player.x = s.x;
    player.y = s.y;
    player.prevX = s.x;
    player.prevY = s.y;
    player.renderX = s.x;
    player.renderY = s.y;
    player.vx = 0;
    player.vy = 0;
    player.speed = 0;
    player.absSpeed = 0;
    player.heading = Math.atan2(s.ty, s.tx);
    player.prevHeading = player.heading;
    player.renderHeading = player.heading;
    player.angularVelocity = 0;
    player.drift.isDrifting = false;
    player.drift.currentComboScore = 0;
    this.camera.lookAheadX = 0;
    this.camera.lookAheadY = 0;
  }

  private setupShowcaseOrRace(isTitleShowcase: boolean): void {
    if (isTitleShowcase) {
      this.tourTime = 0;
    }
    this.skidmarks = [];
    this.skidmarkCursor = 0;
    for (const p of this.particles) p.active = false;

    const totalLaps =
      this.gameMode === 'free_drive'
        ? 0
        : this.gameMode === 'sprint_race'
          ? 1
          : this.customLapCount || this.track.defaultLaps;

    const hasOpponents =
      isTitleShowcase ||
      this.gameMode === 'circuit_race' ||
      this.gameMode === 'sprint_race' ||
      this.gameMode === 'elimination_race' ||
      this.gameMode === 'championship' ||
      this.gameMode === 'free_drive';

    const numCars = hasOpponents ? 4 : 1;
    const gridSlots = getStartingGridPositions(this.track, numCars);

    this.vehicles = [];

    const playerSlotIdx =
      hasOpponents && !isTitleShowcase && this.gameMode !== 'free_drive' ? 3 : 0;
    const playerSlot = gridSlots[playerSlotIdx];
    const playerSpec = getVehicleSpec(this.selectedVehicleId);
    const playerCustom =
      this.playerCustomizations[playerSpec.id] || getDefaultCustomization(playerSpec);

    const playerCar = createVehicleState({
      id: this.localPlayerId || 'player',
      specId: playerSpec.id,
      name: `${this.localDisplayName} · ${playerSpec.name}`,
      isPlayer: !isTitleShowcase,
      customization: playerCustom,
      x: playerSlot.x,
      y: playerSlot.y,
      heading: playerSlot.heading,
      totalLaps,
      aiSkill: 0.96,
      aiTargetOffset: -18,
      aiPersonality: 'apex_precision',
    });
    this.vehicles.push(playerCar);

    if (hasOpponents) {
      const otherSpecs = VEHICLES.filter((v) => v.id !== playerSpec.id);
      const aiDriverNames = ['K. TAKAHASHI', 'M. ROSSI', 'S. VANCE'];
      const personalities: AiPersonality[] = [
        'apex_precision',
        'late_braker',
        'drift_stylist',
      ];
      const baseSkill =
        this.aiDifficulty === 'elite'
          ? 0.95
          : this.aiDifficulty === 'pro'
            ? 0.89
            : 0.82;

      let aiIdx = 0;
      for (let slotIdx = 0; slotIdx < numCars; slotIdx++) {
        if (slotIdx === playerSlotIdx) continue;
        const slot = gridSlots[slotIdx];
        const spec = otherSpecs[aiIdx % otherSpecs.length];
        this.vehicles.push(
          createVehicleState({
            id: `ai_${aiIdx}`,
            specId: spec.id,
            name: `${aiDriverNames[aiIdx]} · ${spec.name}`,
            isPlayer: false,
            x: slot.x,
            y: slot.y,
            heading: slot.heading,
            totalLaps,
            aiSkill: baseSkill + aiIdx * 0.03,
            aiTargetOffset: (aiIdx - 1) * 28,
            aiPersonality: personalities[aiIdx % personalities.length],
          })
        );
        aiIdx++;
      }
    }

    this.camera.x = playerCar.x;
    this.camera.y = playerCar.y;
    this.camera.lookAheadX = 0;
    this.camera.lookAheadY = 0;
    this.camera.zoom = (isTitleShowcase ? 1.05 : 1.12) * this.getViewportZoomScale();
    this.camera.yaw =
      this.camera.mode === 'front_view'
        ? playerCar.heading + Math.PI * 0.5
        : -0.18;

    if (isTitleShowcase || this.gameMode === 'free_drive') {
      this.countdownTimer = -1;
      this.lastCountdownInt = 0;
    } else {
      this.countdownTimer = 3.2;
      this.lastCountdownInt = 4;
    }

    this.raceTimer = 0;
    this.eliminatedCount = 0;
    this.lastEarnedCredits = 0;
    this.lastEarnedStars = 0;
    this.lastChampionshipPoints = 0;

    if (this.gameMode === 'checkpoint_challenge') {
      this.modeTimer = 15.0;
    } else if (this.gameMode === 'elimination_race') {
      this.modeTimer = 18.0;
    } else {
      this.modeTimer = 0;
    }

    this.physicsAccumulator = 0;
    this.hitstopTimer = 0;
    if (!isTitleShowcase) {
      prewarmTrackPropSprites(this.track.props, this.camera.pitchScale);
    }
  }

  public getPlayerVehicle(): VehicleState | null {
    return this.vehicles.find((v) => v.isPlayer) || this.vehicles[0] || null;
  }

  private triggerHaptic(durationMs: number): void {
    if (!this.vibrationEnabled) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(durationMs);
      } catch {
        // Ignore on unsupported browsers
      }
    }
  }

  private spawnParticle(config: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    size: number;
    color: string;
    maxLife: number;
  }): void {
    if (this.graphicsQuality === 'performance' && Math.random() < 0.55) return;
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = config.x;
    p.y = config.y;
    p.z = config.z;
    p.vx = config.vx;
    p.vy = config.vy;
    p.vz = config.vz;
    p.size = config.size;
    p.color = config.color;
    p.alpha = 1;
    p.life = 0;
    p.maxLife = config.maxLife;
  }

  private addSkidmark(x1: number, y1: number, x2: number, y2: number, isGrass: boolean): void {
    const sk: Skidmark = { x1, y1, x2, y2, alpha: 0.85, isGrass };
    if (this.skidmarks.length < MAX_SKIDMARKS) {
      this.skidmarks.push(sk);
    } else {
      this.skidmarks[this.skidmarkCursor] = sk;
      this.skidmarkCursor = (this.skidmarkCursor + 1) % MAX_SKIDMARKS;
    }
  }

  public finishSession(): void {
    if (this.gameState === 'gameover') return;
    const player = this.getPlayerVehicle();
    if (player && player.finishTime === null) {
      player.finishTime = this.raceTimer;
    }
    this.gameState = 'gameover';
    document.body.dataset.state = 'gameover';
    soundEngine.pauseLoops();

    const standings = this.computeSortedStandings();
    const playerRow = standings.find((s) => s.isPlayer) || standings[0];
    const isVictory = Boolean(playerRow && playerRow.position <= 2 && !player?.eliminated);
    soundEngine.playRaceFinishFanfare(isVictory);
    soundEngine.setMusicContext({
      trackId: this.track.id,
      gameState: 'gameover',
      isCountdown: false,
      speedRatio: 0.25,
      isFinalLap: false,
    });
    const distanceMeters = Math.round(
      this.track.totalLength * Math.max(1, player?.totalRaceProgress || 1)
    );

    if (this.isMultiplayerRace && player) {
      multiplayerClient
        .reportRaceFinish({
          finishTime: player.finishTime || this.raceTimer,
          bestLapTime: player.bestLapTime,
          driftScore: Math.round(player.drift.totalDriftScore),
          distanceMeters,
        })
        .catch(() => {});
    }

    if (this.onSessionComplete && player) {
      const reward = this.onSessionComplete({
        trackId: this.track.id,
        gameMode: this.gameMode,
        position: playerRow ? playerRow.position : 1,
        bestLapTime: player.bestLapTime,
        driftScore: Math.round(player.drift.totalDriftScore),
        playerEliminated: player.eliminated,
        careerEventId: this.activeCareerEventId,
        distanceMeters,
        isMultiplayer: this.isMultiplayerRace,
      });
      this.lastEarnedCredits = reward.earnedCredits;
      this.lastEarnedStars = reward.earnedStars;
      this.lastChampionshipPoints = reward.championshipPoints;
    }

    this.broadcastTelemetry(true);
  }

  private update(dt: number): void {
    const frameInput = this.input.consumeFrameInput();

    if (frameInput.justPressedMute) {
      soundEngine.toggleMute();
    }
    if (frameInput.justPressedCamera && this.gameState === 'playing') {
      this.toggleCameraMode();
    }
    if (frameInput.justPressedReset && this.gameState === 'playing') {
      this.resetPlayerToTrack();
    }
    if (frameInput.justPressedPause) {
      if (this.gameState === 'playing') {
        this.pauseGame();
        return;
      } else if (this.gameState === 'paused') {
        this.resumeGame();
        return;
      }
    }

    if (
      this.gameState === 'paused' ||
      this.gameState === 'gameover' ||
      (this.gameState === 'playing' && this.overlayHoldActive && !this.isMultiplayerRace)
    ) {
      soundEngine.pauseLoops();
      soundEngine.setMusicContext({
        trackId: this.track.id,
        gameState: this.gameState,
        isCountdown: false,
        speedRatio: 0,
        isFinalLap: false,
      });
      return;
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(0, p.z + p.vz * dt);
      p.alpha = 1 - p.life / p.maxLife;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      const player = this.getPlayerVehicle();
      updateCamera(
        this.camera,
        player,
        this.track,
        dt,
        this.gameState === 'title',
        this.tourTime,
        this.getViewportZoomScale()
      );
      return;
    }

    if (this.gameState === 'title') {
      this.tourTime += dt;
    }

    let canCarsMove = true;
    if (this.gameState === 'playing' && this.countdownTimer >= 0) {
      if (this.isMultiplayerRace && this.mpRaceStartServerTimestamp) {
        this.countdownTimer =
          (this.mpRaceStartServerTimestamp - multiplayerClient.getSynchronizedServerNow()) / 1000;
      } else {
        this.countdownTimer -= dt;
      }

      const currentInt = Math.ceil(this.countdownTimer);
      if (currentInt < this.lastCountdownInt && currentInt >= 0) {
        this.lastCountdownInt = currentInt;
        soundEngine.playCountdownTone(currentInt === 0);
      }
      if (this.countdownTimer > 0) {
        canCarsMove = false;
      } else if (this.countdownTimer <= -0.7) {
        this.countdownTimer = -1;
      }
    }

    if (this.gameState === 'playing' && canCarsMove) {
      this.raceTimer += dt;

      if (this.gameMode === 'checkpoint_challenge') {
        this.modeTimer = Math.max(0, this.modeTimer - dt);
        if (this.modeTimer <= 0) {
          this.finishSession();
          return;
        }
      } else if (this.gameMode === 'elimination_race') {
        this.modeTimer -= dt;
        if (this.modeTimer <= 0) {
          this.modeTimer = 18.0;
          const activeRacers = this.vehicles
            .filter((v) => !v.eliminated)
            .sort((a, b) => b.totalRaceProgress - a.totalRaceProgress);
          if (activeRacers.length > 1) {
            const lastCar = activeRacers[activeRacers.length - 1];
            lastCar.eliminated = true;
            this.eliminatedCount += 1;
            soundEngine.playCollision(0.7);

            const remaining = this.vehicles.filter((v) => !v.eliminated);
            if (lastCar.isPlayer || remaining.length <= 1) {
              this.finishSession();
              return;
            }
          }
        }
      }
    }

    this.physicsAccumulator = Math.min(this.physicsAccumulator + dt, FIXED_DT * 3);
    while (this.physicsAccumulator >= FIXED_DT) {
      this.physicsAccumulator -= FIXED_DT;
      this.stepFixedPhysics(frameInput, canCarsMove, FIXED_DT);
    }

    // Compute sub-frame render interpolation between prev and current physics states
    // so 60Hz fixed physics renders smoothly without beat-frequency stutter on any display rate.
    const alpha = Math.max(0, Math.min(1, this.physicsAccumulator / FIXED_DT));
    for (const v of this.vehicles) {
      if (v.isRemoteHuman) {
        v.renderX = v.x;
        v.renderY = v.y;
        v.renderHeading = v.heading;
      } else {
        const px = v.prevX ?? v.x;
        const py = v.prevY ?? v.y;
        const ph = v.prevHeading ?? v.heading;
        v.renderX = px + (v.x - px) * alpha;
        v.renderY = py + (v.y - py) * alpha;
        v.renderHeading = normalizeAngle(ph + normalizeAngle(v.heading - ph) * alpha);
      }
    }

    const player = this.getPlayerVehicle();
    updateCamera(
      this.camera,
      player,
      this.track,
      dt,
      this.gameState === 'title',
      this.tourTime,
      this.getViewportZoomScale()
    );

    const speedRatio = player ? Math.min(1, player.absSpeed / 780) : 0;
    const isFinalLap = Boolean(
      player &&
        this.gameState === 'playing' &&
        player.totalLaps > 1 &&
        player.lap >= player.totalLaps
    );
    soundEngine.setMusicContext({
      trackId: this.track.id,
      gameState: this.gameState,
      isCountdown: this.gameState === 'playing' && this.countdownTimer > 0,
      speedRatio,
      isFinalLap,
    });

    if (player && this.gameState === 'playing') {
      soundEngine.updateContinuousVehicleAudio(
        player.rpm,
        player.throttleInput,
        player.drift.isDrifting,
        player.drift.driftAngle,
        player.surface,
        true,
        player.gear,
        player.speed,
        player.brakeInput
      );
      soundEngine.updateEnvironmentAmbience(this.track.id, speedRatio, true);

      // 15Hz Real-Time Multiplayer Telemetry Transmission
      if (this.isMultiplayerRace) {
        this.mpSyncTimer += dt;
        if (this.mpSyncTimer >= 0.065) {
          this.mpSyncTimer = 0;
          multiplayerClient.sendRaceTelemetry({
            x: player.x,
            y: player.y,
            heading: player.heading,
            vx: player.vx,
            vy: player.vy,
            speed: player.speed,
            steerAngle: player.steerAngle,
            isDrifting: player.drift.isDrifting,
            driftAngle: player.drift.driftAngle,
            driftScore: Math.round(player.drift.totalDriftScore),
            lap: player.lap,
            checkpointIndex: player.lastCheckpoint,
            totalProgress: player.totalRaceProgress,
            finished: player.finished,
            finishTime: player.finishTime,
            eliminated: player.eliminated,
          });
        }
      }
    } else {
      soundEngine.updateEnvironmentAmbience(
        this.track.id,
        0.15,
        this.gameState === 'title' && !this.overlayHoldActive
      );
    }

    this.telemetryBroadcastTimer += dt;
    if (this.telemetryBroadcastTimer >= 0.25) {
      this.telemetryBroadcastTimer = 0;
      this.broadcastTelemetry(false);
    }
  }

  private interpolateRemoteHumanVehicle(v: VehicleState, dt: number): void {
    const tx = (v.netTargetX ?? v.x) + (v.netTargetVx ?? 0) * 0.04;
    const ty = (v.netTargetY ?? v.y) + (v.netTargetVy ?? 0) * 0.04;
    const blend = Math.min(1, dt * 14);

    v.x += (tx - v.x) * blend;
    v.y += (ty - v.y) * blend;
    v.vx = v.netTargetVx ?? v.vx;
    v.vy = v.netTargetVy ?? v.vy;
    v.speed = v.netTargetSpeed ?? v.speed;
    v.absSpeed = Math.abs(v.speed);

    if (v.netTargetHeading !== undefined) {
      const diff = normalizeAngle(v.netTargetHeading - v.heading);
      v.heading = normalizeAngle(v.heading + diff * Math.min(1, dt * 16));
    }
    if (v.netTargetSteer !== undefined) {
      v.steerAngle += (v.netTargetSteer - v.steerAngle) * blend;
    }
    if (v.netTargetDriftAngle !== undefined) {
      v.drift.driftAngle += (v.netTargetDriftAngle - v.drift.driftAngle) * blend;
    }

    // update target coordinates forward by velocity dead-reckoning between packets
    if (v.netTargetX !== undefined && v.netTargetVx !== undefined) {
      v.netTargetX += v.netTargetVx * dt * 0.65;
    }
    if (v.netTargetY !== undefined && v.netTargetVy !== undefined) {
      v.netTargetY += v.netTargetVy * dt * 0.65;
    }
  }

  private stepFixedPhysics(
    playerInput: ReturnType<InputController['consumeFrameInput']>,
    canCarsMove: boolean,
    dt: number
  ): void {
    for (const v of this.vehicles) {
      const prevX = v.x;
      const prevY = v.y;

      if (v.isRemoteHuman) {
        this.interpolateRemoteHumanVehicle(v, dt);
        continue;
      }

      const controlInput =
        v.isPlayer && this.gameState === 'playing'
          ? playerInput
          : computeOpponentAiInput(v, this.vehicles, this.track, this.aiDifficulty);

      const { events } = stepVehiclePhysics(
        v,
        controlInput,
        this.track,
        dt,
        canCarsMove,
        v.isPlayer ? this.steeringSensitivity : 1.0
      );

      const cosH = Math.cos(v.heading);
      const sinH = Math.sin(v.heading);
      const rearX = v.x - cosH * 22;
      const rearY = v.y - sinH * 22;
      const prevRearX = prevX - cosH * 22;
      const prevRearY = prevY - sinH * 22;
      const wheelTrackHalf = 11;
      const nx = -sinH;
      const ny = cosH;

      const isLeavingMarks =
        (v.drift.isDrifting || (v.brakeInput > 0.5 && v.absSpeed > 180) || v.surface === 'grass') &&
        v.absSpeed > 65;

      if (isLeavingMarks) {
        this.addSkidmark(
          prevRearX - nx * wheelTrackHalf,
          prevRearY - ny * wheelTrackHalf,
          rearX - nx * wheelTrackHalf,
          rearY - ny * wheelTrackHalf,
          v.surface === 'grass'
        );
        this.addSkidmark(
          prevRearX + nx * wheelTrackHalf,
          prevRearY + ny * wheelTrackHalf,
          rearX + nx * wheelTrackHalf,
          rearY + ny * wheelTrackHalf,
          v.surface === 'grass'
        );

        const smokeColor =
          v.surface === 'grass'
            ? '#166534'
            : this.track.isWet
              ? '#7dd3fc'
              : v.drift.comboMultiplier >= 3
                ? '#fde047'
                : '#cbd5e1';
        this.spawnParticle({
          x: rearX + (Math.random() - 0.5) * 16,
          y: rearY + (Math.random() - 0.5) * 16,
          z: 2,
          vx: -v.vx * 0.15 + (Math.random() - 0.5) * 35,
          vy: -v.vy * 0.15 + (Math.random() - 0.5) * 35,
          vz: 18 + Math.random() * 14,
          size: v.drift.isDrifting ? 6 : 4,
          color: smokeColor,
          maxLife: 0.42,
        });
      }

      if (v.isPlayer && this.gameState === 'playing') {
        if (events.collidedBarrier) {
          if (events.impactIntensity > 0.25) {
            addCameraTrauma(this.camera, events.impactIntensity * 0.35);
          }
          soundEngine.playCollision(events.impactIntensity);
          this.triggerHaptic(35);
          for (let s = 0; s < 8; s++) {
            this.spawnParticle({
              x: v.x,
              y: v.y,
              z: 6,
              vx: (Math.random() - 0.5) * 240,
              vy: (Math.random() - 0.5) * 240,
              vz: 30 + Math.random() * 40,
              size: 3,
              color: s % 2 === 0 ? '#facc15' : '#fb923c',
              maxLife: 0.28,
            });
          }
        }

        if (events.passedCheckpoint) {
          soundEngine.playCheckpointOrLap(false);
          if (this.gameMode === 'checkpoint_challenge') {
            this.modeTimer = Math.min(25, this.modeTimer + 7.5);
          }
        }

        if (events.completedLap) {
          soundEngine.playCheckpointOrLap(true);
          if (this.gameMode === 'checkpoint_challenge') {
            this.modeTimer = Math.min(25, this.modeTimer + 9.0);
          }
        }

        if (events.finishedRace) {
          this.finishSession();
        }
      } else if (!v.isPlayer && events.finishedRace && v.finishTime === null) {
        v.finishTime = this.raceTimer;
      }
    }

    if (this.collisionsEnabled) {
      const { playerHitIntensity } = resolveCarToCarCollisions(this.vehicles);
      if (playerHitIntensity > 0.15 && this.gameState === 'playing') {
        addCameraTrauma(this.camera, 0.28 + playerHitIntensity * 0.35);
        soundEngine.playCollision(playerHitIntensity);
        this.triggerHaptic(25);
        if (playerHitIntensity > 0.5) {
          this.hitstopTimer = 0.035;
        }
      }
    }
  }

  private renderWeatherOverlay(w: number, h: number): void {
    if (
      !this.weatherParticlesEnabled ||
      this.graphicsQuality === 'performance' ||
      this.track.weather === 'clear'
    ) {
      return;
    }

    const ctx = this.ctx;
    const t = performance.now() * 0.001;
    ctx.save();

    if (this.track.weather === 'night_rain') {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 42; i++) {
        const rx = ((i * 173 + t * 420) % (w + 100)) - 50;
        const ry = ((i * 239 + t * 880) % (h + 100)) - 50;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 7, ry + 18);
      }
      ctx.stroke();
    } else if (this.track.weather === 'alpine_snow') {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.45)';
      for (let i = 0; i < 36; i++) {
        const sx = (i * 197 + Math.sin(t + i) * 35 + t * 65) % w;
        const sy = (i * 151 + t * 140) % h;
        ctx.fillRect(sx, sy, 3, 3);
      }
    } else if (this.track.weather === 'desert_dust') {
      ctx.fillStyle = 'rgba(253, 224, 71, 0.24)';
      for (let i = 0; i < 32; i++) {
        const dx = (i * 211 + t * 320) % w;
        const dy = (i * 163 + Math.sin(t * 2 + i) * 20) % h;
        ctx.fillRect(dx, dy, 4, 2);
      }
    } else if (this.track.weather === 'forest_breeze') {
      ctx.fillStyle = 'rgba(74, 222, 128, 0.35)';
      for (let i = 0; i < 24; i++) {
        const lx = (i * 223 + t * 110) % w;
        const ly = (i * 181 + t * 95) % h;
        ctx.fillRect(lx, ly, 4, 3);
      }
    }

    ctx.restore();
  }

  /**
   * Renders a live top-center 2.5D Rear-View Mirror onto the 2D Canvas when in `MIRROR VIEW`
   * ('mirror_view') camera mode, showing the track, roadside structures, and trailing vehicles
   * behind the player car.
   */
  private renderRearViewMirror(w: number, h: number): void {
    const player = this.getPlayerVehicle();
    if (!player) return;

    const isNarrow = w < 520;
    const mirrorW = Math.round(Math.max(132, Math.min(236, w * (isNarrow ? 0.42 : 0.27))));
    const mirrorH = Math.round(Math.max(38, Math.min(54, h * 0.095)));
    const mirrorX = Math.round((w - mirrorW) * 0.5);
    const mirrorY = isNarrow ? Math.round(Math.min(62, h * 0.1)) : 8;

    const px = player.renderX ?? player.x;
    const py = player.renderY ?? player.y;
    const vHeading = player.renderHeading ?? player.heading;

    // Rear-facing 2.5D camera looking backward down the circuit behind the player vehicle
    const rearCam: CameraState = {
      x: px - Math.cos(vHeading) * 72,
      y: py - Math.sin(vHeading) * 72,
      yaw: normalizeAngle(vHeading - Math.PI * 0.5),
      zoom: this.camera.zoom * 0.68,
      pitchScale: 0.54,
      shakeTrauma: 0,
      shakeOffsetX: 0,
      shakeOffsetY: 0,
      mode: 'mirror_view',
      lookAheadX: 0,
      lookAheadY: 0,
      viewportZoomScale: this.camera.viewportZoomScale,
    };

    const ctx = this.ctx;
    ctx.save();

    // Outer motorsport mirror housing shadow
    ctx.fillStyle = 'rgba(6, 9, 15, 0.85)';
    ctx.fillRect(mirrorX - 3, mirrorY - 3, mirrorW + 6, mirrorH + 6);

    // Clip to mirror glass interior and horizontally reflect so left/right behind the driver match a real rear-view mirror
    ctx.beginPath();
    ctx.rect(mirrorX, mirrorY, mirrorW, mirrorH);
    ctx.clip();

    ctx.save();
    ctx.translate(mirrorX + mirrorW * 0.5, mirrorY + mirrorH * 0.5);
    ctx.scale(-1, 1);
    ctx.translate(-mirrorW * 0.5, -mirrorH * 0.5);

    renderContinuousTrack(
      ctx,
      this.track,
      rearCam,
      this.skidmarks,
      mirrorW,
      mirrorH,
      false,
      this.tourTime + this.raceTimer
    );

    type MirrorItem =
      | { kind: 'car'; sy: number; sx: number; vehicle: VehicleState }
      | { kind: 'prop'; sy: number; sx: number; prop: TrackDefinition['props'][number] };

    const mirrorItems: MirrorItem[] = [];
    const cullPad = 70;

    for (let i = 0; i < this.track.props.length; i += 2) {
      const prop = this.track.props[i];
      if (Math.abs(prop.x - rearCam.x) > 650 || Math.abs(prop.y - rearCam.y) > 650) continue;
      const { sx, sy } = worldToScreen25D(prop.x, prop.y, rearCam, mirrorW, mirrorH);
      if (sx >= -cullPad && sx <= mirrorW + cullPad && sy >= -cullPad && sy <= mirrorH + cullPad) {
        mirrorItems.push({ kind: 'prop', sx, sy, prop });
      }
    }

    for (const vehicle of this.vehicles) {
      if (vehicle.id === player.id) continue;
      const vx = vehicle.renderX ?? vehicle.x;
      const vy = vehicle.renderY ?? vehicle.y;
      const { sx, sy } = worldToScreen25D(vx, vy, rearCam, mirrorW, mirrorH);
      if (sx >= -cullPad && sx <= mirrorW + cullPad && sy >= -cullPad && sy <= mirrorH + cullPad) {
        mirrorItems.push({ kind: 'car', sx, sy, vehicle });
      }
    }

    mirrorItems.sort((a, b) => a.sy - b.sy);

    for (const item of mirrorItems) {
      if (item.kind === 'prop') {
        renderSpriteStackedProp(
          ctx,
          item.prop,
          item.sx,
          item.sy,
          rearCam.yaw,
          rearCam.pitchScale,
          rearCam.zoom
        );
      } else {
        const spec = getVehicleSpec(item.vehicle.specId);
        renderSpriteStackedVehicle(
          ctx,
          item.vehicle,
          spec,
          item.sx,
          item.sy,
          rearCam.yaw,
          rearCam.pitchScale,
          rearCam.zoom,
          this.track.isNight && this.graphicsQuality !== 'performance'
        );
      }
    }

    ctx.restore();

    // Subtle top mirror glass glare strip
    ctx.fillStyle = 'rgba(248, 250, 252, 0.08)';
    ctx.fillRect(mirrorX, mirrorY, mirrorW, 6);

    ctx.restore();

    // Crisp pixel-art bezel & REAR MIRROR caption
    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(mirrorX - 0.5, mirrorY - 0.5, mirrorW + 1, mirrorH + 1);

    ctx.fillStyle = 'rgba(9, 13, 22, 0.88)';
    ctx.fillRect(mirrorX + mirrorW * 0.5 - 36, mirrorY + mirrorH - 11, 72, 11);
    ctx.fillStyle = '#bae6fd';
    ctx.font = '700 8px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('REAR MIRROR', mirrorX + mirrorW * 0.5, mirrorY + mirrorH - 3);
    ctx.restore();
  }

  private render(): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w === 0 || h === 0) return;

    const activeTimeSec = this.tourTime + this.raceTimer;
    const isFrontViewGameplay =
      this.gameState !== 'title' && this.camera.mode === 'front_view';

    renderContinuousTrack(
      this.ctx,
      this.track,
      this.camera,
      this.skidmarks,
      w,
      h,
      this.gameMode === 'checkpoint_challenge',
      activeTimeSec
    );

    if (this.graphicsQuality !== 'performance') {
      renderParallaxAtmosphereLayer(this.ctx, this.track, this.camera, w, h, activeTimeSec);
    }

    type RenderItem =
      | { kind: 'car'; sy: number; sx: number; vehicle: VehicleState }
      | { kind: 'prop'; sy: number; sx: number; prop: TrackDefinition['props'][number] }
      | { kind: 'particle'; sy: number; sx: number; particle: Particle };

    const drawList: RenderItem[] = [];
    const margin = 180;

    for (const prop of this.track.props) {
      const { sx, sy } = worldToScreen25D(prop.x, prop.y, this.camera, w, h);
      if (sx >= -margin && sx <= w + margin && sy >= -margin && sy <= h + margin) {
        drawList.push({ kind: 'prop', sx, sy, prop });
      }
    }

    for (const vehicle of this.vehicles) {
      if (isFrontViewGameplay && vehicle.isPlayer) {
        // In FRONT VIEW, the player's front hood & fenders are anchored at the bottom-center of the frame
        continue;
      }
      const vx = vehicle.renderX ?? vehicle.x;
      const vy = vehicle.renderY ?? vehicle.y;
      const { sx, sy } = worldToScreen25D(vx, vy, this.camera, w, h);
      drawList.push({ kind: 'car', sx, sy, vehicle });
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const { sx, sy } = worldToScreen25D(p.x, p.y, this.camera, w, h);
      drawList.push({ kind: 'particle', sx, sy, particle: p });
    }

    drawList.sort((a, b) => a.sy - b.sy);

    for (const item of drawList) {
      if (item.kind === 'prop') {
        renderSpriteStackedProp(
          this.ctx,
          item.prop,
          item.sx,
          item.sy,
          this.camera.yaw,
          this.camera.pitchScale,
          this.camera.zoom
        );
      } else if (item.kind === 'car') {
        const spec = getVehicleSpec(item.vehicle.specId);
        renderSpriteStackedVehicle(
          this.ctx,
          item.vehicle,
          spec,
          item.sx,
          item.sy,
          this.camera.yaw,
          this.camera.pitchScale,
          this.camera.zoom,
          this.track.isNight && this.graphicsQuality !== 'performance'
        );

        if (this.gameState === 'playing' && (!item.vehicle.isPlayer || this.isMultiplayerRace)) {
          this.ctx.save();
          this.ctx.font = '700 10px "JetBrains Mono", monospace';
          this.ctx.textAlign = 'center';
          const isRemote = Boolean(item.vehicle.isRemoteHuman);
          const label = item.vehicle.eliminated
            ? 'OUT'
            : item.vehicle.isPlayer
              ? 'YOU'
              : isRemote
                ? item.vehicle.name.slice(0, 12)
                : item.vehicle.name.split(' ')[1] || 'AI';

          const badgeW = Math.max(48, label.length * 6.5 + 12);
          this.ctx.fillStyle = item.vehicle.eliminated
            ? 'rgba(127, 29, 29, 0.88)'
            : isRemote
              ? 'rgba(3, 105, 161, 0.92)'
              : item.vehicle.isPlayer
                ? 'rgba(220, 38, 38, 0.92)'
                : 'rgba(9, 13, 22, 0.82)';
          this.ctx.fillRect(
            item.sx - badgeW * 0.5,
            item.sy - 46 * this.camera.zoom,
            badgeW,
            14
          );
          this.ctx.fillStyle = '#f8fafc';
          this.ctx.fillText(label, item.sx, item.sy - 36 * this.camera.zoom);
          this.ctx.restore();
        }
      } else if (item.kind === 'particle') {
        const p = item.particle;
        this.ctx.save();
        this.ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
        this.ctx.fillStyle = p.color;
        const size = p.size * this.camera.zoom;
        this.ctx.fillRect(
          item.sx - size * 0.5,
          item.sy - p.z * this.camera.zoom - size * 0.5,
          size,
          size
        );
        this.ctx.restore();
      }
    }

    if (isFrontViewGameplay) {
      const player = this.getPlayerVehicle();
      if (player) {
        const spec = getVehicleSpec(player.specId);
        renderFrontViewVehicleHood(
          this.ctx,
          player,
          spec,
          w * 0.5,
          h * 0.86,
          this.camera.zoom,
          this.track.isNight && this.graphicsQuality !== 'performance'
        );
      }
    }

    this.renderWeatherOverlay(w, h);

    if (this.gameState !== 'title' && this.camera.mode === 'mirror_view') {
      this.renderRearViewMirror(w, h);
    }
  }

  private computeSortedStandings() {
    const champTable = [25, 18, 15, 12];
    const sorted = [...this.vehicles].sort((a, b) => {
      if (a.eliminated !== b.eliminated) {
        return a.eliminated ? 1 : -1;
      }
      if (this.gameMode === 'drift_challenge') {
        return b.drift.totalDriftScore - a.drift.totalDriftScore;
      }
      if (a.finished && b.finished) {
        return (a.finishTime ?? 9999) - (b.finishTime ?? 9999);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalRaceProgress - a.totalRaceProgress;
    });

    return sorted.map((v, idx) => ({
      id: v.id,
      name: v.name,
      isPlayer: v.isPlayer,
      position: idx + 1,
      lap: v.lap,
      totalProgress: v.totalRaceProgress,
      finishTime: v.finishTime,
      driftScore: Math.round(v.drift.totalDriftScore),
      eliminated: v.eliminated,
      championshipPts: v.eliminated ? 0 : champTable[idx] ?? 10,
    }));
  }

  public broadcastTelemetry(force = false): void {
    const player = this.getPlayerVehicle();
    if (!player && !force) return;

    const standings = this.computeSortedStandings();
    const p = player || this.vehicles[0];
    const playerStanding = standings.find((s) => s.isPlayer) || standings[0];

    const proj = queryTrackProjection(this.track, p.x, p.y);
    const tangentAngle = Math.atan2(proj.tangent.y, proj.tangent.x);
    const angleDiff = Math.abs(normalizeAngle(p.heading - tangentAngle));
    const wrongWay = p.speed > 60 && angleDiff > Math.PI * 0.65;

    const countdownDisplay =
      this.countdownTimer > 0
        ? Math.ceil(this.countdownTimer)
        : this.countdownTimer > -0.7 && this.countdownTimer !== -1
          ? 0
          : -1;

    this.onTelemetryUpdate({
      gameState: this.gameState,
      gameMode: this.gameMode,
      cameraMode: this.camera.mode,
      trackId: this.track.id,
      trackName: this.track.name,
      activeCareerEventId: this.activeCareerEventId,
      countdown: countdownDisplay,
      raceTimer: this.raceTimer,
      modeTimer: this.modeTimer,
      eliminatedCount: this.eliminatedCount,
      checkpointsCleared: p.checkpointsClearedTotal,
      speedKmh: Math.round(Math.abs(p.speed) * 0.3),
      gear: p.gear,
      rpm: p.rpm,
      lap: p.lap,
      totalLaps: p.totalLaps,
      position: playerStanding ? playerStanding.position : 1,
      totalCars: this.vehicles.length,
      currentLapTime: p.currentLapTime,
      bestLapTime: p.bestLapTime,
      driftScore: Math.round(p.drift.totalDriftScore),
      driftCombo: Math.round(p.drift.currentComboScore),
      driftMultiplier: p.drift.comboMultiplier,
      isDrifting: p.drift.isDrifting,
      surface: p.surface,
      wrongWay,
      finished: p.finished,
      playerEliminated: p.eliminated,
      earnedCredits: this.lastEarnedCredits,
      earnedStars: this.lastEarnedStars,
      championshipPoints: this.lastChampionshipPoints,
      standings,
    });
  }
}
