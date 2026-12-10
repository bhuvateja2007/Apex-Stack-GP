import { LiveryStyle, VehicleCustomization, VehicleSpec } from './types';

const SLICE_LEN = 34;
const SLICE_WID = 18;
const NUM_SLICES = 16;

function createEmptyGrid(): string[][] {
  return Array.from({ length: SLICE_WID }, () => Array(SLICE_LEN).fill('.'));
}

function setSym(grid: string[][], x: number, yOffsetFromEdge: number, token: string) {
  if (x < 0 || x >= SLICE_LEN) return;
  const y1 = yOffsetFromEdge;
  const y2 = SLICE_WID - 1 - yOffsetFromEdge;
  if (y1 >= 0 && y1 < SLICE_WID) grid[y1][x] = token;
  if (y2 >= 0 && y2 < SLICE_WID) grid[y2][x] = token;
}

function fillRectSym(
  grid: string[][],
  xStart: number,
  xEnd: number,
  yMargin: number,
  token: string
) {
  for (let x = Math.max(0, xStart); x <= Math.min(SLICE_LEN - 1, xEnd); x++) {
    for (let y = yMargin; y <= SLICE_WID - 1 - yMargin; y++) {
      grid[y][x] = token;
    }
  }
}

function addWheelWells(
  grid: string[][],
  z: number,
  rearAxleX: number,
  frontAxleX: number,
  openWheel = false
) {
  if (z < 1 || z > 5) return;
  const radius = z === 1 || z === 5 ? 2 : 3;
  const axles = [rearAxleX, frontAxleX];

  for (const ax of axles) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = ax + dx;
      if (x < 0 || x >= SLICE_LEN) continue;
      const isRim = z >= 2 && z <= 4 && Math.abs(dx) <= 1;
      const outerY = openWheel ? 0 : 1;
      setSym(grid, x, outerY, isRim ? 'R' : 'T');
      setSym(grid, x, outerY + 1, 'T');
      setSym(grid, x, outerY + 2, 'T');
    }
  }
}

