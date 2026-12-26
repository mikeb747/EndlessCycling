import type { RouteId, WeatherMode } from './types';

export interface RawControlPoint {
  x: number;
  z: number;
  y: number;
  zone: string;
  wallL: boolean;
  wallR: boolean;
}

export interface BiomePalette {
  meadow: string;
  clover: string;
  wheat: string;
  woodland: string;
  fell: string;
  rock: string;
  treeCanopies: readonly string[];
  treeCrownBoost: string;
  tallSageTint: string;
  tallCrownSunTint: string;
  distantPineTint: readonly [number, number, number];
  bushHueRange: readonly [number, number];
  bushSaturation: number;
  bushLightnessRange: readonly [number, number];
  flowerPalette: readonly string[];
  stoneWallTint: string;
  waterShallow: string;
  waterDeep: string;
  birdColor: string;
  birdWingTipColor: string;
}

export interface BiomeWaterBody {
  kind: 'ocean' | 'loch' | 'frozen_lake';
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
  waterLevelY: number;
}

export interface BiomeDefinition {
  id: RouteId;
  name: string;
  shortName: string;
  subtitle: string;
  defaultWeather: WeatherMode;
  defaultTimeOfDay: number;
  controlPoints: readonly RawControlPoint[];
  checkpointLabels: readonly string[];
  /** Sample fraction [0..1) along circuit where the scenic stone brook bridge crosses the road */
  bridgeFraction: number;
  /** Whether the biome features hay bales in valley pastures */
  hasHayBales: boolean;
  /** Number of grazing sheep flocks placed in meadows outside the walls */
  sheepFlockCount: number;
  /** Number of birds wheeling in flocks overhead */
  birdCount: number;
  /** Optional large biome water feature (Coastal sea or Highland loch) */
  waterBody: BiomeWaterBody | null;
  /** Optional equirectangular sky panorama path relative to public/ */
  skyTexture?: string;
  /** Optional default time-of-day auto-cycle state (defaults to true) */
  defaultAutoCycleTime?: boolean;
  palette: BiomePalette;
}

export const ROUTE_IDS: readonly RouteId[] = [
  'dales',
  'coastal',
  'highland',
  'highland_night',
  'autumn',
  'procedural',
  'downtown',
  'winter',
  'test',
] as const;

export const DEFAULT_ROUTE_ID: RouteId = 'dales';

export function isRouteId(value: unknown): value is RouteId {
  return (
    value === 'dales' ||
    value === 'coastal' ||
    value === 'highland' ||
    value === 'highland_night' ||
    value === 'autumn' ||
    value === 'procedural' ||
    value === 'downtown' ||
    value === 'winter' ||
    value === 'test'
  );
}

export function isHighlandRoute(routeId: RouteId): boolean {
  return routeId === 'highland' || routeId === 'highland_night';
}

