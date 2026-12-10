import { normalizeCameraMode } from './cameraSystem';
import { TRACKS } from './trackSystem';
import {
  CareerEvent,
  CareerSeries,
  GameMode,
  PlayerProfile,
  VehicleCustomization,
} from './types';
import { getDefaultCustomization, VEHICLES } from './vehicles';

const STORAGE_KEY = 'apex_stack_gp_profile_v2';

export const GAME_MODE_META: Record<
  GameMode,
  { label: string; shortLabel: string; summary: string; rules: string }
> = {
  circuit_race: {
    label: 'Standard Circuit Race',
    shortLabel: 'Circuit Race',
    summary: 'Multi-lap grid race against 3 competitive AI opponents.',
    rules: 'Battle from the starting grid across 3 laps to take the checkered flag first.',
  },
  time_trial: {
    label: 'Time Trial',
    shortLabel: 'Time Trial',
    summary: 'Solo hot-lap challenge against Gold, Silver, and Bronze target lap times.',
    rules: 'Set your fastest clean lap split with an open circuit and zero traffic.',
  },
  drift_challenge: {
    label: 'Drift Challenge',
    shortLabel: 'Drift Challenge',
    summary: 'Chain high-angle oversteer slides and build up to 5x combo multipliers.',
    rules: 'Initiate slides with Handbrake (Space), hold angle, and bank maximum drift points.',
  },
  sprint_race: {
    label: 'Sprint Race',
    shortLabel: 'Sprint Race',
    summary: 'Single-lap all-out dash from the starting grid to the finish line.',
    rules: '1 intense lap with zero margin for error—overtake the pack before the final corner.',
  },
  checkpoint_challenge: {
    label: 'Checkpoint Challenge',
    shortLabel: 'Checkpoint',
    summary: 'Race against a ticking countdown clock; every checkpoint gate adds bonus seconds.',
    rules: 'Reach each illuminated cyan checkpoint gate before the countdown timer hits 00:00.',
  },
  elimination_race: {
    label: 'Elimination Race',
    shortLabel: 'Elimination',
    summary: 'Every 18 seconds the last-place driver is eliminated until one survivor wins.',
    rules: 'Stay out of last place when the elimination timer expires each round.',
  },
  championship: {
    label: 'Championship Event',
    shortLabel: 'Championship',
    summary: 'FIA points-scored Grand Prix (25 · 18 · 15 · 12 PTS) against top AI rivals.',
    rules: 'Earn championship standings points and podium bonuses.',
  },
  free_drive: {
    label: 'Free Drive',
    shortLabel: 'Free Drive',
    summary: 'Unrestricted open circuit practice session to test lines, physics, and apexes.',
    rules: 'Drive freely at your own pace with no countdown or lap limit.',
  },
};

