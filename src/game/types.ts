export type GameState = 'title' | 'playing' | 'paused' | 'gameover';

export type GameMode =
  | 'circuit_race'
  | 'time_trial'
  | 'drift_challenge'
  | 'sprint_race'
  | 'checkpoint_challenge'
  | 'elimination_race'
  | 'championship'
  | 'free_drive';

export type CameraMode = 'mirror_view' | 'front_view';

export type WeatherEffect = 'clear' | 'night_rain' | 'alpine_snow' | 'desert_dust' | 'forest_breeze';

export type AiDifficulty = 'rookie' | 'pro' | 'elite';

export type AiPersonality = 'apex_precision' | 'late_braker' | 'drift_stylist' | 'defensive_blocker';

export interface Vec2 {
  x: number;
  y: number;
}

export interface VehicleStats {
  topSpeed: number;      // Max forward speed in world units/s (converted to km/h for HUD)
  acceleration: number;  // Engine thrust force
  handling: number;      // Steering authority & turn response
  driftControl: number;  // Lateral stability & counter-steer control while drifting
  braking: number;       // Braking deceleration force
}

export type LiveryStyle = 'classic_stripe' | 'twin_rally' | 'two_tone' | 'apex_pro';

export interface VehicleCustomization {
  paintPrimary: string;
  paintSecondary: string;
  rimColor: string;
  livery: LiveryStyle;
  aeroLevel: number; // 0 = stock, 1 = street wing, 2 = GT pro wing
}

export interface VehicleSpec {
  id: string;
  name: string;
  category: string;
  tagline: string;
  unlockCost: number;
  requiredCareerTier: number;
  stats: VehicleStats;
  palette: {
    bodyPrimary: string;
    bodySecondary: string;
    bodyDark: string;
    accent: string;
    window: string;
    windowHighlight: string;
    tire: string;
    rim: string;
    headlight: string;
    taillight: string;
    interior: string;
  };
  /**
   * 16 horizontal 2D pixel slices (z = 0..15 from shadow/ground up to roof).
   */
  slices: string[][][];
}

export interface DriftState {
  isDrifting: boolean;
  driftAngle: number;
  currentComboScore: number;
  comboMultiplier: number;
  comboDuration: number;
  totalDriftScore: number;
  graceTimer: number;
}

export interface VehicleState {
  id: string;
  specId: string;
  name: string;
  isPlayer: boolean;
  customization?: VehicleCustomization;
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  angularVelocity: number;
  steerInput: number;
  steerAngle: number;
  throttleInput: number;
  brakeInput: number;
  handbrakeInput: boolean;
  speed: number;
  absSpeed: number;
  gear: number;
  rpm: number;
  surface: 'asphalt' | 'kerb' | 'grass';
  drift: DriftState;
  // Race progression
  lap: number;
  totalLaps: number;
  lastCheckpoint: number;
  checkpointsClearedTotal: number;
  trackProgress: number;
  totalRaceProgress: number;
  lapTimes: number[];
  currentLapTime: number;
  bestLapTime: number | null;
  finished: boolean;
  finishTime: number | null;
  eliminated: boolean;
  hitFlashTimer: number;
  // AI specific
  aiTargetOffset: number;
  aiSkill: number;
  aiPersonality: AiPersonality;
  // Remote Multiplayer Human fields
  isRemoteHuman?: boolean;
  remotePlayerId?: string;
  connectionStatus?: 'connected' | 'reconnecting' | 'disconnected';
  netTargetX?: number;
  netTargetY?: number;
  netTargetHeading?: number;
  netTargetVx?: number;
  netTargetVy?: number;
  netTargetSpeed?: number;
  netTargetSteer?: number;
  netTargetDriftAngle?: number;
  // Sub-frame render interpolation fields
  prevX?: number;
  prevY?: number;
  prevHeading?: number;
  renderX?: number;
  renderY?: number;
  renderHeading?: number;
}

export interface TrackSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  curvature: number;
  distance: number;
  width: number;
  hasLeftKerb: boolean;
  hasRightKerb: boolean;
  isTunnel?: boolean;
  isBridge?: boolean;
}

export type PropType =
  | 'pine_tree'
  | 'snow_pine'
  | 'oak_tree'
  | 'palm_tree'
  | 'cactus_saguaro'
  | 'tire_stack'
  | 'grandstand'
  | 'pit_building'
  | 'control_tower'
  | 'neon_tower'
  | 'street_light'
  | 'alpine_rock'
  | 'sandstone_mesa'
  | 'shipping_container'
  | 'factory_warehouse'
  | 'harbor_crane'
  | 'beach_cabana'
  | 'wooden_fence'
  | 'apex_cone'
  | 'ad_billboard'
  | 'chevron_sign'
  | 'spectator_stand'
  | 'floodlight_tower'
  | 'wind_turbine';

export interface SceneryProp {
  id: string;
  type: PropType;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  variant?: number;
}

export interface EnvironmentZone {
  type: 'water' | 'sand_beach' | 'city_plaza' | 'canyon_rock' | 'dock_apron';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}