function buildCarSlices(config: {
  style:
    | 'trueno_coupe'
    | 'supercar_gt'
    | 'rotary_drift'
    | 'formula_open'
    | 'baja_raider'
    | 'cyber_hyper';
}): string[][][] {
  const slices: string[][][] = [];
  const isFormula = config.style === 'formula_open';
  const isSupercar = config.style === 'supercar_gt';
  const isDrift = config.style === 'rotary_drift';
  const isBaja = config.style === 'baja_raider';
  const isCyber = config.style === 'cyber_hyper';

  const rearAxle = 7;
  const frontAxle = 25;

  for (let z = 0; z < NUM_SLICES; z++) {
    const g = createEmptyGrid();

    // SLICE 0: Ground contact drop shadow
    if (z === 0) {
      if (isFormula) {
        fillRectSym(g, 2, 31, 4, 'S');
        fillRectSym(g, 5, 10, 1, 'S');
        fillRectSym(g, 22, 28, 1, 'S');
      } else {
        fillRectSym(g, 2, 31, 2, 'S');
        fillRectSym(g, 3, 30, 1, 'S');
      }
      slices.push(g);
      continue;
    }

    if (isFormula) {
      if (z >= 1 && z <= 3) {
        fillRectSym(g, 4, 27, 5, 'C');
        if (z <= 2) {
          fillRectSym(g, 28, 32, 1, z === 1 ? '2' : 'P');
          setSym(g, 29, 1, 'A');
          setSym(g, 30, 1, 'A');
        }
        fillRectSym(g, 2, 4, 5, 'C');
        if (z === 2) {
          g[8][2] = 'L';
          g[9][2] = 'L';
        }
      } else if (z >= 4 && z <= 7) {
        fillRectSym(g, 5, 22, 4, z === 4 ? 'D' : 'P');
        fillRectSym(g, 22, 30, 7, 'P');
        fillRectSym(g, 24, 30, 8, '2');
        if (z >= 5 && z <= 6) {
          setSym(g, 19, 4, 'C');
          setSym(g, 19, 5, 'C');
          setSym(g, 14, 4, '2');
          setSym(g, 15, 4, '2');
        }
        if (z >= 6) {
          fillRectSym(g, 13, 18, 6, 'I');
        }
        setSym(g, 2, 3, '2');
        setSym(g, 3, 3, '2');
      } else if (z >= 8 && z <= 11) {
        fillRectSym(g, 6, 13, 6, 'P');
        fillRectSym(g, 7, 12, 8, '2');
        if (z <= 10) {
          fillRectSym(g, 14, 17, 7, z === 9 ? 'G' : 'A');
          setSym(g, 18, 6, 'C');
          fillRectSym(g, 19, 20, 7, 'C');
        }
        if (z >= 9 && z <= 11) {
          fillRectSym(g, 1, 4, 3, z === 11 ? '2' : 'P');
          setSym(g, 2, 3, 'A');
        }
      } else if (z >= 12 && z <= 14) {
        fillRectSym(g, 8, 13, 7, 'P');
        if (z === 12) setSym(g, 13, 7, 'C');
        if (z === 14) fillRectSym(g, 10, 11, 6, 'A');
      } else if (z === 15) {
        fillRectSym(g, 9, 11, 8, '2');
      }

      addWheelWells(g, z, rearAxle, frontAxle, true);
      slices.push(g);
      continue;
    }

    // CLOSED-BODY VEHICLES
    if (z === 1) {
      fillRectSym(g, 2, 31, 3, 'C');
      fillRectSym(g, 3, 30, 2, 'C');
      fillRectSym(g, 30, 32, 2, isCyber ? 'H' : 'A');
      g[5][1] = 'R';
      g[12][1] = 'R';
    } else if (z === 2 || z === 3) {
      fillRectSym(g, 2, 31, 2, 'D');
      fillRectSym(g, 3, 31, 1, 'D');
      fillRectSym(g, 31, 31, 4, 'C');
      for (let x = 11; x <= 21; x++) {
        setSym(g, x, 1, isDrift || isCyber ? 'A' : '2');
      }
      fillRectSym(g, 2, 2, 3, 'C');
    } else if (z >= 4 && z <= 6) {
      const frontTapering = z === 6 && !isBaja ? 2 : 1;
      fillRectSym(g, 2, 31 - (z === 6 ? 1 : 0), frontTapering, 'P');
      fillRectSym(g, 3, 29, 1, 'P');

      if (config.style === 'trueno_coupe') {
        if (z === 4) {
          for (let x = 2; x <= 31; x++) setSym(g, x, 1, 'C');
        }
        if (z === 6) {
          fillRectSym(g, 21, 29, 4, '2');
        }
      } else if (isSupercar || isCyber) {
        fillRectSym(g, 3, 30, 8, '2');
        if (z >= 5) {
          setSym(g, 12, 2, 'C');
          setSym(g, 13, 2, 'C');
        }
      } else if (isDrift || isBaja) {
        for (let x = 5; x <= 10; x++) setSym(g, x, 0, '2');
        for (let x = 22; x <= 28; x++) setSym(g, x, 0, '2');
        fillRectSym(g, 4, 29, 7, '2');
      }

      // Headlights at front
      if (z === 5 || z === 6) {
        if (isCyber) {
          // Full-width cyber LED bar
          fillRectSym(g, 30, 31, 2, 'H');
        } else {
          setSym(g, 30, 2, 'H');
          setSym(g, 30, 3, 'H');
          setSym(g, 31, 3, 'H');
        }
      }

      // Taillights at rear
      if (z === 5 || z === 6) {
        if (isSupercar || isDrift || isCyber) {
          fillRectSym(g, 2, 2, 2, 'L');
        } else {
          setSym(g, 2, 2, 'L');
          setSym(g, 2, 3, 'L');
          setSym(g, 2, 4, 'L');
        }
      }
    } else if (z === 7 || z === 8) {
      fillRectSym(g, 4, 28, 2, 'P');
      if (z === 7) {
        fillRectSym(g, 20, 28, 3, config.style === 'trueno_coupe' ? '2' : 'P');
        if (isSupercar || isCyber) {
          setSym(g, 24, 4, 'C');
          setSym(g, 25, 4, 'C');
        }
      }
      if (isBaja) {
        // Baja truck rear cargo bed with spare tires
        fillRectSym(g, 4, 11, 3, 'C');
        fillRectSym(g, 5, 9, 5, 'T');
      }
      fillRectSym(g, isBaja ? 11 : 8, 21, 3, 'W');
      fillRectSym(g, isBaja ? 12 : 10, 19, 4, 'I');
      if (z === 8) {
        for (let y = 4; y <= SLICE_WID - 5; y++) {
          g[y][20] = 'G';
        }
        setSym(g, 19, 1, 'A');
      }
      setSym(g, 3, 3, 'C');
      setSym(g, 4, 3, 'C');
    } else if (z >= 9 && z <= 11) {
      const cabinRear = isBaja ? 11 : isSupercar ? 7 : 6;
      const cabinFront = 20 - (z - 9);
      fillRectSym(g, cabinRear, cabinFront, 3, 'W');
      fillRectSym(g, cabinRear + 2, cabinFront - 2, 4, 'I');

      setSym(g, cabinFront, 3, 'P');
      setSym(g, 14, 3, 'P');
      setSym(g, cabinRear, 3, 'P');

      for (let y = 5; y <= SLICE_WID - 6; y++) {
        g[y][cabinFront] = 'G';
        if (z === 10) g[y][cabinRear] = 'G';
      }

      if ((isSupercar || isCyber) && z <= 10) {
        fillRectSym(g, 6, 10, 5, 'C');
      }

      if (z === 10 || z === 11) {
        if (isDrift || isSupercar || isCyber) {
          fillRectSym(g, 2, 5, 1, z === 11 ? 'A' : '2');
          setSym(g, 2, 1, 'C');
          setSym(g, 5, 1, 'C');
        } else if (z === 10) {
          fillRectSym(g, 3, 5, 2, '2');
        }
      }
    } else if (z >= 12 && z <= 14) {
      const margin = z === 12 ? 3 : z === 13 ? 4 : 5;
      const rStart = isBaja ? 11 : isSupercar ? 9 : 7 + (z - 12);
      const rEnd = 17 - (z - 12);
      fillRectSym(g, rStart, rEnd, margin, 'P');

      if (isSupercar || isDrift || isCyber) {
        fillRectSym(g, rStart, rEnd, 8, '2');
      }
      if (z === 14 && isBaja) {
        // Baja off-road roof LED light bar
        fillRectSym(g, 15, 16, 4, 'H');
      } else if (z === 14 && (isSupercar || isDrift || isCyber)) {
        fillRectSym(g, 13, 15, 7, 'A');
      }
    } else if (z === 15) {
      fillRectSym(g, 11, 14, 6, 'P');
      fillRectSym(g, 12, 13, 7, '2');
    }

    addWheelWells(g, z, rearAxle, frontAxle, false);
    slices.push(g);
  }

  return slices;
}