export const CAREER_SERIES: CareerSeries[] = [
  {
    id: 'series_1_beginner',
    tier: 1,
    title: '01. Beginner Series',
    subtitle: 'Rookie Cup · Coastal & Woodland Foundations',
    description:
      'Master smooth apex lines, throttle control, and braking zones on flowing coastal and forest circuits.',
    requiredStars: 0,
    badgeColor: '#22c55e',
    events: [
      {
        id: 'ev_1_1',
        seriesId: 'series_1_beginner',
        title: 'Pacific Sunrise Sprint',
        trackId: 'coastline_drive',
        gameMode: 'sprint_race',
        laps: 1,
        aiDifficulty: 'rookie',
        targetObjective: 'Finish P1–P3 in a 1-Lap Coastal Sprint',
        rewardCredits: 450,
        rewardXp: 200,
      },
      {
        id: 'ev_1_2',
        seriesId: 'series_1_beginner',
        title: 'Blackwood Forest Circuit',
        trackId: 'forest_circuit',
        gameMode: 'circuit_race',
        laps: 2,
        aiDifficulty: 'rookie',
        targetObjective: 'Finish P1–P3 across 2 Woodland Laps',
        rewardCredits: 600,
        rewardXp: 300,
      },
      {
        id: 'ev_1_3',
        seriesId: 'series_1_beginner',
        title: 'Amalfi Hot-Lap Trial',
        trackId: 'coastline_drive',
        gameMode: 'time_trial',
        laps: 2,
        aiDifficulty: 'rookie',
        targetObjective: 'Complete a clean Time Trial run under 00:52.0',
        rewardCredits: 750,
        rewardXp: 350,
        unlocksVehicleId: 'baja_raider',
      },
    ],
  },
  {
    id: 'series_2_street',
    tier: 2,
    title: '02. Street Racing Series',
    subtitle: 'Midnight Urban & Canyon Showdown',
    description:
      'Take on rain-slicked neon highways and high-speed desert canyon straights under timer and traffic pressure.',
    requiredStars: 2,
    badgeColor: '#06b6d4',
    events: [
      {
        id: 'ev_2_1',
        seriesId: 'series_2_street',
        title: 'Shinjuku Neon Dash',
        trackId: 'neon_metropolis',
        gameMode: 'circuit_race',
        laps: 2,
        aiDifficulty: 'rookie',
        targetObjective: 'Finish P1–P3 on wet nighttime asphalt',
        rewardCredits: 800,
        rewardXp: 400,
      },
      {
        id: 'ev_2_2',
        seriesId: 'series_2_street',
        title: 'Red Rock Gate Rush',
        trackId: 'desert_run',
        gameMode: 'checkpoint_challenge',
        laps: 2,
        aiDifficulty: 'pro',
        targetObjective: 'Clear 8+ Checkpoint Gates before time expires',
        rewardCredits: 950,
        rewardXp: 450,
      },
      {
        id: 'ev_2_3',
        seriesId: 'series_2_street',
        title: 'Metropolis Tunnel Elimination',
        trackId: 'neon_metropolis',
        gameMode: 'elimination_race',
        laps: 3,
        aiDifficulty: 'pro',
        targetObjective: 'Survive all elimination rounds to the podium',
        rewardCredits: 1100,
        rewardXp: 550,
        unlocksVehicleId: 'monza_gt',
      },
    ],
  },
  {
    id: 'series_3_technical',
    tier: 3,
    title: '03. Technical Circuit Series',
    subtitle: 'Precision Cornering & Industrial Chicanes',
    description:
      'Navigate narrow steel foundry corridors and high-altitude mountain switchbacks where braking precision wins.',
    requiredStars: 5,
    badgeColor: '#f59e0b',
    events: [
      {
        id: 'ev_3_1',
        seriesId: 'series_3_technical',
        title: 'Sector 7 Container Sprint',
        trackId: 'industrial_district',
        gameMode: 'sprint_race',
        laps: 2,
        aiDifficulty: 'pro',
        targetObjective: 'Conquer the 90° container chicanes in P1–P3',
        rewardCredits: 1150,
        rewardXp: 550,
      },
      {
        id: 'ev_3_2',
        seriesId: 'series_3_technical',
        title: 'Mount Akina Time Attack',
        trackId: 'alpine_pass',
        gameMode: 'time_trial',
        laps: 2,
        aiDifficulty: 'pro',
        targetObjective: 'Post a fast mountain touge lap time',
        rewardCredits: 1300,
        rewardXp: 650,
      },
      {
        id: 'ev_3_3',
        seriesId: 'series_3_technical',
        title: 'Foundry Knockout Battle',
        trackId: 'industrial_district',
        gameMode: 'elimination_race',
        laps: 3,
        aiDifficulty: 'pro',
        targetObjective: 'Outlast 3 pro rivals in Elimination mode',
        rewardCredits: 1500,
        rewardXp: 750,
        unlocksVehicleId: 'nebula_cyber',
      },
    ],
  },
  {
    id: 'series_4_drift',
    tier: 4,
    title: '04. Drift Championship',
    subtitle: 'Sideways Mastery & 5x Combo Chains',
    description:
      'Link sweeping oversteer slides across midnight shipping docks and mountain hairpins for high-multiplier drift scores.',
    requiredStars: 8,
    badgeColor: '#f97316',
    events: [
      {
        id: 'ev_4_1',
        seriesId: 'series_4_drift',
        title: 'Pier 9 Midnight Slide',
        trackId: 'night_drift_docks',
        gameMode: 'drift_challenge',
        laps: 2,
        aiDifficulty: 'pro',
        targetObjective: 'Score 3,000+ Drift Points at Yokohama Docks',
        rewardCredits: 1400,
        rewardXp: 700,
      },
      {
        id: 'ev_4_2',
        seriesId: 'series_4_drift',
        title: 'Alpine Hairpin Drift Attack',
        trackId: 'alpine_pass',
        gameMode: 'drift_challenge',
        laps: 2,
        aiDifficulty: 'pro',
        targetObjective: 'Chain switchback hairpins for 4,000+ Drift Points',
        rewardCredits: 1650,
        rewardXp: 800,
      },
      {
        id: 'ev_4_3',
        seriesId: 'series_4_drift',
        title: 'Metropolis Rain Drift Final',
        trackId: 'neon_metropolis',
        gameMode: 'drift_challenge',
        laps: 3,
        aiDifficulty: 'elite',
        targetObjective: 'Dominate the wet neon highway drift rankings',
        rewardCredits: 1900,
        rewardXp: 950,
      },
    ],
  },
  {
    id: 'series_5_pro',
    tier: 5,
    title: '05. Professional Racing Series',
    subtitle: 'Grand Prix Stadium & Canyon Endurance',
    description:
      'Full-speed motorsport competition on FIA-grade Grand Prix tarmac against disciplined racing-line opponents.',
    requiredStars: 11,
    badgeColor: '#ef4444',
    events: [
      {
        id: 'ev_5_1',
        seriesId: 'series_5_pro',
        title: 'Suzuka Arena GP',
        trackId: 'grand_prix_circuit',
        gameMode: 'circuit_race',
        laps: 3,
        aiDifficulty: 'pro',
        targetObjective: 'Win podium honors at the Grand Prix Arena',
        rewardCredits: 1800,
        rewardXp: 900,
      },
      {
        id: 'ev_5_2',
        seriesId: 'series_5_pro',
        title: 'Mojave High-Speed GP',
        trackId: 'desert_run',
        gameMode: 'championship',
        laps: 3,
        aiDifficulty: 'elite',
        targetObjective: 'Earn 18+ Championship Points on Desert Run',
        rewardCredits: 2100,
        rewardXp: 1050,
      },
      {
        id: 'ev_5_3',
        seriesId: 'series_5_pro',
        title: 'Pro Series Grand Final',
        trackId: 'grand_prix_circuit',
        gameMode: 'championship',
        laps: 3,
        aiDifficulty: 'elite',
        targetObjective: 'Capture the Pro Series Championship Trophy',
        rewardCredits: 2500,
        rewardXp: 1200,
        unlocksVehicleId: 'valkyrie_gp',
      },
    ],
  },
  {
    id: 'series_6_elite',
    tier: 6,
    title: '06. Elite Championship',
    subtitle: 'Apex World Masters · Ultimate 2.5D Crown',
    description:
      'The pinnacle of 2.5D sprite-stacked motorsport across Neon Metropolis, Alpine Pass, and the Grand Prix Circuit.',
    requiredStars: 14,
    badgeColor: '#eab308',
    events: [
      {
        id: 'ev_6_1',
        seriesId: 'series_6_elite',
        title: 'Round 1: Neon Cyber GP',
        trackId: 'neon_metropolis',
        gameMode: 'championship',
        laps: 3,
        aiDifficulty: 'elite',
        targetObjective: 'Defeat Elite AI in the Midnight City Opener',
        rewardCredits: 2600,
        rewardXp: 1300,
      },
      {
        id: 'ev_6_2',
        seriesId: 'series_6_elite',
        title: 'Round 2: Alpine Summit Masters',
        trackId: 'alpine_pass',
        gameMode: 'championship',
        laps: 3,
        aiDifficulty: 'elite',
        targetObjective: 'Conquer Mount Akina against Elite AI',
        rewardCredits: 2900,
        rewardXp: 1500,
      },
      {
        id: 'ev_6_3',
        seriesId: 'series_6_elite',
        title: 'Round 3: World GP Finale',
        trackId: 'grand_prix_circuit',
        gameMode: 'championship',
        laps: 4,
        aiDifficulty: 'elite',
        targetObjective: 'Win the 4-Lap World Championship Finale',
        rewardCredits: 4000,
        rewardXp: 2000,
      },
    ],
  },
];