export const BIOME_CATALOG: Record<RouteId, BiomeDefinition> = {
  dales: {
    id: 'dales',
    name: 'Yorkshire Dales',
    shortName: 'Dales',
    subtitle: 'Rolling limestone valley & stone walls',
    defaultWeather: 'sunny',
    defaultTimeOfDay: 6.5,
    bridgeFraction: 0.24,
    hasHayBales: true,
    sheepFlockCount: 5,
    birdCount: 22,
    waterBody: null,
    checkpointLabels: [
      'DALES',
      'VALLEY',
      'RIDGE',
      'FELL',
      'WOODS',
      'CLOVER',
      'MEADOW',
      'STONEGATE',
    ],
    controlPoints: [
      // Original sunlit Yorkshire Dales circuit preserved identically
      { x: 0, z: 40, y: 2.0, zone: 'Stonegate Lane', wallL: true, wallR: true },
      { x: 0, z: -20, y: 1.4, zone: 'Stonegate Lane', wallL: true, wallR: true },
      { x: 4, z: -95, y: 0.4, zone: 'Stonegate Lane', wallL: true, wallR: true },
      { x: 24, z: -175, y: 0.2, zone: 'Meadow Valley', wallL: false, wallR: true },
      { x: 75, z: -240, y: 2.2, zone: 'Meadow Valley', wallL: false, wallR: false },
      { x: 155, z: -270, y: 5.5, zone: 'Fellside Overlook', wallL: true, wallR: false },
      { x: 235, z: -245, y: 8.2, zone: 'Fellside Overlook', wallL: true, wallR: true },
      { x: 285, z: -175, y: 7.4, zone: 'Bracken Ridge', wallL: true, wallR: true },
      { x: 295, z: -85, y: 4.5, zone: 'Bracken Ridge', wallL: false, wallR: true },
      { x: 255, z: 5, y: 2.0, zone: 'Alder Woodland', wallL: false, wallR: false },
      { x: 195, z: 75, y: 1.0, zone: 'Alder Woodland', wallL: false, wallR: false },
      { x: 165, z: 145, y: 2.5, zone: 'Clover Hollow', wallL: true, wallR: false },
      { x: 115, z: 195, y: 4.2, zone: 'Clover Hollow', wallL: true, wallR: true },
      { x: 40, z: 190, y: 3.8, zone: 'Drywall Bend', wallL: true, wallR: true },
      { x: -12, z: 140, y: 2.8, zone: 'Drywall Bend', wallL: true, wallR: true },
      { x: -6, z: 90, y: 2.4, zone: 'Stonegate Lane', wallL: true, wallR: true },
    ],
    palette: {
      meadow: '#78c84b',
      clover: '#5fb23d',
      wheat: '#d2c567',
      woodland: '#3f7d36',
      fell: '#5c8a3a',
      rock: '#7a6a58',
      treeCanopies: ['#3b8d34', '#4aa23a', '#327b2f', '#57ab3d', '#3a8436'],
      treeCrownBoost: '#8cd647',
      tallSageTint: '#5fb248',
      tallCrownSunTint: '#a4df58',
      distantPineTint: [0.9, 1.0, 0.92],
      bushHueRange: [0.28, 0.325],
      bushSaturation: 0.52,
      bushLightnessRange: [0.28, 0.39],
      flowerPalette: ['#ffffff', '#ffe047', '#f795be', '#fff4a8', '#e3ecff'],
      stoneWallTint: '#ffffff',
      waterShallow: '#48a4c2',
      waterDeep: '#1d5d7e',
      birdColor: '#2c353d',
      birdWingTipColor: '#1b2228',
    },
  },

  coastal: {
    id: 'coastal',
    name: 'Coastal Cliff Lane',
    shortName: 'Coastal',
    subtitle: 'Sunlit sea-cliffs & turquoise bay',
    defaultWeather: 'clear',
    defaultTimeOfDay: 10.6,
    bridgeFraction: 0.64,
    hasHayBales: false,
    sheepFlockCount: 3,
    birdCount: 28,
    waterBody: {
      kind: 'ocean',
      centerX: -390,
      centerZ: -60,
      width: 780,
      depth: 1350,
      waterLevelY: -2.2,
    },
    checkpointLabels: [
      'COVE',
      'CLIFF',
      'HEADLAND',
      'BEACON',
      'DOWNS',
      'CREEK',
      'BAY',
      'PROMENADE',
    ],
    controlPoints: [
      // Sweeping sea-cliff road hugging the western ocean edge past the harbour village, lighthouse, sea stacks & castle
      { x: -34, z: 50, y: 7.5, zone: 'Cliff Promenade', wallL: false, wallR: true },
      { x: -32, z: -20, y: 10.5, zone: 'Cliff Promenade', wallL: false, wallR: true },
      { x: -36, z: -92, y: 14.5, zone: 'Seagull Headland', wallL: false, wallR: true },
      { x: -46, z: -158, y: 17.5, zone: 'Seagull Headland', wallL: false, wallR: false },
      { x: -24, z: -222, y: 16.5, zone: 'Beacon Crest', wallL: false, wallR: true },
      { x: 55, z: -268, y: 13.5, zone: 'Beacon Crest', wallL: true, wallR: false },
      { x: 160, z: -266, y: 11.0, zone: 'Chalk Downs', wallL: true, wallR: true },
      { x: 250, z: -210, y: 8.5, zone: 'Chalk Downs', wallL: true, wallR: true },
      { x: 295, z: -120, y: 6.2, zone: 'Chalk Downs', wallL: false, wallR: true },
      { x: 270, z: -20, y: 4.6, zone: 'Saltmarsh Creek', wallL: false, wallR: false },
      { x: 215, z: 65, y: 3.4, zone: 'Saltmarsh Creek', wallL: false, wallR: false },
      { x: 165, z: 145, y: 4.8, zone: 'Gorse Terrace', wallL: true, wallR: false },
      { x: 95, z: 205, y: 7.2, zone: 'Gorse Terrace', wallL: true, wallR: true },
      { x: 12, z: 185, y: 8.2, zone: 'Smuggler Cove', wallL: false, wallR: true },
      { x: -34, z: 124, y: 7.5, zone: 'Smuggler Cove', wallL: false, wallR: false },
      { x: -36, z: 76, y: 7.3, zone: 'Smuggler Cove', wallL: false, wallR: false },
    ],
    palette: {
      meadow: '#84be59',
      clover: '#6cb04d',
      wheat: '#dfd07c',
      woodland: '#4b7e48',
      fell: '#7d9a52',
      rock: '#98a39b',
      treeCanopies: ['#3f7c4a', '#4e8f53', '#366b43', '#5c9a55', '#427748'],
      treeCrownBoost: '#96cf68',
      tallSageTint: '#6ca45c',
      tallCrownSunTint: '#b4dd78',
      distantPineTint: [0.85, 0.96, 0.9],
      bushHueRange: [0.13, 0.25], // Coastal golden gorse + sea scrub
      bushSaturation: 0.62,
      bushLightnessRange: [0.34, 0.46],
      flowerPalette: ['#ffd43b', '#ffffff', '#f8b5d4', '#ffe97d', '#c7e9ff'],
      stoneWallTint: '#efeae0',
      waterShallow: '#2cb9c9',
      waterDeep: '#0d5687',
      birdColor: '#f5f7f8',
      birdWingTipColor: '#36414b',
    },
  },

  highland: {
    id: 'highland',
    name: 'Misty Highland Climb',
    shortName: 'Highland',
    subtitle: 'Alpine pass, heather & loch',
    defaultWeather: 'cloudy',
    defaultTimeOfDay: 8.4,
    bridgeFraction: 0.62,
    hasHayBales: false,
    sheepFlockCount: 4,
    birdCount: 18,
    waterBody: {
      kind: 'loch',
      centerX: 130,
      centerZ: -25,
      width: 170,
      depth: 190,
      waterLevelY: 0.9,
    },
    checkpointLabels: [
      'LOCH',
      'GLEN',
      'CAIRN',
      'SUMMIT',
      'BEN',
      'HEATHER',
      'BURN',
      'PASS',
    ],
    controlPoints: [
      // Dramatic mountain climb up to a 26.5m alpine pass and sweeping descent back to the loch
      { x: 0, z: 45, y: 2.8, zone: 'Lochside Brae', wallL: true, wallR: true },
      { x: -6, z: -30, y: 4.5, zone: 'Lochside Brae', wallL: true, wallR: false },
      { x: 10, z: -115, y: 9.2, zone: 'Glen Mist Rise', wallL: true, wallR: false },
      { x: 50, z: -195, y: 15.8, zone: 'Glen Mist Rise', wallL: false, wallR: false },
      { x: 120, z: -255, y: 22.4, zone: 'Cairn Switchback', wallL: true, wallR: false },
      { x: 210, z: -275, y: 26.5, zone: 'Highland Summit', wallL: true, wallR: true },
      { x: 290, z: -225, y: 24.0, zone: 'Highland Summit', wallL: true, wallR: true },
      { x: 325, z: -135, y: 17.5, zone: 'Heather Descent', wallL: false, wallR: true },
      { x: 300, z: -40, y: 10.6, zone: 'Heather Descent', wallL: false, wallR: true },
      { x: 255, z: 50, y: 5.2, zone: 'Peat Burn Crossing', wallL: false, wallR: false },
      { x: 200, z: 135, y: 3.4, zone: 'Peat Burn Crossing', wallL: false, wallR: false },
      { x: 135, z: 195, y: 5.8, zone: 'Granite Tor', wallL: true, wallR: true },
      { x: 55, z: 190, y: 6.4, zone: 'Granite Tor', wallL: true, wallR: true },
      { x: -8, z: 135, y: 4.2, zone: 'Lochside Brae', wallL: true, wallR: true },
    ],
    palette: {
      meadow: '#6da34a',
      clover: '#7c5d82', // Scottish purple heather moorland
      wheat: '#a67f48', // Russet bracken & highland sedge
      woodland: '#2e5234',
      fell: '#64823e',
      rock: '#776552',
      treeCanopies: ['#264d2f', '#2f5e36', '#1f4028', '#3c683d', '#295432'],
      treeCrownBoost: '#5e8f52',
      tallSageTint: '#416944',
      tallCrownSunTint: '#78a664',
      distantPineTint: [0.76, 0.88, 0.84],
      bushHueRange: [0.78, 0.85], // Rich purple heather bushes
      bushSaturation: 0.36,
      bushLightnessRange: [0.3, 0.42],
      flowerPalette: ['#b784db', '#d6a8f0', '#f4f0e8', '#e8b959', '#9d6cc4'],
      stoneWallTint: '#c8cdd0',
      waterShallow: '#386f8c',
      waterDeep: '#16354d',
      birdColor: '#3a342e',
      birdWingTipColor: '#1e1b18',
    },
  },

  highland_night: {
    id: 'highland_night',
    name: 'Highland Night',
    shortName: 'Highland Night',
    subtitle: 'Starlit highland pass, Milky Way & loch',
    defaultWeather: 'clear',
    defaultTimeOfDay: 22.5,
    defaultAutoCycleTime: false,
    skyTexture: 'assets/packs/qwantani_night_4k.webp',
    bridgeFraction: 0.62,
    hasHayBales: false,
    sheepFlockCount: 4,
    birdCount: 18,
    waterBody: {
      kind: 'loch',
      centerX: 130,
      centerZ: -25,
      width: 170,
      depth: 190,
      waterLevelY: 0.9,
    },
    checkpointLabels: [
      'LOCH',
      'GLEN',
      'CAIRN',
      'SUMMIT',
      'BEN',
      'HEATHER',
      'BURN',
      'PASS',
    ],
    controlPoints: [
      // Exact duplicate of Highland mountain climb & loch circuit under the Qwantani night sky
      { x: 0, z: 45, y: 2.8, zone: 'Lochside Brae', wallL: true, wallR: true },
      { x: -6, z: -30, y: 4.5, zone: 'Lochside Brae', wallL: true, wallR: false },
      { x: 10, z: -115, y: 9.2, zone: 'Glen Mist Rise', wallL: true, wallR: false },
      { x: 50, z: -195, y: 15.8, zone: 'Glen Mist Rise', wallL: false, wallR: false },
      { x: 120, z: -255, y: 22.4, zone: 'Cairn Switchback', wallL: true, wallR: false },
      { x: 210, z: -275, y: 26.5, zone: 'Highland Summit', wallL: true, wallR: true },
      { x: 290, z: -225, y: 24.0, zone: 'Highland Summit', wallL: true, wallR: true },
      { x: 325, z: -135, y: 17.5, zone: 'Heather Descent', wallL: false, wallR: true },
      { x: 300, z: -40, y: 10.6, zone: 'Heather Descent', wallL: false, wallR: true },
      { x: 255, z: 50, y: 5.2, zone: 'Peat Burn Crossing', wallL: false, wallR: false },
      { x: 200, z: 135, y: 3.4, zone: 'Peat Burn Crossing', wallL: false, wallR: false },
      { x: 135, z: 195, y: 5.8, zone: 'Granite Tor', wallL: true, wallR: true },
      { x: 55, z: 190, y: 6.4, zone: 'Granite Tor', wallL: true, wallR: true },
      { x: -8, z: 135, y: 4.2, zone: 'Lochside Brae', wallL: true, wallR: true },
    ],
    palette: {
      meadow: '#6da34a',
      clover: '#7c5d82',
      wheat: '#a67f48',
      woodland: '#2e5234',
      fell: '#64823e',
      rock: '#776552',
      treeCanopies: ['#264d2f', '#2f5e36', '#1f4028', '#3c683d', '#295432'],
      treeCrownBoost: '#5e8f52',
      tallSageTint: '#416944',
      tallCrownSunTint: '#78a664',
      distantPineTint: [0.76, 0.88, 0.84],
      bushHueRange: [0.78, 0.85],
      bushSaturation: 0.36,
      bushLightnessRange: [0.3, 0.42],
      flowerPalette: ['#b784db', '#d6a8f0', '#f4f0e8', '#e8b959', '#9d6cc4'],
      stoneWallTint: '#c8cdd0',
      waterShallow: '#386f8c',
      waterDeep: '#16354d',
      birdColor: '#3a342e',
      birdWingTipColor: '#1e1b18',
    },
  },

  autumn: {
    id: 'autumn',
    name: 'Autumn Woodland Loop',
    shortName: 'Autumn',
    subtitle: 'Golden forest bends & maple canopy',
    defaultWeather: 'sunny',
    defaultTimeOfDay: 16.4,
    bridgeFraction: 0.45,
    hasHayBales: true,
    sheepFlockCount: 2,
    birdCount: 24,
    waterBody: null,
    checkpointLabels: [
      'OAK',
      'AMBER',
      'HOLLOW',
      'COPSE',
      'BROOK',
      'GLADE',
      'MAPLE',
      'LANE',
    ],
    controlPoints: [
      // Flowing fast forest S-bends weaving through rich crimson & amber woods
      { x: 0, z: 42, y: 2.2, zone: 'Maple Lane', wallL: true, wallR: true },
      { x: 4, z: -26, y: 1.8, zone: 'Maple Lane', wallL: true, wallR: true },
      { x: 28, z: -102, y: 3.0, zone: 'Amber Copse', wallL: false, wallR: true },
      { x: 18, z: -182, y: 5.6, zone: 'Amber Copse', wallL: false, wallR: false },
      { x: 78, z: -252, y: 9.2, zone: 'Russet Ridge', wallL: true, wallR: false },
      { x: 168, z: -262, y: 11.4, zone: 'Russet Ridge', wallL: true, wallR: true },
      { x: 242, z: -210, y: 8.8, zone: 'Chestnut Hollow', wallL: false, wallR: true },
      { x: 256, z: -125, y: 5.0, zone: 'Chestnut Hollow', wallL: false, wallR: false },
      { x: 298, z: -48, y: 3.2, zone: 'Timber Brook', wallL: false, wallR: false },
      { x: 262, z: 42, y: 2.0, zone: 'Timber Brook', wallL: false, wallR: false },
      { x: 196, z: 96, y: 3.5, zone: 'Golden Glade', wallL: true, wallR: false },
      { x: 152, z: 170, y: 5.8, zone: 'Golden Glade', wallL: true, wallR: true },
      { x: 74, z: 202, y: 4.8, zone: 'Acorn Bend', wallL: true, wallR: true },
      { x: 8, z: 152, y: 3.4, zone: 'Acorn Bend', wallL: true, wallR: true },
      { x: -10, z: 95, y: 2.6, zone: 'Maple Lane', wallL: true, wallR: true },
    ],
    palette: {
      meadow: '#8ca345',
      clover: '#7c8a3b',
      wheat: '#cf9e46',
      woodland: '#8c5e34', // Leaf-carpeted copper woodland floor
      fell: '#7d5b34',
      rock: '#59422a',
      treeCanopies: ['#d45c26', '#e09226', '#bf3d24', '#e3b232', '#b06424'],
      treeCrownBoost: '#f7cc4a',
      tallSageTint: '#d6822b',
      tallCrownSunTint: '#f5c749',
      distantPineTint: [1.08, 0.84, 0.62],
      bushHueRange: [0.05, 0.13], // Warm autumn russet & amber shrubs
      bushSaturation: 0.65,
      bushLightnessRange: [0.3, 0.42],
      flowerPalette: ['#f5b82e', '#e36426', '#f2d98d', '#d94d3b', '#f7f0d4'],
      stoneWallTint: '#e6d8c3',
      waterShallow: '#488fa3',
      waterDeep: '#204a5e',
      birdColor: '#453226',
      birdWingTipColor: '#261a12',
    },
  },

  procedural: {
    id: 'procedural',
    name: 'Switchbacks',
    shortName: 'Switchbacks',
    subtitle: 'Point-to-point 25% climbs & banked hairpins',
    defaultWeather: 'clear',
    defaultTimeOfDay: 9.2,
    bridgeFraction: 0.08,
    hasHayBales: false,
    sheepFlockCount: 3,
    birdCount: 16,
    waterBody: null,
    checkpointLabels: [
      'BASE',
      'RAMP 25%',
      'HAIRPIN 1',
      'HAIRPIN 2',
      'WALL 25%',
      'HAIRPIN 3',
      'HAIRPIN 4',
      'SUMMIT',
    ],
    controlPoints: [
      // Reference switchback nodes (actual open point-to-point track is generated procedurally in track.ts)
      { x: 0, z: 40, y: 2.0, zone: 'Valley Launchpad', wallL: true, wallR: true },
      { x: 0, z: -85, y: 31.0, zone: '25% Wall Ramp I', wallL: true, wallR: true },
      { x: 44, z: -105, y: 39.5, zone: 'Banked Hairpin I', wallL: true, wallR: false },
      { x: 93, z: 5, y: 68.0, zone: '25% Wall Ramp II', wallL: false, wallR: true },
      { x: 137, z: 24, y: 76.5, zone: 'Banked Hairpin II', wallL: false, wallR: true },
      { x: 137, z: -106, y: 107.5, zone: '25% Wall Ramp III', wallL: true, wallR: false },
      { x: 181, z: -126, y: 116.0, zone: 'Banked Hairpin III', wallL: true, wallR: false },
      { x: 232, z: -12, y: 145.5, zone: '25% Wall Ramp IV', wallL: false, wallR: true },
      { x: 276, z: 8, y: 154.0, zone: 'Banked Hairpin IV', wallL: false, wallR: true },
      { x: 276, z: -127, y: 186.0, zone: '25% Wall Ramp V', wallL: true, wallR: false },
      { x: 320, z: -147, y: 194.5, zone: 'Banked Hairpin V', wallL: true, wallR: false },
      { x: 373, z: -28, y: 225.0, zone: 'Banked Hairpin VI', wallL: false, wallR: true },
      { x: 417, z: -148, y: 262.0, zone: 'Summit 25% Finale', wallL: true, wallR: true },
    ],
    palette: {
      meadow: '#6ba84a',
      clover: '#5a9442',
      wheat: '#c7b45c',
      woodland: '#356834',
      fell: '#5c8a3a',
      rock: '#7a6a58',
      treeCanopies: ['#2f7332', '#3d8639', '#275e2c', '#4c943e', '#316c34'],
      treeCrownBoost: '#82c84b',
      tallSageTint: '#529947',
      tallCrownSunTint: '#9cd65a',
      distantPineTint: [0.84, 0.95, 0.89],
      bushHueRange: [0.24, 0.34],
      bushSaturation: 0.48,
      bushLightnessRange: [0.28, 0.4],
      flowerPalette: ['#ffffff', '#ffe047', '#a6d8ff', '#fff2a6', '#f2a2c8'],
      stoneWallTint: '#d8dde0',
      waterShallow: '#3d92b4',
      waterDeep: '#184b6a',
      birdColor: '#2d363e',
      birdWingTipColor: '#192026',
    },
  },

  downtown: {
    id: 'downtown',
    name: 'Downtown Criterium',
    shortName: 'Downtown',
    subtitle: 'Boston/NYC city blocks, avenues & chicanes',
    defaultWeather: 'clear',
    defaultTimeOfDay: 15.8,
    bridgeFraction: 0.48,
    hasHayBales: false,
    sheepFlockCount: 0,
    birdCount: 18,
    waterBody: null,
    checkpointLabels: [
      'MIDTOWN',
      'BROWNSTONE',
      'PLAZA',
      'BROADWAY',
      'HARBOR',
      'MARKET',
      'PARKWAY',
      'FINISH',
    ],
    controlPoints: [
      // Crisp metropolitan criterium loop: fast avenues, 90° downtown corners & a boulevard chicane
      { x: 0, z: 50, y: 1.0, zone: 'Midtown Avenue', wallL: false, wallR: false },
      { x: 0, z: -40, y: 1.0, zone: 'Midtown Avenue', wallL: false, wallR: false },
      { x: 2, z: -135, y: 1.4, zone: 'Brownstone Row', wallL: false, wallR: false },
      { x: 24, z: -215, y: 2.0, zone: 'Brownstone Row', wallL: false, wallR: false },
      { x: 96, z: -245, y: 2.4, zone: 'Financial Plaza', wallL: false, wallR: false },
      { x: 188, z: -242, y: 2.1, zone: 'Financial Plaza', wallL: false, wallR: false },
      { x: 262, z: -206, y: 1.6, zone: 'Broadway Corner', wallL: false, wallR: false },
      { x: 286, z: -128, y: 1.2, zone: 'Broadway Corner', wallL: false, wallR: false },
      { x: 274, z: -38, y: 1.0, zone: 'Harbor Boulevard', wallL: false, wallR: false },
      { x: 246, z: 46, y: 1.2, zone: 'Harbor Boulevard', wallL: false, wallR: false },
      { x: 204, z: 122, y: 1.5, zone: 'Market Square', wallL: false, wallR: false },
      { x: 136, z: 174, y: 1.7, zone: 'Market Square', wallL: false, wallR: false },
      { x: 56, z: 182, y: 1.4, zone: 'Central Park Edge', wallL: false, wallR: false },
      { x: -6, z: 148, y: 1.1, zone: 'Central Park Edge', wallL: false, wallR: false },
      { x: -8, z: 98, y: 1.0, zone: 'Midtown Avenue', wallL: false, wallR: false },
    ],
    palette: {
      meadow: '#6e7378', // Paved concrete urban blocks & plazas
      clover: '#5a7852', // Pocket park turf strips
      wheat: '#808488', // Sidewalk concrete aggregate
      woodland: '#4d6f44', // Boulevard park canopy beds
      fell: '#5c6168',
      rock: '#43484f',
      treeCanopies: ['#488b3a', '#5ca342', '#3d7a34', '#69ad48', '#4b863e'],
      treeCrownBoost: '#8ad457',
      tallSageTint: '#63a64c',
      tallCrownSunTint: '#9ede66',
      distantPineTint: [0.74, 0.78, 0.84],
      bushHueRange: [0.26, 0.34],
      bushSaturation: 0.46,
      bushLightnessRange: [0.28, 0.38],
      flowerPalette: ['#ffffff', '#ffd857', '#f07167', '#a6d8ff', '#ffe9a8'],
      stoneWallTint: '#c8cdd2',
      waterShallow: '#3c7a96',
      waterDeep: '#1d445c',
      birdColor: '#66707a', // Urban pigeons & harbor gulls
      birdWingTipColor: '#2c333a',
    },
  },

  winter: {
    id: 'winter',
    name: 'Alpine Winter Valley',
    shortName: 'Winter',
    subtitle: 'Snowy pine valley, frozen lake & cabins',
    defaultWeather: 'clear',
    defaultTimeOfDay: 10.2,
    bridgeFraction: 0.52,
    hasHayBales: false,
    sheepFlockCount: 0,
    birdCount: 8,
    waterBody: {
      kind: 'frozen_lake',
      centerX: 132,
      centerZ: -28,
      width: 176,
      depth: 196,
      waterLevelY: 1.0,
    },
    checkpointLabels: [
      'PINECREST',
      'TARN',
      'SPRUCE',
      'GLACIER',
      'LANTERN',
      'CHALET',
      'FROST',
      'VILLAGE',
    ],
    controlPoints: [
      // Cozy alpine valley loop circling the frozen central lake, climbing snow-clad pine ridges & passing lantern-lit cabin hamlets
      { x: 0, z: 46, y: 2.6, zone: 'Pinecrest Village', wallL: true, wallR: false },
      { x: -2, z: -26, y: 2.4, zone: 'Pinecrest Village', wallL: true, wallR: false },
      { x: 10, z: -108, y: 4.8, zone: 'Frozen Tarn Shore', wallL: true, wallR: false },
      { x: 46, z: -188, y: 9.2, zone: 'Spruce Ridge Climb', wallL: false, wallR: false },
      { x: 118, z: -248, y: 14.4, zone: 'Spruce Ridge Climb', wallL: true, wallR: false },
      { x: 204, z: -260, y: 16.2, zone: 'Glacier Overlook', wallL: true, wallR: true },
      { x: 282, z: -212, y: 13.6, zone: 'Glacier Overlook', wallL: true, wallR: true },
      { x: 312, z: -128, y: 9.4, zone: 'Lantern Hollow', wallL: false, wallR: true },
      { x: 292, z: -38, y: 5.6, zone: 'Lantern Hollow', wallL: false, wallR: true },
      { x: 252, z: 48, y: 3.4, zone: 'Chalet Brook', wallL: false, wallR: false },
      { x: 198, z: 126, y: 2.6, zone: 'Chalet Brook', wallL: false, wallR: false },
      { x: 138, z: 184, y: 4.2, zone: 'Frostwall Bend', wallL: true, wallR: true },
      { x: 64, z: 186, y: 4.6, zone: 'Frostwall Bend', wallL: true, wallR: true },
      { x: 2, z: 138, y: 3.4, zone: 'Pinecrest Village', wallL: true, wallR: true },
      { x: -6, z: 92, y: 2.8, zone: 'Pinecrest Village', wallL: true, wallR: true },
    ],
    palette: {
      meadow: '#ebf3fa', // Powdery fresh valley snow
      clover: '#dde9f4', // Cool blue-shaded alpine snowdrifts
      wheat: '#f4f8fc', // Sunlit crisp snowfields
      woodland: '#cfdeec', // Spruce-shaded snow floor
      fell: '#b8cade', // High alpine snow & glacier shadow
      rock: '#4e5b68', // Exposed winter granite crags
      treeCanopies: ['#1c4534', '#23533f', '#17382b', '#2b5e48', '#204c3a'],
      treeCrownBoost: '#edf6ff',
      tallSageTint: '#8da5b9',
      tallCrownSunTint: '#f2f7fc',
      distantPineTint: [0.88, 0.94, 1.0],
      bushHueRange: [0.54, 0.59], // Frost-dusted spruce & blue juniper shrubs
      bushSaturation: 0.16,
      bushLightnessRange: [0.58, 0.76],
      flowerPalette: ['#f0f6fc', '#dceaf7', '#ffffff', '#cfe2f2', '#e8f1fa'],
      stoneWallTint: '#c8d4e0', // Frost-dusted alpine stone walls
      waterShallow: '#a2cde8', // Translucent glacier ice edge
      waterDeep: '#4d82a8', // Deep crystalline frozen lake blue
      birdColor: '#29323b',
      birdWingTipColor: '#151a20',
    },
  },

  test: {
    id: 'test',
    name: 'FTP Workout Test Route',
    shortName: 'Test Route',
    subtitle: 'Straight FTP% workout road · 0% to 25% zone climbs',
    defaultWeather: 'clear',
    defaultTimeOfDay: 11.0,
    bridgeFraction: 0.99,
    hasHayBales: false,
    sheepFlockCount: 0,
    birdCount: 12,
    waterBody: null,
    checkpointLabels: [
      'WARMUP',
      'SPRINTS',
      'ENDURANCE',
      'THRESHOLD',
      'VO2 SET 1',
      'VO2 SET 2',
      'VO2 SET 3',
      'FINISH',
    ],
    controlPoints: [
      // Reference straight-line nodes along -Z (actual workout elevation curve is generated in track.ts)
      { x: 0, z: 40, y: 2.0, zone: 'Z1 (0%) · Warmup', wallL: false, wallR: false },
      { x: 0, z: -1560, y: 2.0, zone: 'Z5+ (25%) · Sprints', wallL: false, wallR: false },
      { x: 0, z: -2680, y: 72.0, zone: 'Z1 (0%) · Easy Spin', wallL: false, wallR: false },
      { x: 0, z: -3880, y: 99.0, zone: 'Z2 (4%) · Endurance', wallL: false, wallR: false },
      { x: 0, z: -5880, y: 134.0, zone: 'Z3 (8%) · Ramp', wallL: false, wallR: false },
      { x: 0, z: -6290, y: 195.0, zone: 'Z4 (15%) · Threshold', wallL: false, wallR: false },
      { x: 0, z: -7890, y: 195.0, zone: 'Z1 (0%) · Recovery', wallL: false, wallR: false },
      { x: 0, z: -11710, y: 349.0, zone: 'Z5+ (25%) · VO2 Set 1', wallL: false, wallR: false },
      { x: 0, z: -13310, y: 349.0, zone: 'Z1 (0%) · Rest', wallL: false, wallR: false },
      { x: 0, z: -17130, y: 503.0, zone: 'Z5+ (25%) · VO2 Set 2', wallL: false, wallR: false },
      { x: 0, z: -18730, y: 503.0, zone: 'Z1 (0%) · Rest', wallL: false, wallR: false },
      { x: 0, z: -22550, y: 657.0, zone: 'Z5+ (25%) · VO2 Set 3', wallL: false, wallR: false },
      { x: 0, z: -24490, y: 693.0, zone: 'Z2 (4%) · Cooldown', wallL: false, wallR: false },
    ],
    palette: {
      meadow: '#6eb554',
      clover: '#5a9e48',
      wheat: '#c7be6a',
      woodland: '#3c743a',
      fell: '#5c7260',
      rock: '#49545c',
      treeCanopies: ['#357e3a', '#449442', '#2c6b32', '#52a148', '#38823c'],
      treeCrownBoost: '#8ad45b',
      tallSageTint: '#599e52',
      tallCrownSunTint: '#a0db66',
      distantPineTint: [0.85, 0.96, 0.9],
      bushHueRange: [0.27, 0.34],
      bushSaturation: 0.48,
      bushLightnessRange: [0.29, 0.4],
      flowerPalette: ['#ffffff', '#ffe047', '#9dd8ff', '#fff4a8', '#f5a8c8'],
      stoneWallTint: '#d8dee2',
      waterShallow: '#48a4c2',
      waterDeep: '#1d5d7e',
      birdColor: '#2c353d',
      birdWingTipColor: '#1b2228',
    },
  },
};

export function getBiomeDefinition(routeId: RouteId): BiomeDefinition {
  return BIOME_CATALOG[routeId] ?? BIOME_CATALOG[DEFAULT_ROUTE_ID];
}
