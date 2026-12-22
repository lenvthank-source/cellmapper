import type {
  BandInfo,
  CellRecord,
  OperatorInfo,
  RadioTech,
} from '../types/telecom';

/* -------------------------------------------------------------------------- */
/*  MCC / MNC operator registry                                                */
/* -------------------------------------------------------------------------- */

interface OperatorDefinition {
  mcc: number;
  mncs: number[];
  name: string;
  shortName: string;
  color: string;
  brand: string;
  circles?: Record<number, string>;
  defaultCircle: string;
  /** Retired/merged brand such as Aircel or Uninor. */
  historical?: boolean;
}

const jioCircles: Record<number, string> = {
  840: 'West Bengal',
  854: 'Andhra Pradesh',
  855: 'Assam',
  856: 'Bihar',
  857: 'Gujarat',
  858: 'Haryana',
  859: 'Himachal Pradesh',
  860: 'Jammu & Kashmir',
  861: 'Karnataka',
  862: 'Kerala',
  863: 'Madhya Pradesh',
  864: 'Maharashtra',
  865: 'North East',
  866: 'Odisha',
  867: 'Punjab',
  868: 'Rajasthan',
  869: 'Tamil Nadu (incl. Chennai)',
  870: 'Uttar Pradesh (West)',
  871: 'Uttar Pradesh (East)',
  872: 'Delhi NCR',
  873: 'Kolkata',
  874: 'Mumbai',
};

/**
 * Legacy Reliance Communications (RCom) used 2-digit MNCs long before Jio's
 * 3-digit 854–874 range. OpenCelliD still reports old 2G/3G cells on them, so
 * mapping them avoids mislabelling those towers as "Unmapped Indian operator".
 * Circle assignments follow the public MCC/MNC tables for India.
 */
const reliance405Circles: Record<number, string> = {
  1: 'Andhra Pradesh & Telangana',
  3: 'Bihar',
  4: 'Chennai',
  5: 'Delhi NCR',
  6: 'Gujarat',
  7: 'Haryana',
  8: 'Himachal Pradesh',
  9: 'Jammu & Kashmir',
  10: 'Karnataka',
  11: 'Kerala',
  12: 'Kolkata',
  13: 'Maharashtra & Goa',
  14: 'Madhya Pradesh',
  15: 'Mumbai',
  17: 'Odisha',
  18: 'Punjab',
  19: 'Rajasthan',
  20: 'Tamil Nadu',
  21: 'Uttar Pradesh (East)',
  22: 'Uttar Pradesh (West)',
  23: 'West Bengal',
};

const reliance404Circles: Record<number, string> = {
  9: 'Assam',
  18: 'Himachal Pradesh',
  36: 'Bihar & Jharkhand',
  50: 'North East',
  52: 'Odisha',
  67: 'Madhya Pradesh & Chhattisgarh',
  83: 'Kolkata',
  85: 'West Bengal',
};

type CircleEntry = [mnc: number, circle: string];
const circleMap = (entries: CircleEntry[]): Record<number, string> => Object.fromEntries(entries);

const airtel404Circles = circleMap([
  [2, 'Punjab'], [3, 'Himachal Pradesh'], [10, 'Delhi NCR'], [16, 'North East'],
  [31, 'Kolkata'], [40, 'Chennai'], [45, 'Karnataka'], [49, 'Andhra Pradesh & Telangana'],
  [70, 'Rajasthan'], [90, 'Maharashtra'], [92, 'Mumbai'], [93, 'Madhya Pradesh'],
  [94, 'Tamil Nadu'], [95, 'Kerala'], [96, 'Haryana'], [97, 'Uttar Pradesh (West)'],
  [98, 'Gujarat'],
]);
const airtel405Circles = circleMap([
  [51, 'West Bengal'], [52, 'Bihar & Jharkhand'], [53, 'Odisha'],
  [54, 'Uttar Pradesh (East)'], [55, 'Jammu & Kashmir'], [56, 'Assam'],
]);