export const AVATAR_PRESETS: { id: string; label: string; bg: string; accent: string; icon: string }[] = [
  { id: 'helmet_red', label: 'Corsa Helmet', bg: '#dc2626', accent: '#fef08a', icon: 'R' },
  { id: 'helmet_cyan', label: 'Cyber Visor', bg: '#0284c7', accent: '#22d3ee', icon: 'C' },
  { id: 'helmet_gold', label: 'Apex Champion', bg: '#ca8a04', accent: '#fef08a', icon: 'A' },
  { id: 'helmet_emerald', label: 'Touge Legend', bg: '#059669', accent: '#6ee7b7', icon: 'T' },
  { id: 'helmet_violet', label: 'Midnight Drift', bg: '#4f46e5', accent: '#f43f5e', icon: 'M' },
  { id: 'helmet_stealth', label: 'Carbon Pro', bg: '#334155', accent: '#f97316', icon: 'X' },
];

export const DEFAULT_CONTROL_SETTINGS = {
  controlSize: 'standard' as const,
  controlOpacity: 0.86,
  controlLayout: 'standard' as const,
  controlOffsetY: 'low' as const,
  steeringSensitivity: 1.0,
  vibrationEnabled: true,
};

export function createDefaultPlayerProfile(): PlayerProfile {
  const defaultCustomizations: Record<string, VehicleCustomization> = {};
  for (const v of VEHICLES) {
    defaultCustomizations[v.id] = getDefaultCustomization(v);
  }

  const randomSuffix = Math.floor(1000 + Math.random() * 9000);

  return {
    identity: {
      playerId: `plr_local_${randomSuffix}`,
      displayName: 'Apex Driver',
      username: `racer_${randomSuffix}`,
      avatarId: 'helmet_red',
      isRegistered: false,
      isGuest: true,
      authToken: null,
    },
    stats: {
      totalRaces: 0,
      wins: 0,
      podiums: 0,
      multiplayerRaces: 0,
      multiplayerWins: 0,
      totalDistanceMeters: 0,
    },
    credits: 1500,
    xp: 0,
    level: 1,
    unlockedVehicles: ['apex_86', 'kyoto_rx', 'baja_raider', 'monza_gt'],
    unlockedTracks: TRACKS.map((t) => t.id),
    completedEvents: {},
    trackRecords: {},
    customizations: defaultCustomizations,
    settings: {
      aiDifficulty: 'pro',
      weatherParticles: true,
      cameraMode: 'mirror_view',
      graphicsQuality: 'high',
      ...DEFAULT_CONTROL_SETTINGS,
      tutorialCompleted: false,
      masterVolume: 0.8,
      musicVolume: 0.7,
      vehicleVolume: 0.85,
      ambientVolume: 0.65,
      audioMuted: false,
    },
  };
}

