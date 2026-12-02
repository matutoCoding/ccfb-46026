// ============================================================
// 种子数据:A320 单通道 + B777 双通道,含布局/灯具/四航段情景
// 固定 ID 与时间戳:重置数据库后逐字节一致
// ============================================================

import type {
  AircraftModel,
  CabinLayout,
  FlightPhase,
  Keyframe,
  Luminaire,
  Scenario,
  SeatSpec,
} from '../types';
import { createDefaultLuminaires } from '../core/luminaireFactory';

const T0 = 1_700_000_000_000;

// ---------- 座椅规格(共享) ----------

export const SEAT_SPECS: SeatSpec[] = [
  {
    id: 'spec-economy',
    name: '经济舱 3-3 座椅',
    seatClass: 'economy',
    seatWidth: 0.46,
    pitch: 0.81,
    recline: 18,
    cushionColor: '#2f4a6b',
    shellColor: '#c8ccd2',
  },
  {
    id: 'spec-premium',
    name: '超级经济舱座椅',
    seatClass: 'premium',
    seatWidth: 0.49,
    pitch: 0.97,
    recline: 22,
    cushionColor: '#3a4a5f',
    shellColor: '#d6d2c8',
  },
  {
    id: 'spec-business',
    name: '公务舱平躺座椅',
    seatClass: 'business',
    seatWidth: 0.56,
    pitch: 1.27,
    recline: 42,
    cushionColor: '#5a4a42',
    shellColor: '#e0d8cc',
  },
];

// ---------- 机型 ----------

export const AIRCRAFT: AircraftModel[] = [
  {
    id: 'ac-a320',
    name: 'A320 单通道客机',
    manufacturer: '空中客车(示例数据)',
    aisleCount: 1,
    crossSection: {
      halfWidth: 1.88,
      sideHeight: 1.55,
      crownHeight: 0.78,
      bellyHeight: 1.1,
    },
    cabinLength: 27.5,
    noseLength: 4.2,
    tailLength: 5.0,
    window: { count: 30, width: 0.32, height: 0.42, sillY: 1.18 },
    createdAt: T0,
    updatedAt: T0,
  },
  {
    id: 'ac-b777',
    name: 'B777 双通道客机',
    manufacturer: '波音(示例数据)',
    aisleCount: 2,
    crossSection: {
      halfWidth: 2.95,
      sideHeight: 2.05,
      crownHeight: 1.05,
      bellyHeight: 1.6,
    },
    cabinLength: 49.0,
    noseLength: 6.5,
    tailLength: 8.0,
    window: { count: 46, width: 0.34, height: 0.46, sillY: 1.42 },
    createdAt: T0,
    updatedAt: T0,
  },
];

// ---------- 布局 ----------

const a320 = AIRCRAFT[0];
const b777 = AIRCRAFT[1];