export interface TrackDefinition {
  id: string;
  mapNumber: string;
  name: string;
  location: string;
  biome: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Expert';
  description: string;
  characteristics: string[];
  requiredCareerTier: number;
  defaultLaps: number;
  roadWidth: number;
  barrierMargin: number;
  weather: WeatherEffect;
  isNight: boolean;
  isWet: boolean;
  targetTimeGold: number;
  targetDriftGold: number;
  theme: {
    grassPrimary: string;
    grassSecondary: string;
    asphaltPrimary: string;
    asphaltSecondary: string;
    kerbRed: string;
    kerbWhite: string;
    barrierPrimary: string;
    barrierSecondary: string;
    ambientTint: string;
    accentGlow: string;
  };
  controlPoints: Vec2[];
  samples: TrackSample[];
  totalLength: number;
  checkpoints: { sampleIndex: number; x: number; y: number; tx: number; ty: number; width: number }[];
  props: SceneryProp[];
  zones: EnvironmentZone[];
}

export interface TrackProjection {
  sampleIndex: number;
  closestPoint: Vec2;
  tangent: Vec2;
  normal: Vec2;
  signedLateralDist: number;
  absLateralDist: number;
  normalizedProgress: number;
  roadHalfWidth: number;
  barrierHalfWidth: number;
  surface: 'asphalt' | 'kerb' | 'grass';
  isCollidingBarrier: boolean;
}

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  justPressedPause: boolean;
  justPressedReset: boolean;
  justPressedCamera: boolean;
  justPressedMute: boolean;
}

export interface CameraState {
  x: number;
  y: number;
  yaw: number;
  zoom: number;
  pitchScale: number;
  shakeTrauma: number;
  shakeOffsetX: number;
  shakeOffsetY: number;
  mode: CameraMode;
  lookAheadX?: number;
  lookAheadY?: number;
  viewportZoomScale?: number;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

export interface Skidmark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
  isGrass: boolean;
}

export interface CareerEvent {
  id: string;
  seriesId: string;
  title: string;
  trackId: string;
  gameMode: GameMode;
  laps: number;
  aiDifficulty: AiDifficulty;
  targetObjective: string;
  rewardCredits: number;
  rewardXp: number;
  unlocksVehicleId?: string;
  unlocksTrackId?: string;
}

export interface CareerSeries {
  id: string;
  tier: number;
  title: string;
  subtitle: string;
  description: string;
  requiredStars: number;
  badgeColor: string;
  events: CareerEvent[];
}

export type GraphicsQuality = 'performance' | 'balanced' | 'high';
export type TouchControlSize = 'compact' | 'standard' | 'large';
export type TouchControlLayout = 'standard' | 'left_handed' | 'arcade';
export type TouchControlOffsetY = 'low' | 'mid' | 'high';

export interface PlayerIdentity {
  playerId: string;
  displayName: string;
  username: string;
  avatarId: string;
  isRegistered: boolean;
  isGuest: boolean;
  authToken: string | null;
}

export interface PlayerCareerStats {
  totalRaces: number;
  wins: number;
  podiums: number;
  multiplayerRaces: number;
  multiplayerWins: number;
  totalDistanceMeters: number;
}

export interface PlayerProfile {
  identity: PlayerIdentity;
  stats: PlayerCareerStats;
  credits: number;
  xp: number;
  level: number;
  unlockedVehicles: string[];
  unlockedTracks: string[];
  completedEvents: Record<string, { stars: number; bestPosition: number; bestScore: number }>;
  trackRecords: Record<string, { bestLap: number | null; bestDrift: number }>;
  customizations: Record<string, VehicleCustomization>;
  settings: {
    aiDifficulty: AiDifficulty;
    weatherParticles: boolean;
    cameraMode: CameraMode;
    graphicsQuality: GraphicsQuality;
    controlSize: TouchControlSize;
    controlOpacity: number;
    controlLayout: TouchControlLayout;
    controlOffsetY: TouchControlOffsetY;
    steeringSensitivity: number;
    vibrationEnabled: boolean;
    tutorialCompleted: boolean;
    masterVolume: number;
    musicVolume: number;
    vehicleVolume: number;
    ambientVolume: number;
    audioMuted: boolean;
  };
}

export interface RaceTelemetry {
  gameState: GameState;
  gameMode: GameMode;
  cameraMode: CameraMode;
  trackId: string;
  trackName: string;
  activeCareerEventId: string | null;
  countdown: number;
  raceTimer: number;
  modeTimer: number; // Used for Checkpoint Challenge countdown or Elimination timer
  eliminatedCount: number;
  checkpointsCleared: number;
  speedKmh: number;
  gear: number;
  rpm: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalCars: number;
  currentLapTime: number;
  bestLapTime: number | null;
  driftScore: number;
  driftCombo: number;
  driftMultiplier: number;
  isDrifting: boolean;
  surface: 'asphalt' | 'kerb' | 'grass';
  wrongWay: boolean;
  finished: boolean;
  playerEliminated: boolean;
  earnedCredits: number;
  earnedStars: number;
  championshipPoints: number;
  standings: {
    id: string;
    name: string;
    isPlayer: boolean;
    position: number;
    lap: number;
    totalProgress: number;
    finishTime: number | null;
    driftScore: number;
    eliminated: boolean;
    championshipPts: number;
  }[];
}