export function loadPlayerProfile(): PlayerProfile {
  const fallback = createDefaultPlayerProfile();
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const mergedSettings = {
      ...fallback.settings,
      ...(parsed.settings || {}),
    };
    mergedSettings.cameraMode = normalizeCameraMode(mergedSettings.cameraMode);
    return {
      ...fallback,
      ...parsed,
      identity: {
        ...fallback.identity,
        ...(parsed.identity || {}),
      },
      stats: {
        ...fallback.stats,
        ...(parsed.stats || {}),
      },
      unlockedTracks: TRACKS.map((t) => t.id),
      customizations: {
        ...fallback.customizations,
        ...(parsed.customizations || {}),
      },
      settings: mergedSettings,
    };
  } catch {
    return fallback;
  }
}

export function savePlayerProfile(profile: PlayerProfile): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function getTotalCareerStars(profile: PlayerProfile): number {
  return Object.values(profile.completedEvents).reduce((sum, item) => sum + item.stars, 0);
}

export function getCareerEventById(eventId: string | null): CareerEvent | null {
  if (!eventId) return null;
  for (const series of CAREER_SERIES) {
    const found = series.events.find((e) => e.id === eventId);
    if (found) return found;
  }
  return null;
}

/**
 * Computes stars (1..3), credits, XP, and Championship points earned from a completed session
 * and updates the player profile.
 */