const bsnlAllCircles = circleMap([
  [34, 'Haryana'], [38, 'Assam'], [51, 'Himachal Pradesh'], [53, 'Punjab'],
  [54, 'Uttar Pradesh (West)'], [55, 'Uttar Pradesh (East)'], [57, 'Gujarat'],
  [58, 'Madhya Pradesh & Chhattisgarh'], [59, 'Rajasthan'], [62, 'Jammu & Kashmir'],
  [64, 'Chennai'], [66, 'Maharashtra & Goa'], [68, 'Delhi NCR'], [69, 'Mumbai'],
  [71, 'Karnataka (Bengaluru)'], [72, 'Kerala'], [73, 'Andhra Pradesh & Telangana'],
  [74, 'West Bengal'], [75, 'Jharkhand'], [76, 'Odisha'], [77, 'North East'],
  [79, 'Andaman & Nicobar'], [80, 'Tamil Nadu'], [81, 'Kolkata'],
]);

const aircel404Circles = circleMap([
  [17, 'West Bengal'], [25, 'Bihar'], [28, 'Odisha'], [29, 'Assam'],
  [35, 'Himachal Pradesh'], [37, 'Jammu & Kashmir'], [41, 'Chennai'],
  [42, 'Tamil Nadu'], [91, 'Kolkata'],
]);
const aircel405Circles = circleMap([
  [800, 'Delhi NCR'], [801, 'Andhra Pradesh & Telangana'], [802, 'Gujarat'],
  [803, 'Karnataka'], [804, 'Maharashtra & Goa'], [805, 'Mumbai'],
  [806, 'Rajasthan'], [807, 'Haryana'], [808, 'Madhya Pradesh'], [809, 'Kerala'],
  [810, 'Uttar Pradesh (East)'], [811, 'Uttar Pradesh (West)'], [812, 'Punjab'],
]);

const uninorCircles = circleMap([
  [818, 'Uttar Pradesh (West)'], [819, 'Andhra Pradesh & Telangana'], [820, 'Karnataka'],
  [821, 'Kerala'], [822, 'Kolkata'], [844, 'Delhi NCR'], [875, 'Assam'],
  [880, 'West Bengal'], [927, 'Gujarat'], [929, 'Maharashtra'],
]);

const tataDocomoCircles = circleMap([
  [25, 'Andhra Pradesh & Telangana'], [26, 'Assam'], [27, 'Bihar & Jharkhand'],
  [28, 'Chennai'], [29, 'Delhi'], [30, 'Gujarat'], [31, 'Haryana'],
  [32, 'Himachal Pradesh'], [33, 'Jammu & Kashmir'], [34, 'Karnataka'],
  [35, 'Kerala'], [36, 'Kolkata'], [37, 'Maharashtra & Goa'],
  [38, 'Madhya Pradesh'], [39, 'Mumbai'], [41, 'Odisha'], [42, 'Punjab'],
  [43, 'Rajasthan'], [44, 'Tamil Nadu incl. Chennai'], [45, 'Uttar Pradesh (East)'],
  [46, 'Uttar Pradesh (West) & Uttarakhand'], [47, 'West Bengal'],
]);

const idea404Circles = circleMap([
  [4, 'Delhi NCR'], [7, 'Andhra Pradesh & Telangana'], [12, 'Haryana'], [14, 'Punjab'],
  [19, 'Kerala'], [22, 'Maharashtra & Goa'], [24, 'Gujarat'], [44, 'Karnataka'],
  [56, 'Uttar Pradesh (West)'], [78, 'Madhya Pradesh & Chhattisgarh'],
  [82, 'Himachal Pradesh'], [87, 'Rajasthan'], [89, 'Uttar Pradesh (East)'],
]);
const idea405Circles = circleMap([
  [70, 'Bihar & Jharkhand'], [750, 'Jammu & Kashmir'], [799, 'Mumbai'],
  [845, 'Assam'], [846, 'Jammu & Kashmir'], [847, 'Karnataka'], [848, 'Kolkata'],
  [849, 'North East'], [850, 'Odisha'], [851, 'Punjab'], [852, 'Tamil Nadu'],
  [853, 'West Bengal'], [908, 'Andhra Pradesh & Telangana'], [909, 'Delhi'],
  [910, 'Haryana'], [911, 'Maharashtra'],
]);

