import {
  EnvironmentZone,
  PropType,
  SceneryProp,
  TrackDefinition,
  TrackProjection,
  TrackSample,
  Vec2,
  WeatherEffect,
} from './types';

function catmullRomPoint(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

function buildSplineSamples(
  controlPoints: Vec2[],
  roadHalfWidth: number,
  tunnelRanges: [number, number][] = [],
  bridgeRanges: [number, number][] = [],
  targetSpacing = 14
): { samples: TrackSample[]; totalLength: number } {
  const n = controlPoints.length;
  const rawPoints: Vec2[] = [];
  const subDivisions = 40;

  for (let i = 0; i < n; i++) {
    const p0 = controlPoints[(i - 1 + n) % n];
    const p1 = controlPoints[i];
    const p2 = controlPoints[(i + 1) % n];
    const p3 = controlPoints[(i + 2) % n];
    for (let s = 0; s < subDivisions; s++) {
      rawPoints.push(catmullRomPoint(p0, p1, p2, p3, s / subDivisions));
    }
  }

  const cumDist: number[] = [0];
  let totalRawLen = 0;
  for (let i = 1; i < rawPoints.length; i++) {
    const dx = rawPoints[i].x - rawPoints[i - 1].x;
    const dy = rawPoints[i].y - rawPoints[i - 1].y;
    totalRawLen += Math.hypot(dx, dy);
    cumDist.push(totalRawLen);
  }
  const closeDx = rawPoints[0].x - rawPoints[rawPoints.length - 1].x;
  const closeDy = rawPoints[0].y - rawPoints[rawPoints.length - 1].y;
  totalRawLen += Math.hypot(closeDx, closeDy);

  const numSamples = Math.max(240, Math.round(totalRawLen / targetSpacing));
  const stepDist = totalRawLen / numSamples;
  const resampled: Vec2[] = [];

  let rawIdx = 0;
  for (let i = 0; i < numSamples; i++) {
    const targetD = i * stepDist;
    while (rawIdx < cumDist.length - 1 && cumDist[rawIdx + 1] < targetD) {
      rawIdx++;
    }
    const pA = rawPoints[rawIdx];
    const pB = rawPoints[(rawIdx + 1) % rawPoints.length];
    const dA = cumDist[rawIdx];
    const dB = rawIdx + 1 < cumDist.length ? cumDist[rawIdx + 1] : totalRawLen;
    const segLen = Math.max(0.0001, dB - dA);
    const ratio = Math.max(0, Math.min(1, (targetD - dA) / segLen));
    resampled.push({
      x: pA.x + (pB.x - pA.x) * ratio,
      y: pA.y + (pB.y - pA.y) * ratio,
    });
  }

  const samples: TrackSample[] = [];
  for (let i = 0; i < numSamples; i++) {
    const prev = resampled[(i - 1 + numSamples) % numSamples];
    const curr = resampled[i];
    const next = resampled[(i + 1) % numSamples];

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.max(0.0001, Math.hypot(dx, dy));
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const cross = v1x * v2y - v1y * v2x;
    const curvature = cross / Math.pow(stepDist, 2);

    const hasLeftKerb = curvature < -0.0003 || Math.abs(curvature) > 0.0007;
    const hasRightKerb = curvature > 0.0003 || Math.abs(curvature) > 0.0007;

    const frac = i / numSamples;
    const isTunnel = tunnelRanges.some(([a, b]) => frac >= a && frac <= b);
    const isBridge = bridgeRanges.some(([a, b]) => frac >= a && frac <= b);

    samples.push({
      x: curr.x,
      y: curr.y,
      tx,
      ty,
      nx,
      ny,
      curvature,
      distance: i * stepDist,
      width: roadHalfWidth,
      hasLeftKerb,
      hasRightKerb,
      isTunnel,
      isBridge,
    });
  }

  return { samples, totalLength: totalRawLen };
}

interface BiomePropRule {
  straightProps: PropType[];
  cornerInnerProps: PropType[];
  parklandProps: PropType[];
  densityStep: number;
}

function generateBiomeProps(
  samples: TrackSample[],
  roadHalfWidth: number,
  barrierMargin: number,
  rule: BiomePropRule,
  seedOffset = 1
): SceneryProp[] {
  const props: SceneryProp[] = [];
  const n = samples.length;
  const minClearance = roadHalfWidth + barrierMargin + 22;

  function isTooCloseToTrack(px: number, py: number, requiredClearance: number): boolean {
    for (let i = 0; i < n; i += 3) {
      const s = samples[i];
      const distSq = (s.x - px) * (s.x - px) + (s.y - py) * (s.y - py);
      if (distSq < requiredClearance * requiredClearance) return true;
    }
    return false;
  }

  function isTooCloseToExistingProp(px: number, py: number, minSpacing: number): boolean {
    const minSq = minSpacing * minSpacing;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const dx = p.x - px;
      const dy = p.y - py;
      if (dx * dx + dy * dy < minSq) return true;
    }
    return false;
  }

  // 1. Place major structures along the start/finish straight and mid-track straights
  const straightIndices = [
    4,
    11,
    18,
    26,
    Math.floor(n * 0.25),
    Math.floor(n * 0.45),
    Math.floor(n * 0.5),
    Math.floor(n * 0.72),
    n - 10,
    n - 20,
  ];
  straightIndices.forEach((idx, i) => {
    const s = samples[(idx + n) % n];
    const side = i % 2 === 0 ? 1 : -1;
    const offset = roadHalfWidth + barrierMargin + 76;
    const px = s.x + s.nx * side * offset;
    const py = s.y + s.ny * side * offset;
    const type = rule.straightProps[i % rule.straightProps.length];
    if (
      !isTooCloseToTrack(px, py, roadHalfWidth + barrierMargin + 38) &&
      !isTooCloseToExistingProp(px, py, 64)
    ) {
      props.push({
        id: `struct_${i}`,
        type,
        x: px,
        y: py,
        rotation: Math.atan2(s.ty, s.tx) + (side > 0 ? Math.PI : 0),
        scale: 1.15,
        variant: i % 3,
      });
    }
  });

  // 2. Place corner roadside props (chevron signs, tire stacks, street lights, wooden fences, apex cones)
  for (let i = 0; i < n; i += 4) {
    const s = samples[i];
    const absCurv = Math.abs(s.curvature);
    if (absCurv > 0.0005 || i % 16 === 0) {
      const outerSide = s.curvature > 0 ? -1 : 1;
      const offset = roadHalfWidth + barrierMargin + 12;
      const px = s.x + s.nx * outerSide * offset;
      const py = s.y + s.ny * outerSide * offset;
      const cornerStep = Math.floor(i / 4);
      const type =
        absCurv > 0.00035 && cornerStep % 3 === 0
          ? 'chevron_sign'
          : rule.cornerInnerProps[(cornerStep + seedOffset) % rule.cornerInnerProps.length];
      if (
        !isTooCloseToTrack(px, py, roadHalfWidth + 16) &&
        !isTooCloseToExistingProp(px, py, 34)
      ) {
        props.push({
          id: `corner_${i}`,
          type,
          x: px,
          y: py,
          rotation: Math.atan2(s.ty, s.tx) + (outerSide > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
          scale: 1.0,
          variant: i % 3,
        });
      }
    }
  }

  // 3. Place rich biome environmental scenery throughout surrounding terrain (midground + outer background ring)
  for (let i = 0; i < n; i += rule.densityStep) {
    const s = samples[i];
    const stepIdx = Math.floor(i / rule.densityStep);
    const pseudoRand = Math.abs(Math.sin(i * 12.9898 + seedOffset * 78.233));
    const side = stepIdx % 2 === 0 ? 1 : -1;
    const dist = minClearance + 48 + pseudoRand * 175;
    const px = s.x + s.nx * side * dist;
    const py = s.y + s.ny * side * dist;

    if (
      !isTooCloseToTrack(px, py, minClearance + 18) &&
      !isTooCloseToExistingProp(px, py, 76)
    ) {
      const type = rule.parklandProps[(stepIdx + seedOffset) % rule.parklandProps.length];
      props.push({
        id: `scenery_${i}`,
        type,
        x: px,
        y: py,
        rotation: pseudoRand * Math.PI * 2,
        scale: 0.92 + (pseudoRand % 0.38),
        variant: stepIdx % 4,
      });
    }

    // Secondary outer-ring landmark layer for layered 2.5D depth
    if (stepIdx % 2 === 0) {
      const farSide = -side;
      const farDist = minClearance + 170 + pseudoRand * 165;
      const fx = s.x + s.nx * farSide * farDist;
      const fy = s.y + s.ny * farSide * farDist;
      if (
        !isTooCloseToTrack(fx, fy, minClearance + 55) &&
        !isTooCloseToExistingProp(fx, fy, 88)
      ) {
        const farType = rule.parklandProps[(stepIdx + seedOffset + 1) % rule.parklandProps.length];
        props.push({
          id: `far_scenery_${i}`,
          type: farType,
          x: fx,
          y: fy,
          rotation: ((pseudoRand * 3.7) % 1) * Math.PI * 2,
          scale: 1.08 + (pseudoRand % 0.32),
          variant: (stepIdx + 1) % 4,
        });
      }
    }
  }

  return props;
}

function createTrackDefinition(config: {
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
  theme: TrackDefinition['theme'];
  controlPoints: Vec2[];
  tunnelRanges?: [number, number][];
  bridgeRanges?: [number, number][];
  zones?: EnvironmentZone[];
  propRule: BiomePropRule;
  seed: number;
}): TrackDefinition {
  const { samples, totalLength } = buildSplineSamples(
    config.controlPoints,
    config.roadWidth,
    config.tunnelRanges || [],
    config.bridgeRanges || [],
    14
  );

  const numCheckpoints = 6;
  const checkpoints = [];
  for (let c = 0; c < numCheckpoints; c++) {
    const sampleIndex = Math.floor((c / numCheckpoints) * samples.length);
    const s = samples[sampleIndex];
    checkpoints.push({
      sampleIndex,
      x: s.x,
      y: s.y,
      tx: s.tx,
      ty: s.ty,
      width: config.roadWidth * 2.4,
    });
  }

  const props = generateBiomeProps(
    samples,
    config.roadWidth,
    config.barrierMargin,
    config.propRule,
    config.seed
  );

  return {
    id: config.id,
    mapNumber: config.mapNumber,
    name: config.name,
    location: config.location,
    biome: config.biome,
    difficulty: config.difficulty,
    description: config.description,
    characteristics: config.characteristics,
    requiredCareerTier: config.requiredCareerTier,
    defaultLaps: config.defaultLaps,
    roadWidth: config.roadWidth,
    barrierMargin: config.barrierMargin,
    weather: config.weather,
    isNight: config.isNight,
    isWet: config.isWet,
    targetTimeGold: config.targetTimeGold,
    targetDriftGold: config.targetDriftGold,
    theme: config.theme,
    controlPoints: config.controlPoints,
    samples,
    totalLength,
    checkpoints,
    props,
    zones: config.zones || [],
  };
}

export const TRACKS: TrackDefinition[] = [
  // MAP 01 — NEON METROPOLIS
  createTrackDefinition({
    id: 'neon_metropolis',
    mapNumber: 'MAP 01',
    name: 'Neon Metropolis',
    location: 'Neo-Shinjuku · Midnight Highway',
    biome: 'Futuristic Night City',
    difficulty: 'Intermediate',
    description:
      'Rain-slicked midnight avenues framed by illuminated neon skyscrapers, glowing billboards, high-speed tunnel portals, and tight urban chicanes.',
    characteristics: ['Wet Asphalt Reflections', 'Subterranean Tunnel', '90° City Intersections'],
    requiredCareerTier: 1,
    defaultLaps: 3,
    roadWidth: 114,
    barrierMargin: 40,
    weather: 'night_rain',
    isNight: true,
    isWet: true,
    targetTimeGold: 46,
    targetDriftGold: 4500,
    theme: {
      grassPrimary: '#0b101e',
      grassSecondary: '#11182d',
      asphaltPrimary: '#182032',
      asphaltSecondary: '#0f1624',
      kerbRed: '#06b6d4',
      kerbWhite: '#f43f5e',
      barrierPrimary: '#0ea5e9',
      barrierSecondary: '#1e293b',
      ambientTint: '#060a14',
      accentGlow: '#22d3ee',
    },
    seed: 101,
    tunnelRanges: [[0.32, 0.44]],
    bridgeRanges: [[0.68, 0.78]],
    zones: [
      { type: 'city_plaza', x: -120, y: 550, width: 1200, height: 700 },
      { type: 'city_plaza', x: 350, y: 1150, width: 950, height: 600 },
    ],
    propRule: {
      straightProps: ['neon_tower', 'ad_billboard', 'control_tower', 'floodlight_tower'],
      cornerInnerProps: ['street_light', 'chevron_sign', 'tire_stack', 'floodlight_tower'],
      parklandProps: ['neon_tower', 'ad_billboard', 'street_light', 'spectator_stand'],
      densityStep: 6,
    },
    controlPoints: [
      { x: -420, y: 0 },
      { x: 520, y: 0 },
      { x: 980, y: 80 },
      { x: 1020, y: 560 },
      { x: 480, y: 640 },
      { x: 460, y: 1120 },
      { x: 960, y: 1260 },
      { x: 880, y: 1720 },
      { x: -180, y: 1720 },
      { x: -680, y: 1420 },
      { x: -420, y: 940 },
      { x: -940, y: 680 },
      { x: -920, y: 140 },
    ],
  }),

  // MAP 02 — ALPINE PASS
  createTrackDefinition({
    id: 'alpine_pass',
    mapNumber: 'MAP 02',
    name: 'Alpine Pass',
    location: 'Mount Akina · High Altitude Touge',
    biome: 'Snowy Mountain Pass',
    difficulty: 'Expert',
    description:
      'Consecutive mountain hairpins, narrow cliffside guardrails, snow-dusted pine forests, ridge wind turbines, and a steep downhill switchback sector.',
    characteristics: ['Consecutive Hairpins', 'Downhill Touge Sector', 'Cold Alpine Grip'],
    requiredCareerTier: 1,
    defaultLaps: 3,
    roadWidth: 104,
    barrierMargin: 36,
    weather: 'alpine_snow',
    isNight: false,
    isWet: false,
    targetTimeGold: 48,
    targetDriftGold: 6200,
    theme: {
      grassPrimary: '#1e3a3a',
      grassSecondary: '#162c2e',
      asphaltPrimary: '#262f3f',
      asphaltSecondary: '#1d2432',
      kerbRed: '#ea580c',
      kerbWhite: '#f1f5f9',
      barrierPrimary: '#cbd5e1',
      barrierSecondary: '#475569',
      ambientTint: '#0f172a',
      accentGlow: '#38bdf8',
    },
    seed: 202,
    bridgeRanges: [[0.52, 0.60]],
    propRule: {
      straightProps: ['snow_pine', 'alpine_rock', 'pit_building', 'wind_turbine'],
      cornerInnerProps: ['chevron_sign', 'alpine_rock', 'tire_stack', 'apex_cone'],
      parklandProps: ['snow_pine', 'pine_tree', 'alpine_rock', 'wind_turbine'],
      densityStep: 5,
    },
    controlPoints: [
      { x: -320, y: 0 },
      { x: 400, y: 0 },
      { x: 920, y: 240 },
      { x: 500, y: 620 },
      { x: 1040, y: 960 },
      { x: 460, y: 1320 },
      { x: 920, y: 1680 },
      { x: 160, y: 1840 },
      { x: -580, y: 1540 },
      { x: -240, y: 1100 },
      { x: -860, y: 820 },
      { x: -740, y: 240 },
    ],
  }),

  // MAP 03 — COASTLINE DRIVE
  createTrackDefinition({
    id: 'coastline_drive',
    mapNumber: 'MAP 03',
    name: 'Coastline Drive',
    location: 'Amalfi & Pacific Highway · Ocean Loop',
    biome: 'Sunny Coastal Highway',
    difficulty: 'Beginner',
    description:
      'Sun-drenched oceanfront highway with golden beaches, swaying palm trees, an over-water causeway bridge, and high-speed coastal sweepers.',
    characteristics: ['High-Speed Sweeping Bends', 'Ocean Causeway Bridge', 'Wide Coastal Road'],
    requiredCareerTier: 1,
    defaultLaps: 3,
    roadWidth: 122,
    barrierMargin: 44,
    weather: 'clear',
    isNight: false,
    isWet: false,
    targetTimeGold: 42,
    targetDriftGold: 3800,
    theme: {
      grassPrimary: '#247843',
      grassSecondary: '#1c6336',
      asphaltPrimary: '#2d3748',
      asphaltSecondary: '#222b38',
      kerbRed: '#0284c7',
      kerbWhite: '#f8fafc',
      barrierPrimary: '#f8fafc',
      barrierSecondary: '#0284c7',
      ambientTint: '#0c4a6e',
      accentGlow: '#38bdf8',
    },
    seed: 303,
    bridgeRanges: [[0.22, 0.36]],
    zones: [
      { type: 'water', x: 550, y: -150, width: 1150, height: 1550 },
      { type: 'sand_beach', x: 350, y: -50, width: 320, height: 1400 },
    ],
    propRule: {
      straightProps: ['beach_cabana', 'palm_tree', 'spectator_stand', 'ad_billboard'],
      cornerInnerProps: ['palm_tree', 'chevron_sign', 'tire_stack', 'street_light'],
      parklandProps: ['palm_tree', 'beach_cabana', 'wind_turbine', 'alpine_rock'],
      densityStep: 6,
    },
    controlPoints: [
      { x: -450, y: 0 },
      { x: 480, y: 0 },
      { x: 1020, y: 280 },
      { x: 1120, y: 880 },
      { x: 760, y: 1420 },
      { x: 120, y: 1580 },
      { x: -480, y: 1320 },
      { x: -940, y: 920 },
      { x: -880, y: 260 },
    ],
  }),

  // MAP 04 — DESERT RUN
  createTrackDefinition({
    id: 'desert_run',
    mapNumber: 'MAP 04',
    name: 'Desert Run',
    location: 'Red Rock Canyon · Mojave Circuit',
    biome: 'Arid Canyon & Sand Dunes',
    difficulty: 'Intermediate',
    description:
      'Blistering desert straights cutting through towering red sandstone mesas, saguaro cactus flats, desert wind turbines, and technical canyon hairpins.',
    characteristics: ['Top-Speed Canyon Straights', 'Heavy Braking Zones', 'Blowing Desert Dust'],
    requiredCareerTier: 2,
    defaultLaps: 3,
    roadWidth: 116,
    barrierMargin: 44,
    weather: 'desert_dust',
    isNight: false,
    isWet: false,
    targetTimeGold: 44,
    targetDriftGold: 4200,
    theme: {
      grassPrimary: '#b4692e',
      grassSecondary: '#965321',
      asphaltPrimary: '#2c2827',
      asphaltSecondary: '#211d1c',
      kerbRed: '#d97706',
      kerbWhite: '#fef3c7',
      barrierPrimary: '#f59e0b',
      barrierSecondary: '#78350f',
      ambientTint: '#451a03',
      accentGlow: '#fbbf24',
    },
    seed: 404,
    zones: [
      { type: 'canyon_rock', x: -850, y: 400, width: 650, height: 950 },
      { type: 'canyon_rock', x: 450, y: 700, width: 700, height: 800 },
    ],
    propRule: {
      straightProps: ['sandstone_mesa', 'pit_building', 'ad_billboard', 'wind_turbine'],
      cornerInnerProps: ['chevron_sign', 'wooden_fence', 'apex_cone', 'tire_stack'],
      parklandProps: ['cactus_saguaro', 'sandstone_mesa', 'wind_turbine', 'cactus_saguaro'],
      densityStep: 6,
    },
    controlPoints: [
      { x: -500, y: 0 },
      { x: 640, y: 0 },
      { x: 1140, y: 180 },
      { x: 1080, y: 680 },
      { x: 420, y: 840 },
      { x: 960, y: 1280 },
      { x: 620, y: 1680 },
      { x: -380, y: 1640 },
      { x: -960, y: 1240 },
      { x: -640, y: 740 },
      { x: -1020, y: 280 },
    ],
  }),

  // MAP 05 — INDUSTRIAL DISTRICT
  createTrackDefinition({
    id: 'industrial_district',
    mapNumber: 'MAP 05',
    name: 'Industrial District',
    location: 'Sector 7 · Foundry & Container Yard',
    biome: 'Heavy Industrial Complex',
    difficulty: 'Expert',
    description:
      'Tight technical passages between stacked shipping containers, steel foundry warehouses, overhead cranes, floodlight towers, and sharp drift chicanes.',
    characteristics: ['Narrow Container Chicanes', '90° Technical Turns', 'Steel Barrier Corridors'],
    requiredCareerTier: 2,
    defaultLaps: 3,
    roadWidth: 106,
    barrierMargin: 36,
    weather: 'clear',
    isNight: false,
    isWet: false,
    targetTimeGold: 47,
    targetDriftGold: 5200,
    theme: {
      grassPrimary: '#333b48',
      grassSecondary: '#272e38',
      asphaltPrimary: '#1f242d',
      asphaltSecondary: '#171b22',
      kerbRed: '#eab308',
      kerbWhite: '#1e293b',
      barrierPrimary: '#facc15',
      barrierSecondary: '#1e293b',
      ambientTint: '#111827',
      accentGlow: '#f59e0b',
    },
    seed: 505,
    zones: [{ type: 'dock_apron', x: -600, y: 200, width: 1400, height: 1200 }],
    propRule: {
      straightProps: ['factory_warehouse', 'shipping_container', 'harbor_crane', 'floodlight_tower'],
      cornerInnerProps: ['chevron_sign', 'apex_cone', 'tire_stack', 'shipping_container'],
      parklandProps: ['shipping_container', 'factory_warehouse', 'harbor_crane', 'floodlight_tower'],
      densityStep: 6,
    },
    controlPoints: [
      { x: -380, y: 0 },
      { x: 460, y: 0 },
      { x: 880, y: 160 },
      { x: 860, y: 580 },
      { x: 320, y: 580 },
      { x: 320, y: 1040 },
      { x: 920, y: 1080 },
      { x: 900, y: 1560 },
      { x: -120, y: 1580 },
      { x: -460, y: 1180 },
      { x: -900, y: 1180 },
      { x: -920, y: 560 },
      { x: -480, y: 420 },
      { x: -860, y: 140 },
    ],
  }),

  // MAP 06 — FOREST CIRCUIT
  createTrackDefinition({
    id: 'forest_circuit',
    mapNumber: 'MAP 06',
    name: 'Forest Circuit',
    location: 'Blackwood Reserve · Woodland Ring',
    biome: 'Dense Natural Forest',
    difficulty: 'Beginner',
    description:
      'High-speed woodland straights shaded by tall oak and pine canopies, split-rail timber fences, a wooden creek bridge, and flowing S-bends.',
    characteristics: ['Fast Woodland Straights', 'Rhythmic S-Curves', 'Timber Creek Bridge'],
    requiredCareerTier: 1,
    defaultLaps: 3,
    roadWidth: 112,
    barrierMargin: 40,
    weather: 'forest_breeze',
    isNight: false,
    isWet: false,
    targetTimeGold: 43,
    targetDriftGold: 4000,
    theme: {
      grassPrimary: '#185429',
      grassSecondary: '#12421f',
      asphaltPrimary: '#28303d',
      asphaltSecondary: '#1f2630',
      kerbRed: '#16a34a',
      kerbWhite: '#f8fafc',
      barrierPrimary: '#92400e',
      barrierSecondary: '#78350f',
      ambientTint: '#052e16',
      accentGlow: '#4ade80',
    },
    seed: 606,
    bridgeRanges: [[0.46, 0.54]],
    zones: [{ type: 'water', x: -150, y: 1200, width: 320, height: 650 }],
    propRule: {
      straightProps: ['oak_tree', 'pine_tree', 'spectator_stand', 'wooden_fence'],
      cornerInnerProps: ['wooden_fence', 'chevron_sign', 'alpine_rock', 'tire_stack'],
      parklandProps: ['pine_tree', 'oak_tree', 'pine_tree', 'alpine_rock'],
      densityStep: 4,
    },
    controlPoints: [
      { x: -380, y: 0 },
      { x: 460, y: 0 },
      { x: 960, y: 220 },
      { x: 760, y: 680 },
      { x: 1020, y: 1140 },
      { x: 520, y: 1520 },
      { x: -120, y: 1460 },
      { x: -640, y: 1580 },
      { x: -960, y: 1120 },
      { x: -620, y: 660 },
      { x: -920, y: 240 },
    ],
  }),

  // MAP 07 — GRAND PRIX CIRCUIT
  createTrackDefinition({
    id: 'grand_prix_circuit',
    mapNumber: 'MAP 07',
    name: 'Grand Prix Circuit',
    location: 'Suzuka & Monza Arena · Championship Venue',
    biome: 'Professional Motorsport Stadium',
    difficulty: 'Intermediate',
    description:
      'World-championship racing venue featuring full spectator grandstands, race control tower, sponsorship billboards, pit lane buildings, fast Esses, and a technical hairpin.',
    characteristics: ['FIA Pit Lane & Grandstands', 'High-Speed Esses', 'Championship Hairpin'],
    requiredCareerTier: 3,
    defaultLaps: 3,
    roadWidth: 116,
    barrierMargin: 44,
    weather: 'clear',
    isNight: false,
    isWet: false,
    targetTimeGold: 45,
    targetDriftGold: 4600,
    theme: {
      grassPrimary: '#1f6b34',
      grassSecondary: '#19582a',
      asphaltPrimary: '#27303f',
      asphaltSecondary: '#1e2633',
      kerbRed: '#dc2626',
      kerbWhite: '#f8fafc',
      barrierPrimary: '#dc2626',
      barrierSecondary: '#f8fafc',
      ambientTint: '#0f172a',
      accentGlow: '#ef4444',
    },
    seed: 707,
    propRule: {
      straightProps: ['grandstand', 'control_tower', 'pit_building', 'ad_billboard'],
      cornerInnerProps: ['chevron_sign', 'tire_stack', 'apex_cone', 'floodlight_tower'],
      parklandProps: ['grandstand', 'spectator_stand', 'ad_billboard', 'pine_tree'],
      densityStep: 5,
    },
    controlPoints: [
      { x: -350, y: 0 },
      { x: 420, y: 0 },
      { x: 880, y: 120 },
      { x: 1020, y: 520 },
      { x: 660, y: 820 },
      { x: 960, y: 1160 },
      { x: 580, y: 1520 },
      { x: -120, y: 1380 },
      { x: -560, y: 1620 },
      { x: -860, y: 1340 },
      { x: -480, y: 980 },
      { x: -940, y: 620 },
      { x: -820, y: 160 },
    ],
  }),

  // MAP 08 — NIGHT DRIFT DOCKS
  createTrackDefinition({
    id: 'night_drift_docks',
    mapNumber: 'MAP 08',
    name: 'Night Drift Docks',
    location: 'Yokohama Pier 9 · Midnight Container Terminal',
    biome: 'Underground Night Dockyard',
    difficulty: 'Expert',
    description:
      'Neon-lit midnight shipping terminal with wet reflective dockyard asphalt, towering harbour cranes, stadium floodlight towers, and wide linked drift sweepers.',
    characteristics: ['Wide Linked Drift Zones', 'Wet Harbour Asphalt', 'Midnight Floodlights'],
    requiredCareerTier: 3,
    defaultLaps: 3,
    roadWidth: 124,
    barrierMargin: 42,
    weather: 'night_rain',
    isNight: true,
    isWet: true,
    targetTimeGold: 47,
    targetDriftGold: 7500,
    theme: {
      grassPrimary: '#0d1522',
      grassSecondary: '#141e30',
      asphaltPrimary: '#192231',
      asphaltSecondary: '#111824',
      kerbRed: '#f97316',
      kerbWhite: '#38bdf8',
      barrierPrimary: '#f97316',
      barrierSecondary: '#0f172a',
      ambientTint: '#050811',
      accentGlow: '#f97316',
    },
    seed: 808,
    zones: [
      { type: 'water', x: -1150, y: -250, width: 650, height: 1900 },
      { type: 'dock_apron', x: -450, y: -100, width: 1550, height: 1850 },
    ],
    propRule: {
      straightProps: ['harbor_crane', 'shipping_container', 'floodlight_tower', 'factory_warehouse'],
      cornerInnerProps: ['floodlight_tower', 'chevron_sign', 'tire_stack', 'apex_cone'],
      parklandProps: ['shipping_container', 'harbor_crane', 'floodlight_tower', 'ad_billboard'],
      densityStep: 5,
    },
    controlPoints: [
      { x: -360, y: 0 },
      { x: 480, y: 0 },
      { x: 1020, y: 260 },
      { x: 640, y: 680 },
      { x: 1080, y: 1120 },
      { x: 580, y: 1580 },
      { x: -60, y: 1260 },
      { x: -580, y: 1620 },
      { x: -940, y: 1180 },
      { x: -480, y: 740 },
      { x: -920, y: 320 },
    ],
  }),
];

export function getTrackById(id: string): TrackDefinition {
  // Support legacy id 'suzuka_gp' or 'harbor_sprint' cleanly
  if (id === 'suzuka_gp') {
    return TRACKS.find((t) => t.id === 'grand_prix_circuit') || TRACKS[0];
  }
  if (id === 'harbor_sprint') {
    return TRACKS.find((t) => t.id === 'coastline_drive') || TRACKS[0];
  }
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}

export function queryTrackProjection(
  track: TrackDefinition,
  x: number,
  y: number,
  hintSampleIndex?: number
): TrackProjection {
  const samples = track.samples;
  const n = samples.length;

  let bestIndex = 0;
  let bestDistSq = Infinity;

  if (hintSampleIndex !== undefined && hintSampleIndex >= 0 && hintSampleIndex < n) {
    const windowRadius = 45;
    for (let offset = -windowRadius; offset <= windowRadius; offset++) {
      const idx = (hintSampleIndex + offset + n) % n;
      const s = samples[idx];
      const dx = x - s.x;
      const dy = y - s.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIndex = idx;
      }
    }
  }

  if (bestDistSq > 90000 || hintSampleIndex === undefined) {
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const dx = x - s.x;
      const dy = y - s.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIndex = i;
      }
    }
  }

  const s = samples[bestIndex];
  const dx = x - s.x;
  const dy = y - s.y;

  const signedLateralDist = dx * s.nx + dy * s.ny;
  const absLateralDist = Math.abs(signedLateralDist);

  const longOffset = dx * s.tx + dy * s.ty;
  const closestPoint: Vec2 = {
    x: s.x + s.tx * longOffset,
    y: s.y + s.ty * longOffset,
  };

  const roadHalfWidth = s.width;
  const kerbWidth = 14;
  const barrierHalfWidth = roadHalfWidth + track.barrierMargin;

  let surface: 'asphalt' | 'kerb' | 'grass' = 'asphalt';
  if (absLateralDist <= roadHalfWidth - kerbWidth * 0.5) {
    surface = 'asphalt';
  } else if (
    absLateralDist <= roadHalfWidth + kerbWidth * 0.65 &&
    ((signedLateralDist < 0 && s.hasLeftKerb) || (signedLateralDist > 0 && s.hasRightKerb))
  ) {
    surface = 'kerb';
  } else if (absLateralDist <= roadHalfWidth) {
    surface = 'asphalt';
  } else {
    surface = 'grass';
  }

  const isCollidingBarrier = absLateralDist >= barrierHalfWidth;
  const exactDist = (s.distance + longOffset + track.totalLength) % track.totalLength;
  const normalizedProgress = exactDist / track.totalLength;

  return {
    sampleIndex: bestIndex,
    closestPoint,
    tangent: { x: s.tx, y: s.ty },
    normal: { x: s.nx, y: s.ny },
    signedLateralDist,
    absLateralDist,
    normalizedProgress,
    roadHalfWidth,
    barrierHalfWidth,
    surface,
    isCollidingBarrier,
  };
}

export function getStartingGridPositions(
  track: TrackDefinition,
  count: number
): { x: number; y: number; heading: number; sampleIndex: number }[] {
  const n = track.samples.length;
  const slots: { x: number; y: number; heading: number; sampleIndex: number }[] = [];

  for (let i = 0; i < count; i++) {
    const sampleStepBack = 4 + i * 4;
    const sampleIndex = (n - sampleStepBack) % n;
    const s = track.samples[sampleIndex];
    const lateralSide = i % 2 === 0 ? -1 : 1;
    const lateralOffset = lateralSide * (track.roadWidth * 0.36);

    slots.push({
      x: s.x + s.nx * lateralOffset,
      y: s.y + s.ny * lateralOffset,
      heading: Math.atan2(s.ty, s.tx),
      sampleIndex,
    });
  }

  return slots;
}