function rows(
  prefix: string,
  startNo: number,
  count: number,
  specId: string,
  blockCounts: number[],
) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-row-${startNo + i}`,
    rowNumber: startNo + i,
    seatSpecId: specId,
    blockCounts: [...blockCounts],
  }));
}

export const LAYOUTS: CabinLayout[] = [
  {
    id: 'lay-a320-standard',
    aircraftId: a320.id,
    name: 'A320 标准两级布局 12J+138Y',
    aisleWidth: 0.5,
    firstRowZ: -11.8,
    lastRowZ: 11.8,
    binDepth: 0.42,
    binWidth: 0.55,
    rows: [
      ...rows('a320j', 1, 3, 'spec-business', [2, 2]),
      ...rows('a320y', 10, 23, 'spec-economy', [3, 3]),
    ],
    modules: [
      { id: 'a320-galley-fwd', kind: 'galley', name: '前厨房', zCenter: -13.0, length: 1.6, width: 2.6, color: '#8a8f98' },
      { id: 'a320-lav-fwd', kind: 'lavatory', name: '前厕所', zCenter: -11.6, length: 0.9, width: 1.0, color: '#9aa0a8' },
      { id: 'a320-lav-aft', kind: 'lavatory', name: '后厕所', zCenter: 12.4, length: 1.0, width: 1.6, color: '#9aa0a8' },
      { id: 'a320-galley-aft', kind: 'galley', name: '后厨房', zCenter: 13.4, length: 1.4, width: 2.8, color: '#8a8f98' },
    ],
    updatedAt: T0,
  },
  {
    id: 'lay-b777-standard',
    aircraftId: b777.id,
    name: 'B777 三级布局 8F+40J+255Y',
    aisleWidth: 0.55,
    firstRowZ: -21.5,
    lastRowZ: 21.5,
    binDepth: 0.5,
    binWidth: 0.62,
    rows: [
      ...rows('777j', 1, 4, 'spec-business', [2, 2, 2]),
      ...rows('777p', 10, 5, 'spec-premium', [2, 3, 2]),
      ...rows('777y', 20, 30, 'spec-economy', [3, 4, 3]),
    ],
    modules: [
      { id: '777-galley-fwd', kind: 'galley', name: '前厨房', zCenter: -23.2, length: 2.2, width: 4.4, color: '#8a8f98' },
      { id: '777-lav-fwd', kind: 'lavatory', name: '前厕所群', zCenter: -21.4, length: 1.2, width: 2.4, color: '#9aa0a8' },
      { id: '777-lav-mid', kind: 'lavatory', name: '中部厕所', zCenter: -14.0, length: 1.1, width: 2.0, color: '#9aa0a8' },
      { id: '777-lav-aft', kind: 'lavatory', name: '后厕所群', zCenter: 22.2, length: 1.4, width: 2.6, color: '#9aa0a8' },
      { id: '777-galley-aft', kind: 'galley', name: '后厨房', zCenter: 23.6, length: 2.0, width: 4.6, color: '#8a8f98' },
    ],
    updatedAt: T0,
  },
];

// ---------- 灯具(工厂生成) ----------

export function buildSeedLuminaires(): Luminaire[] {
  const out: Luminaire[] = [];
  for (const ac of AIRCRAFT) {
    const layout = LAYOUTS.find((l) => l.aircraftId === ac.id)!;
    out.push(...createDefaultLuminaires(ac, layout, SEAT_SPECS));
  }
  return out;
}

// ---------- 四航段定义 ----------

function phases(): FlightPhase[] {
  return [
    {
      id: 'boarding',
      name: '登机',
      startSec: 0,
      durationSec: 180,
      sky: {
        topColor: '#9db8d8',
        horizonColor: '#e8e2d4',
        groundColor: '#7d7468',
        sunIntensity: 0.55,
        sunAzimuth: 70,
        sunElevation: 25,
      },
      readingLuxTarget: 150,
      aisleLuxTarget: 100,
    },
    {
      id: 'cruise',
      name: '巡航',
      startSec: 180,
      durationSec: 150,
      sky: {
        topColor: '#2a6fd6',
        horizonColor: '#bfe0ff',
        groundColor: '#4a5a70',
        sunIntensity: 0.85,
        sunAzimuth: 95,
        sunElevation: 45,
      },
      readingLuxTarget: 200,
      aisleLuxTarget: 80,
    },
    {
      id: 'sleep',
      name: '睡眠',
      startSec: 330,
      durationSec: 150,
      sky: {
        topColor: '#04070f',
        horizonColor: '#0b1530',
        groundColor: '#020308',
        sunIntensity: 0.02,
        sunAzimuth: 200,
        sunElevation: -12,
      },
      readingLuxTarget: 50,
      aisleLuxTarget: 20,
    },
    {
      id: 'sunrise',
      name: '日出唤醒',
      startSec: 480,
      durationSec: 120,
      sky: {
        topColor: '#314a7a',
        horizonColor: '#ffb37a',
        groundColor: '#5a4640',
        sunIntensity: 0.4,
        sunAzimuth: 90,
        sunElevation: 6,
      },
      readingLuxTarget: 150,
      aisleLuxTarget: 80,
    },
  ];
}

let kfSeq = 0;
function kf(
  timeSec: number,
  phase: FlightPhase['id'],
  target: Keyframe['target'],
  level: number | null,
  color: string | null,
  easing: Keyframe['easing'] = 'smoothstep',
): Keyframe {
  kfSeq += 1;
  return { id: `kf-${String(kfSeq).padStart(4, '0')}`, timeSec, phase, target, level, color, easing };
}

/** 每个机型一套相同编排逻辑的情景(目标用 group/all,与具体灯具 id 解耦) */
export function buildSeedScenarios(): Scenario[] {
  kfSeq = 0;
  return AIRCRAFT.map((ac, idx) => {
    const keyframes: Keyframe[] = [
      // 登机:客舱主照明暖白明亮,阅读灯中亮度待命
      kf(0, 'boarding', { kind: 'group', group: 'cove' }, 0.95, '#ffe7c4'),
      kf(0, 'boarding', { kind: 'group', group: 'sidewall' }, 0.85, '#ffe7c4'),
      kf(0, 'boarding', { kind: 'group', group: 'floor' }, 0.7, '#ffd9a8'),
      kf(0, 'boarding', { kind: 'group', group: 'spot' }, 0.9, '#fff1dc'),
      kf(0, 'boarding', { kind: 'group', group: 'reading' }, 0.45, '#fff1dc'),
      // 巡航:檐口冷白、侧壁柔和、阅读灯待命
      kf(180, 'cruise', { kind: 'group', group: 'cove' }, 0.7, '#e8f1ff'),
      kf(182, 'cruise', { kind: 'group', group: 'sidewall' }, 0.5, '#dceaff'),
      kf(184, 'cruise', { kind: 'group', group: 'floor' }, 0.35, '#ffd9a8'),
      kf(186, 'cruise', { kind: 'group', group: 'spot' }, 0.6, '#f4f8ff'),
      kf(188, 'cruise', { kind: 'group', group: 'reading' }, 0.55, '#fff6e6'),
      // 睡眠:檐口幽蓝微光,地脚引导,阅读灯全关
      kf(330, 'sleep', { kind: 'group', group: 'cove' }, 0.12, '#2a3f8f'),
      kf(332, 'sleep', { kind: 'group', group: 'sidewall' }, 0.08, '#1d2c66'),
      kf(334, 'sleep', { kind: 'group', group: 'floor' }, 0.18, '#3a57b8'),
      kf(336, 'sleep', { kind: 'group', group: 'spot' }, 0.05, '#2a3f8f'),
      kf(338, 'sleep', { kind: 'group', group: 'reading' }, 0, '#1a2650'),
      // 日出:暖橙渐起,平滑唤醒
      kf(480, 'sunrise', { kind: 'group', group: 'cove' }, 0.55, '#ff9d5c'),
      kf(484, 'sunrise', { kind: 'group', group: 'sidewall' }, 0.4, '#ffb37a'),
      kf(488, 'sunrise', { kind: 'group', group: 'floor' }, 0.3, '#ffc79a'),
      kf(492, 'sunrise', { kind: 'group', group: 'spot' }, 0.5, '#ffe0bd'),
      kf(496, 'sunrise', { kind: 'group', group: 'reading' }, 0.35, '#fff1dc'),
      // 收尾:恢复日间明亮
      kf(560, 'sunrise', { kind: 'group', group: 'cove' }, 0.85, '#fff0d8'),
      kf(562, 'sunrise', { kind: 'group', group: 'reading' }, 0.5, '#fff0d8'),
    ];
    return {
      id: `scn-${ac.id}`,
      aircraftId: ac.id,
      name: `${ac.name.split(' ')[0]} 标准四段情景`,
      totalDurationSec: 600,
      phases: phases(),
      keyframes,
      updatedAt: T0 + idx,
    };
  });
}

export interface SeedBundle {
  aircraft: AircraftModel[];
  seatSpecs: SeatSpec[];
  layouts: CabinLayout[];
  luminaires: Luminaire[];
  scenarios: Scenario[];
}

export function buildSeedBundle(): SeedBundle {
  return {
    aircraft: AIRCRAFT,
    seatSpecs: SEAT_SPECS,
    layouts: LAYOUTS,
    luminaires: buildSeedLuminaires(),
    scenarios: buildSeedScenarios(),
  };
}