export const VEHICLES: VehicleSpec[] = [
  {
    id: 'apex_86',
    name: 'Apex 86 Trueno',
    category: 'Lightweight Touge Coupé',
    tagline: 'Featherweight chassis with crisp turn-in and predictable drift balance.',
    unlockCost: 0,
    requiredCareerTier: 1,
    stats: {
      topSpeed: 745,
      acceleration: 630,
      handling: 9.2,
      driftControl: 9.5,
      braking: 860,
    },
    palette: {
      bodyPrimary: '#f8fafc',
      bodySecondary: '#1e293b',
      bodyDark: '#cbd5e1',
      accent: '#ef4444',
      window: '#1e293b',
      windowHighlight: '#38bdf8',
      tire: '#0f172a',
      rim: '#eab308',
      headlight: '#fef08a',
      taillight: '#dc2626',
      interior: '#334155',
    },
    slices: buildCarSlices({ style: 'trueno_coupe' }),
  },
  {
    id: 'kyoto_rx',
    name: 'Kyoto RX-Drift',
    category: 'Widebody Rotary Spec',
    tagline: 'High-angle steering lock engineered for chaining massive drift combos.',
    unlockCost: 0,
    requiredCareerTier: 1,
    stats: {
      topSpeed: 790,
      acceleration: 685,
      handling: 8.8,
      driftControl: 10.0,
      braking: 870,
    },
    palette: {
      bodyPrimary: '#0284c7',
      bodySecondary: '#f97316',
      bodyDark: '#0369a1',
      accent: '#38bdf8',
      window: '#0f172a',
      windowHighlight: '#bae6fd',
      tire: '#090d16',
      rim: '#f8fafc',
      headlight: '#fef9c3',
      taillight: '#ef4444',
      interior: '#1e293b',
    },
    slices: buildCarSlices({ style: 'rotary_drift' }),
  },
  {
    id: 'baja_raider',
    name: 'Dune Baja Raider',
    category: 'Rally Raid Trophy Truck',
    tagline: 'Reinforced off-road suspension with high-torque acceleration and desert stability.',
    unlockCost: 1200,
    requiredCareerTier: 2,
    stats: {
      topSpeed: 775,
      acceleration: 740,
      handling: 8.6,
      driftControl: 8.9,
      braking: 890,
    },
    palette: {
      bodyPrimary: '#ea580c',
      bodySecondary: '#facc15',
      bodyDark: '#9a3412',
      accent: '#38bdf8',
      window: '#0f172a',
      windowHighlight: '#fde047',
      tire: '#090d16',
      rim: '#cbd5e1',
      headlight: '#fef08a',
      taillight: '#ef4444',
      interior: '#1e293b',
    },
    slices: buildCarSlices({ style: 'baja_raider' }),
  },
  {
    id: 'monza_gt',
    name: 'Monza V8 Proto',
    category: 'Grand Touring Supercar',
    tagline: 'Blistering straight-line velocity with high-downforce aero grip.',
    unlockCost: 1800,
    requiredCareerTier: 2,
    stats: {
      topSpeed: 845,
      acceleration: 755,
      handling: 8.5,
      driftControl: 7.9,
      braking: 930,
    },
    palette: {
      bodyPrimary: '#dc2626',
      bodySecondary: '#fef08a',
      bodyDark: '#991b1b',
      accent: '#f59e0b',
      window: '#0f172a',
      windowHighlight: '#7dd3fc',
      tire: '#090d16',
      rim: '#fbbf24',
      headlight: '#e0f2fe',
      taillight: '#ff2a2a',
      interior: '#1e293b',
    },
    slices: buildCarSlices({ style: 'supercar_gt' }),
  },
  {
    id: 'nebula_cyber',
    name: 'Nebula Cyber-GT',
    category: 'Midnight Hyper-Coupe',
    tagline: 'Twin-turbo AWD vectoring with razor-sharp cornering and neon aero package.',
    unlockCost: 2600,
    requiredCareerTier: 3,
    stats: {
      topSpeed: 865,
      acceleration: 795,
      handling: 9.4,
      driftControl: 9.2,
      braking: 970,
    },
    palette: {
      bodyPrimary: '#1e1b4b',
      bodySecondary: '#06b6d4',
      bodyDark: '#0f172a',
      accent: '#f43f5e',
      window: '#090d16',
      windowHighlight: '#22d3ee',
      tire: '#090d16',
      rim: '#22d3ee',
      headlight: '#67e8f9',
      taillight: '#f43f5e',
      interior: '#1e293b',
    },
    slices: buildCarSlices({ style: 'cyber_hyper' }),
  },
  {
    id: 'valkyrie_gp',
    name: 'Valkyrie F-Pixel',
    category: 'Open-Wheel Formula',
    tagline: 'Extreme cornering downforce and instant championship throttle response.',
    unlockCost: 3500,
    requiredCareerTier: 4,
    stats: {
      topSpeed: 890,
      acceleration: 825,
      handling: 9.9,
      driftControl: 7.4,
      braking: 1040,
    },
    palette: {
      bodyPrimary: '#059669',
      bodySecondary: '#facc15',
      bodyDark: '#065f46',
      accent: '#fbbf24',
      window: '#0f172a',
      windowHighlight: '#6ee7b7',
      tire: '#090d16',
      rim: '#e2e8f0',
      headlight: '#fef08a',
      taillight: '#ef4444',
      interior: '#1e293b',
    },
    slices: buildCarSlices({ style: 'formula_open' }),
  },
];