export function evaluateAndRecordSession(
  profile: PlayerProfile,
  params: {
    trackId: string;
    gameMode: GameMode;
    position: number;
    bestLapTime: number | null;
    driftScore: number;
    playerEliminated: boolean;
    careerEventId: string | null;
    distanceMeters?: number;
    isMultiplayer?: boolean;
  }
): {
  updatedProfile: PlayerProfile;
  earnedCredits: number;
  earnedStars: number;
  championshipPoints: number;
  newlyUnlockedVehicleId: string | null;
} {
  const next: PlayerProfile = {
    ...profile,
    identity: { ...profile.identity },
    stats: { ...profile.stats },
    unlockedVehicles: [...profile.unlockedVehicles],
    completedEvents: { ...profile.completedEvents },
    trackRecords: { ...profile.trackRecords },
  };

  // Update career & lifetime statistics
  next.stats.totalRaces += 1;
  if (!params.playerEliminated && params.position === 1) {
    next.stats.wins += 1;
  }
  if (!params.playerEliminated && params.position <= 3) {
    next.stats.podiums += 1;
  }
  if (params.isMultiplayer) {
    next.stats.multiplayerRaces += 1;
    if (!params.playerEliminated && params.position === 1) {
      next.stats.multiplayerWins += 1;
    }
  }
  next.stats.totalDistanceMeters += Math.round(params.distanceMeters ?? 4200);

  // Update per-track records
  const prevRec = next.trackRecords[params.trackId] || { bestLap: null, bestDrift: 0 };
  const updatedBestLap =
    params.bestLapTime !== null &&
    (prevRec.bestLap === null || params.bestLapTime < prevRec.bestLap)
      ? params.bestLapTime
      : prevRec.bestLap;
  const updatedBestDrift = Math.max(prevRec.bestDrift, params.driftScore);
  next.trackRecords[params.trackId] = {
    bestLap: updatedBestLap,
    bestDrift: updatedBestDrift,
  };

  // Compute stars (3 = 1st/Gold, 2 = 2nd/Silver, 1 = 3rd/Bronze, 0 = 4th/Eliminated)
  let stars = 0;
  if (!params.playerEliminated) {
    if (params.position === 1) stars = 3;
    else if (params.position === 2) stars = 2;
    else if (params.position === 3) stars = 1;
  }

  if (params.gameMode === 'drift_challenge') {
    if (params.driftScore >= 4000) stars = 3;
    else if (params.driftScore >= 2200) stars = Math.max(stars, 2);
    else if (params.driftScore >= 1000) stars = Math.max(stars, 1);
  }

  const champTable = [25, 18, 15, 12];
  const championshipPoints = params.playerEliminated
    ? 0
    : champTable[Math.min(3, Math.max(0, params.position - 1))];

  const careerEv = getCareerEventById(params.careerEventId);
  const baseCredits = careerEv ? careerEv.rewardCredits : 500;
  const baseXp = careerEv ? careerEv.rewardXp : 250;

  const multiplier = stars === 3 ? 1.0 : stars === 2 ? 0.75 : stars === 1 ? 0.55 : 0.25;
  const earnedCredits = Math.round(baseCredits * multiplier + params.driftScore * 0.08);
  const earnedXp = Math.round(baseXp * multiplier);

  next.credits += earnedCredits;
  next.xp += earnedXp;
  next.level = Math.max(1, Math.floor(next.xp / 800) + 1);

  let newlyUnlockedVehicleId: string | null = null;

  if (careerEv && stars >= 1) {
    const existingEv = next.completedEvents[careerEv.id];
    next.completedEvents[careerEv.id] = {
      stars: Math.max(existingEv?.stars ?? 0, stars),
      bestPosition: Math.min(existingEv?.bestPosition ?? 99, params.position),
      bestScore: Math.max(existingEv?.bestScore ?? 0, params.driftScore),
    };

    if (
      careerEv.unlocksVehicleId &&
      !next.unlockedVehicles.includes(careerEv.unlocksVehicleId)
    ) {
      next.unlockedVehicles.push(careerEv.unlocksVehicleId);
      newlyUnlockedVehicleId = careerEv.unlocksVehicleId;
    }
  }

  savePlayerProfile(next);

  return {
    updatedProfile: next,
    earnedCredits,
    earnedStars: stars,
    championshipPoints,
    newlyUnlockedVehicleId,
  };
}