const vodafone404Circles = circleMap([
  [1, 'Haryana'], [5, 'Gujarat'], [13, 'Andhra Pradesh & Telangana'],
  [15, 'Uttar Pradesh (East)'], [27, 'Maharashtra & Goa'], [30, 'Kolkata'],
  [43, 'Tamil Nadu'], [46, 'Kerala'], [60, 'Rajasthan'], [84, 'Chennai'],
  [86, 'Karnataka'], [88, 'Punjab'],
]);
const vodafone405Circles = circleMap([
  [66, 'Uttar Pradesh (West)'], [67, 'West Bengal'],
  [751, 'Assam'], [752, 'Bihar & Jharkhand'], [753, 'Odisha'],
  [754, 'Himachal Pradesh'], [755, 'North East'], [756, 'Madhya Pradesh & Chhattisgarh'],
]);

/**
 * MCC 404/405 assignments follow the public mcc-mnc.org India tables. Legacy
 * brands are deliberately kept: community databases still report their PLMN
 * codes long after a shutdown or merger.
 */
const OPERATOR_DEFINITIONS: OperatorDefinition[] = [
  {
    mcc: 405,
    mncs: [840, ...Array.from({ length: 21 }, (_, i) => 854 + i)], // 840, 854–874
    name: 'Reliance Jio Infocomm',
    shortName: 'Jio',
    // Brightened brand blue so markers stand out on pitch-black AMOLED maps.
    color: '#2563EB',
    brand: 'Jio',
    circles: jioCircles,
    defaultCircle: 'India (circle unmapped)',
  },
  {
    mcc: 405,
    mncs: [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23],
    name: 'Reliance Communications (legacy)',
    shortName: 'Reliance',
    // Orange distinguishes legacy RCom cells from Jio's blue without implying
    // that these 2G/3G records belong to the current Jio network.
    color: '#F97316',
    brand: 'Reliance',
    circles: reliance405Circles,
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 404,
    mncs: [9, 18, 36, 50, 52, 67, 83, 85],
    name: 'Reliance Communications (legacy)',
    shortName: 'Reliance',
    color: '#F97316',
    brand: 'Reliance',
    circles: reliance404Circles,
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 404,
    mncs: [2, 3, 10, 16, 31, 40, 45, 49, 70, 90, 92, 93, 94, 95, 96, 97, 98],
    name: 'Bharti Airtel',
    shortName: 'Airtel',
    color: '#E40000',
    brand: 'Airtel',
    circles: airtel404Circles,
    defaultCircle: 'India (circle unmapped)',
  },
  {
    mcc: 405,
    mncs: [51, 52, 53, 54, 55, 56],
    name: 'Bharti Airtel',
    shortName: 'Airtel',
    color: '#E40000',
    brand: 'Airtel',
    circles: airtel405Circles,
    defaultCircle: 'India (circle unmapped)',
  },
  {
    mcc: 404,
    mncs: [11, 20],
    name: 'Vodafone Idea',
    shortName: 'Vi',
    // Magenta keeps Vi distinct from Airtel's red while echoing its gradient brand.
    color: '#D946EF',
    brand: 'Vi',
    circles: circleMap([[11, 'Delhi NCR'], [20, 'Mumbai']]),
    defaultCircle: 'India (circle unmapped)',
  },
  {
    mcc: 404,
    mncs: [
      34, 38, 51, 53, 54, 55, 57, 58, 59, 62, 64, 66, 68, 69, 71, 72, 73, 74, 75, 76, 77, 79, 80, 81,
    ],
    name: 'BSNL / MTNL',
    shortName: 'BSNL',
    color: '#00A651',
    brand: 'BSNL',
    circles: bsnlAllCircles,
    defaultCircle: 'India (circle unmapped)',
  },
  /* Retired Indian brands below are still present in community cell databases.
     Keeping their real names makes old rows readable instead of "Other IN". */
  {
    mcc: 404,
    mncs: [17, 25, 28, 29, 35, 37, 41, 42, 91],
    name: 'Aircel (discontinued)',
    shortName: 'Aircel',
    color: '#E11D48',
    brand: 'Aircel',
    circles: aircel404Circles,
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 405,
    mncs: Array.from({ length: 13 }, (_, i) => 800 + i), // 800–812
    name: 'Aircel (discontinued)',
    shortName: 'Aircel',
    color: '#E11D48',
    brand: 'Aircel',
    circles: aircel405Circles,
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 405,
    mncs: [818, 819, 820, 821, 822, 844, 875, 880, 927, 929],
    name: 'Uninor (merged into Tata)',
    shortName: 'Uninor',
    color: '#A855F7',
    brand: 'Uninor',
    circles: uninorCircles,
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 405,
    mncs: Array.from({ length: 23 }, (_, i) => 25 + i).filter((mnc) => mnc !== 40), // 025–047
    name: 'Tata Docomo (merged into Airtel)',
    shortName: 'Tata',
    color: '#0EA5E9',
    brand: 'Tata Docomo',
    circles: tataDocomoCircles,
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 404,
    mncs: [48],
    name: 'Dishnet Wireless (Tata, discontinued)',
    shortName: 'Dishnet',
    color: '#0EA5E9',
    brand: 'Tata',
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 404,
    mncs: [4, 7, 12, 14, 19, 22, 24, 44, 56, 78, 82, 87, 89],
    name: 'Idea Cellular (now Vi)',
    shortName: 'Idea',
    color: '#F59E0B',
    brand: 'Idea',
    circles: idea404Circles,
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 405,
    mncs: [70, 750, 799, 845, 846, 847, 848, 849, 850, 851, 852, 853, 908, 909, 910, 911],
    name: 'Idea Cellular (now Vi)',
    shortName: 'Idea',
    color: '#F59E0B',
    brand: 'Idea',
    circles: idea405Circles,
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 404,
    mncs: [1, 5, 13, 15, 27, 30, 43, 46, 60, 84, 86, 88],
    name: 'Vodafone India (now Vi)',
    shortName: 'Vodafone',
    color: '#FB7185',
    brand: 'Vodafone',
    circles: vodafone404Circles,
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 405,
    mncs: [66, 67, 751, 752, 753, 754, 755, 756],
    name: 'Vodafone India (now Vi)',
    shortName: 'Vodafone',
    color: '#FB7185',
    brand: 'Vodafone',
    circles: vodafone405Circles,
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 404,
    mncs: [21],
    name: 'Loop Mobile (discontinued)',
    shortName: 'Loop',
    color: '#94A3B8',
    brand: 'Loop',
    circles: circleMap([[21, 'Mumbai']]),
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 405,
    mncs: [881],
    name: 'S Tel (discontinued)',
    shortName: 'S Tel',
    color: '#14B8A6',
    brand: 'S Tel',
    circles: circleMap([[881, 'Assam']]),
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 405,
    mncs: [912, 913, 914, 917],
    name: 'Etisalat DB / Cheers (discontinued)',
    shortName: 'Cheers',
    color: '#84CC16',
    brand: 'Etisalat DB',
    circles: circleMap([
      [912, 'Andhra Pradesh & Telangana'], [913, 'Delhi NCR'],
      [914, 'Gujarat'], [917, 'Kerala'],
    ]),
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  {
    mcc: 405,
    mncs: [824, 827, 834],
    name: 'Videocon Datacom (discontinued)',
    shortName: 'Videocon',
    color: '#F97316',
    brand: 'Videocon',
    circles: circleMap([
      [824, 'Assam'], [827, 'Gujarat'], [834, 'Madhya Pradesh'],
    ]),
    defaultCircle: 'India (circle unmapped)',
    historical: true,
  },
  // Global fallback entries — extend this list as needed.
  {
    mcc: 310,
    mncs: [150, 410, 260],
    name: 'United States carrier',
    shortName: 'US',
    color: '#6366f1',
    brand: 'Global',
    defaultCircle: 'United States',
  },
  {
    mcc: 234,
    mncs: [10, 15],
    name: 'United Kingdom carrier',
    shortName: 'UK',
    color: '#8b5cf6',
    brand: 'Global',
    defaultCircle: 'United Kingdom',
  },
  {
    mcc: 460,
    mncs: [0, 1, 2],
    name: 'China carrier',
    shortName: 'CN',
    color: '#f59e0b',
    brand: 'Global',
    defaultCircle: 'China',
  },
  {
    mcc: 208,
    mncs: [1, 10, 15],
    name: 'France carrier',
    shortName: 'FR',
    color: '#14b8a6',
    brand: 'Global',
    defaultCircle: 'France',
  },
];

const OPERATOR_LOOKUP = new Map<string, OperatorInfo>();
for (const def of OPERATOR_DEFINITIONS) {
  for (const mnc of def.mncs) {
    const key = `${def.mcc}-${mnc}`;
    OPERATOR_LOOKUP.set(key, {
      key,
      mcc: def.mcc,
      mnc,
      name: def.name,
      shortName: def.shortName,
      color: def.color,
      brand: def.brand,
      circle: def.circles?.[mnc] ?? def.defaultCircle,
      historical: def.historical ?? false,
    });
  }
}

const FALLBACK_COLORS = [
  '#64748b',
  '#0ea5e9',
  '#f97316',
  '#a855f7',
  '#14b8a6',
  '#e11d48',
  '#84cc16',
];

const operatorKey = (mcc: number, mnc: number): string => `${mcc}-${mnc}`;

export function getOperator(mcc: number, mnc: number): OperatorInfo {
  const key = operatorKey(mcc, mnc);
  const known = OPERATOR_LOOKUP.get(key);
  if (known) return known;
  const hash = Array.from(key).reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const isIndian = mcc === 404 || mcc === 405;
  return {
    key,
    mcc,
    mnc,
    name: isIndian ? `Unmapped Indian operator (${key})` : `Operator ${key}`,
    shortName: isIndian ? 'Other IN' : key,
    color: FALLBACK_COLORS[hash % FALLBACK_COLORS.length],
    brand: 'Unmapped',
    circle: isIndian ? 'India (circle unmapped)' : 'Circle unknown',
    historical: false,
  };
}

export const PRIMARY_OPERATORS: OperatorInfo[] = [
  getOperator(405, 872),
  getOperator(404, 10),
  getOperator(404, 11),
  getOperator(404, 68),
];

/* -------------------------------------------------------------------------- */
/*  Radio / frequency band decoding                                           */
/* -------------------------------------------------------------------------- */

interface LteBandDefinition {
  id: string;
  min: number;
  max: number;
  dlStart: number;
  duplex: BandInfo['duplex'];
  maxBandwidthMHz: number;
  typicalBandwidthMHz: number;
}

/** Downlink EARFCN ranges from 3GPP TS 36.101. */
const LTE_BANDS: LteBandDefinition[] = [
  { id: 'B1', min: 0, max: 599, dlStart: 2100, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 20 },
  { id: 'B2', min: 600, max: 1199, dlStart: 1930, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 20 },
  { id: 'B3', min: 1200, max: 1949, dlStart: 1805, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 20 },
  { id: 'B4', min: 1950, max: 2399, dlStart: 2110, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 20 },
  { id: 'B5', min: 2400, max: 2649, dlStart: 869, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 10 },
  { id: 'B7', min: 2750, max: 3449, dlStart: 2620, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 20 },
  { id: 'B8', min: 3450, max: 3799, dlStart: 925, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 10 },
  { id: 'B20', min: 5800, max: 5999, dlStart: 791, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 10 },
  { id: 'B28', min: 9260, max: 9660, dlStart: 758, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 10 },
  { id: 'B38', min: 37750, max: 38249, dlStart: 2570, duplex: 'TDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 20 },
  { id: 'B40', min: 38600, max: 38999, dlStart: 2300, duplex: 'TDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 20 },
  { id: 'B41', min: 39600, max: 43039, dlStart: 2496, duplex: 'TDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 20 },
];

interface NrBandDefinition {
  id: string;
  min: number;
  max: number;
  nominalMHz: number;
  duplex: BandInfo['duplex'];
  maxBandwidthMHz: number;
  typicalBandwidthMHz: number;
}

/** Downlink NR-ARFCN ranges from 3GPP TS 38.104 Table 5.4.2.3-1. */
const NR_BANDS: NrBandDefinition[] = [
  { id: 'n28', min: 151600, max: 160600, nominalMHz: 700, duplex: 'FDD', maxBandwidthMHz: 30, typicalBandwidthMHz: 20 },
  { id: 'n20', min: 158200, max: 164200, nominalMHz: 800, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 10 },
  { id: 'n8', min: 185000, max: 192000, nominalMHz: 900, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 10 },
  { id: 'n5', min: 173800, max: 178800, nominalMHz: 850, duplex: 'FDD', maxBandwidthMHz: 20, typicalBandwidthMHz: 10 },
  { id: 'n3', min: 361000, max: 376000, nominalMHz: 1800, duplex: 'FDD', maxBandwidthMHz: 40, typicalBandwidthMHz: 20 },
  { id: 'n2', min: 386000, max: 398000, nominalMHz: 1900, duplex: 'FDD', maxBandwidthMHz: 40, typicalBandwidthMHz: 20 },
  { id: 'n1', min: 422000, max: 434000, nominalMHz: 2100, duplex: 'FDD', maxBandwidthMHz: 50, typicalBandwidthMHz: 20 },
  { id: 'n40', min: 460000, max: 480000, nominalMHz: 2300, duplex: 'TDD', maxBandwidthMHz: 50, typicalBandwidthMHz: 40 },
  { id: 'n41', min: 499200, max: 537999, nominalMHz: 2600, duplex: 'TDD', maxBandwidthMHz: 100, typicalBandwidthMHz: 40 },
  { id: 'n78', min: 620000, max: 653333, nominalMHz: 3500, duplex: 'TDD', maxBandwidthMHz: 100, typicalBandwidthMHz: 100 },
  { id: 'n77', min: 620000, max: 680000, nominalMHz: 3700, duplex: 'TDD', maxBandwidthMHz: 100, typicalBandwidthMHz: 100 },
  { id: 'n79', min: 693334, max: 733333, nominalMHz: 4900, duplex: 'TDD', maxBandwidthMHz: 100, typicalBandwidthMHz: 100 },
  { id: 'n258', min: 2016667, max: 2066666, nominalMHz: 26000, duplex: 'TDD', maxBandwidthMHz: 400, typicalBandwidthMHz: 100 },
];

/** 3GPP TS 38.104 §5.4.2.1 global frequency raster. */
export function nrArfcnToMHz(nrarfcn: number): number {
  if (nrarfcn < 600_000) return nrarfcn * 0.005;
  if (nrarfcn <= 2_016_666) return 3000 + (nrarfcn - 600_000) * 0.015;
  return 24_250.08 + (nrarfcn - 2_016_667) * 0.06;
}

export function earfcnToMHz(earfcn: number, band?: LteBandDefinition): number {
  if (!band) return earfcn * 0.1;
  return band.dlStart + (earfcn - band.min) * 0.1;
}

export function decodeLteBand(earfcn: number): BandInfo | null {
  const band = LTE_BANDS.find((b) => earfcn >= b.min && earfcn <= b.max);
  if (!band) return null;
  return {
    id: band.id,
    label: `${band.id} · ${Math.round(earfcnToMHz(earfcn, band))} MHz ${band.duplex}`,
    radio: 'LTE',
    frequencyMHz: Math.round(earfcnToMHz(earfcn, band) * 10) / 10,
    duplex: band.duplex,
    channelBandwidthMHz: band.typicalBandwidthMHz,
    maxBandwidthMHz: band.maxBandwidthMHz,
  };
}

export function decodeNrBand(nrarfcn: number): BandInfo | null {
  const band = NR_BANDS.find((b) => nrarfcn >= b.min && nrarfcn <= b.max);
  if (!band) return null;
  const frequency = nrArfcnToMHz(nrarfcn);
  return {
    id: band.id,
    label: `${band.id} · ${Math.round(frequency)} MHz ${band.duplex}`,
    radio: 'NR',
    frequencyMHz: Math.round(frequency * 100) / 100,
    duplex: band.duplex,
    channelBandwidthMHz: band.typicalBandwidthMHz,
    maxBandwidthMHz: band.maxBandwidthMHz,
  };
}

const LEGACY_BANDS: Record<string, BandInfo> = {
  U1: {
    id: 'U1',
    label: 'UMTS B1 · 2100 MHz FDD',
    radio: 'UMTS',
    frequencyMHz: 2100,
    duplex: 'FDD',
    channelBandwidthMHz: 5,
    maxBandwidthMHz: 5,
  },
  G9: {
    id: 'G9',
    label: 'GSM 900 · 900 MHz FDD',
    radio: 'GSM',
    frequencyMHz: 900,
    duplex: 'FDD',
    channelBandwidthMHz: 0.2,
    maxBandwidthMHz: 0.2,
  },
};

function operatorFallbackBand(mcc: number, mnc: number, radio: RadioTech): BandInfo {
  if (radio === 'NR') {
    // Jio's mid-band is the densest Indian 5G layer; Airtel/Vi lean on n78 too.
    const band = NR_BANDS.find((b) => b.id === (mcc === 404 ? 'n78' : 'n78'))!;
    return {
      id: band.id,
      label: `${band.id} · ${band.nominalMHz} MHz ${band.duplex}`,
      radio: 'NR',
      frequencyMHz: band.nominalMHz,
      duplex: band.duplex,
      channelBandwidthMHz: band.typicalBandwidthMHz,
      maxBandwidthMHz: band.maxBandwidthMHz,
      approximate: true,
    };
  }
  if (radio === 'LTE') {
    const bandId = mcc === 405 ? 'B40' : mnc === 11 || mnc === 4 || mnc === 20 ? 'B8' : 'B3';
    const def = LTE_BANDS.find((b) => b.id === bandId)!;
    return {
      id: def.id,
      label: `${def.id} · ${def.dlStart} MHz ${def.duplex}`,
      radio: 'LTE',
      frequencyMHz: def.dlStart,
      duplex: def.duplex,
      channelBandwidthMHz: def.typicalBandwidthMHz,
      maxBandwidthMHz: def.maxBandwidthMHz,
      approximate: true,
    };
  }
  return radio === 'UMTS' ? LEGACY_BANDS.U1 : LEGACY_BANDS.G9;
}

/** Resolve a band for a record, preferring explicit channel numbers. */
export function decodeBand(record: CellRecord): BandInfo {
  if (record.radio === 'NR' && record.nrarfcn != null) {
    return decodeNrBand(record.nrarfcn) ?? operatorFallbackBand(record.mcc, record.mnc, 'NR');
  }
  if (record.radio === 'LTE' && record.earfcn != null) {
    return decodeLteBand(record.earfcn) ?? operatorFallbackBand(record.mcc, record.mnc, 'LTE');
  }
  return operatorFallbackBand(record.mcc, record.mnc, record.radio);
}

export const BAND_OPTIONS: Array<{ id: string; label: string; radio: RadioTech }> = [
  { id: 'n78', label: 'n78 · 3500 MHz', radio: 'NR' },
  { id: 'n28', label: 'n28 · 700 MHz', radio: 'NR' },
  { id: 'n258', label: 'n258 · 26 GHz', radio: 'NR' },
  { id: 'B40', label: 'B40 · 2300 MHz', radio: 'LTE' },
  { id: 'B3', label: 'B3 · 1800 MHz', radio: 'LTE' },
  { id: 'B5', label: 'B5 · 850 MHz', radio: 'LTE' },
  { id: 'B8', label: 'B8 · 900 MHz', radio: 'LTE' },
  { id: 'B1', label: 'B1 · 2100 MHz', radio: 'LTE' },
  { id: 'U1', label: 'U1 · 2100 MHz', radio: 'UMTS' },
  { id: 'G9', label: 'G9 · 900 MHz', radio: 'GSM' },
];

export function radioDisplayName(radio: RadioTech): string {
  switch (radio) {
    case 'NR':
      return '5G NR';
    case 'LTE':
      return '4G LTE';
    case 'UMTS':
      return '3G UMTS';
    case 'GSM':
      return '2G GSM';
  }
}

export function parseRadio(raw: unknown): RadioTech {
  const value = String(raw ?? '').toLowerCase();
  if (value.includes('nr') || value.includes('5g')) return 'NR';
  if (value.includes('lte') || value.includes('4g')) return 'LTE';
  if (value.includes('umts') || value.includes('wcdma') || value.includes('3g')) return 'UMTS';
  return 'GSM';
}

export interface OperatorBandPlausibility {
  plausible: boolean;
  /** Short reason used when an undated row is hidden as likely stale. */
  reason?: string;
}

/** LTE bands Jio actually holds in India (850/B5, 1800/B3, 2300/B40). */
const JIO_LTE_BANDS = new Set(['B3', 'B5', 'B40']);
/** 5G bands Jio holds in India (700/n28, 800/n5, 1800/n3, 3300-3500/n78, 26 GHz/n258). */
const JIO_NR_BANDS = new Set(['n28', 'n78', 'n77', 'n5', 'n3', 'n258']);

/**
 * Conservative operator/technology/band plausibility check for Indian
 * networks. It is only applied to rows with no timestamp: a live OpenCelliD
 * response carries no date, so community databases can return retired
 * technologies years after they were switched off.
 *
 * BSNL is deliberately left unrestricted because its 2G/3G/4G mix varies by
 * circle and is less certain; retired PLMNs are handled separately from the
 * cell's MCC/MNC.
 */
export function checkOperatorBandPlausibility(
  operator: OperatorInfo,
  radio: RadioTech,
  bandId: string,
): OperatorBandPlausibility {
  if (operator.brand === 'Jio') {
    if (radio === 'GSM') return { plausible: false, reason: 'Jio never operated 2G GSM' };
    if (radio === 'UMTS') return { plausible: false, reason: 'Jio never operated 3G UMTS' };
    if (radio === 'LTE' && !JIO_LTE_BANDS.has(bandId)) {
      return { plausible: false, reason: `Jio LTE does not use band ${bandId} in India` };
    }
    if (radio === 'NR' && !JIO_NR_BANDS.has(bandId)) {
      return { plausible: false, reason: `Jio 5G does not use band ${bandId} in India` };
    }
  } else if (operator.brand === 'Airtel') {
    if (radio === 'UMTS') return { plausible: false, reason: 'Airtel shut down 3G UMTS in 2020' };
  } else if (operator.brand === 'Vi') {
    if (radio === 'UMTS') return { plausible: false, reason: 'Vi completed its 3G UMTS shutdown in 2022' };
  }
  return { plausible: true };
}

/* -------------------------------------------------------------------------- */
/*  eNB / gNB and sector extraction                                           */
/* -------------------------------------------------------------------------- */

export const DEFAULT_GNB_BITS = 24;
const NR_CELL_ID_BITS = 36;

export interface NodeInfo {
  nodeId: string;
  nodeKind: 'gNB' | 'eNB' | 'Cell';
  sectorId: number;
  gnbBits: number | null;
}

export function extractNodeInfo(
  cellId: number,
  radio: RadioTech,
  gnbBits: number = DEFAULT_GNB_BITS,
): NodeInfo {
  if (radio === 'LTE') {
    return {
      nodeId: `enb-${Math.floor(cellId / 256)}`,
      nodeKind: 'eNB',
      sectorId: cellId % 256,
      gnbBits: null,
    };
  }
  if (radio === 'NR') {
    // 3GPP NCI is 36 bits: gNB = NCI >> (36 - gnbBits), cell = remaining LSBs.
    // JS bitwise operators are 32-bit, so use arithmetic for the 36-bit value.
    const bits = Math.max(22, Math.min(28, Math.round(gnbBits)));
    const nci = Math.abs(Math.trunc(cellId)) % 2 ** NR_CELL_ID_BITS;
    const cellBits = NR_CELL_ID_BITS - bits;
    const divisor = 2 ** cellBits;
    return {
      nodeId: `gnb-${Math.floor(nci / divisor)}`,
      nodeKind: 'gNB',
      sectorId: nci % divisor,
      gnbBits: bits,
    };
  }
  return {
    nodeId: `cell-${cellId}`,
    nodeKind: 'Cell',
    sectorId: cellId % 256,
    gnbBits: null,
  };
}

/** Standard 3-sector layout: 120° spacing, first cone pointing NNE. */
export const SECTOR_AZIMUTHS = [20, 140, 260] as const;

export function inferAzimuth(
  sectorId: number,
  pci: number | null,
  empiricalAzimuth?: number,
): { azimuthDeg: number; source: 'inferred' | 'measured' } {
  if (empiricalAzimuth != null && Number.isFinite(empiricalAzimuth)) {
    return { azimuthDeg: ((empiricalAzimuth % 360) + 360) % 360, source: 'measured' };
  }
  // Cell IDs are usually 1-based (1, 2, 3). A 0 value means "mod 0".
  const mod =
    sectorId > 0
      ? (sectorId - 1) % 3
      : pci != null && Number.isFinite(pci)
        ? ((pci % 3) + 3) % 3
        : 0;
  return { azimuthDeg: SECTOR_AZIMUTHS[mod], source: 'inferred' };
}

export function formatChannel(sector: {
  channel: number | null;
  channelType: string | null;
}): string {
  if (sector.channel == null || !sector.channelType) return '—';
  return `${sector.channelType} ${sector.channel}`;
}

/** Exported for tests / other consumers. */
export const telecomDictionary = {
  getOperator,
  decodeBand,
  decodeNrBand,
  decodeLteBand,
  extractNodeInfo,
  inferAzimuth,
  nrArfcnToMHz,
  checkOperatorBandPlausibility,
};