export const PAINT_PRESETS: { name: string; primary: string; secondary: string; dark: string }[] = [
  { name: 'Fuji Panda', primary: '#f8fafc', secondary: '#1e293b', dark: '#cbd5e1' },
  { name: 'Corsa Red', primary: '#dc2626', secondary: '#fef08a', dark: '#991b1b' },
  { name: 'Kyoto Cyan', primary: '#0284c7', secondary: '#f97316', dark: '#0369a1' },
  { name: 'British Green', primary: '#059669', secondary: '#facc15', dark: '#065f46' },
  { name: 'Cyber Violet', primary: '#312e81', secondary: '#22d3ee', dark: '#1e1b4b' },
  { name: 'Sunset Amber', primary: '#ea580c', secondary: '#fef08a', dark: '#9a3412' },
  { name: 'Stealth Gunmetal', primary: '#334155', secondary: '#ef4444', dark: '#1e293b' },
  { name: 'Tokyo Magenta', primary: '#be185d', secondary: '#38bdf8', dark: '#831843' },
];

export const RIM_PRESETS: { name: string; color: string }[] = [
  { name: 'Gold Alloy', color: '#eab308' },
  { name: 'Competition White', color: '#f8fafc' },
  { name: 'Cyber Cyan', color: '#22d3ee' },
  { name: 'Crimson Forged', color: '#ef4444' },
  { name: 'Gunmetal', color: '#94a3b8' },
];

export const LIVERY_PRESETS: { id: LiveryStyle; label: string }[] = [
  { id: 'classic_stripe', label: 'Center Stripe' },
  { id: 'twin_rally', label: 'Twin Rally' },
  { id: 'two_tone', label: 'Two-Tone Split' },
  { id: 'apex_pro', label: 'Apex Team Spec' },
];

export function getVehicleSpec(id: string): VehicleSpec {
  return VEHICLES.find((v) => v.id === id) || VEHICLES[0];
}

export function getDefaultCustomization(spec: VehicleSpec): VehicleCustomization {
  return {
    paintPrimary: spec.palette.bodyPrimary,
    paintSecondary: spec.palette.bodySecondary,
    rimColor: spec.palette.rim,
    livery: 'classic_stripe',
    aeroLevel: 1,
  };
}
