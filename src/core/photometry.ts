// ============================================================
// 照度计算:与 three.js 预览共用同一套灯具分段模型
// 工程近似(适用于方案阶段对比,不替代适航实测):
//  - 灯带按均匀分段点光源求和,Lambertian 漫射 E = (Φseg/π)·cosθ/d²
//  - 阅读/射灯按束角求中心光强,带 cos^n 边缘衰减
//  - 舷窗天光按窗位距离高斯权重叠加
// 纯函数 + 固定采样点,结果可复现
// ============================================================

import type {
  AircraftModel,
  CabinLayout,
  IllumPoint,
  IllumReport,
  Luminaire,
  LumState,
  Scenario,
  SeatInstance,
  Vec3,
} from '../types';
import { clamp01, lerp } from './color';
import { aisleCenterX, dot, length, normalize, sub, windowZPositions } from './geometry';
import { phaseAt } from './scenario';

const MIN_D = 0.08; // 距离下限,防止点光源奇点
const EPS = 1e-9;

function stateMap(states: LumState[]): Map<string, LumState> {
  return new Map(states.map((s) => [s.luminaireId, s]));
}

/** 灯带第 i 段中心 */
function segmentCenter(lum: Luminaire, i: number, n: number): Vec3 {
  const t = (i + 0.5) / n;
  return {
    x: lerp(lum.start.x, lum.end.x, t),
    y: lerp(lum.start.y, lum.end.y, t),
    z: lerp(lum.start.z, lum.end.z, t),
  };
}

/**
 * 漫射灯带在 P 点的直射照度(lux),normal 为被测面法向
 */
function stripIlluminance(lum: Luminaire, level: number, P: Vec3, normal: Vec3): number {
  if (level <= EPS) return 0;
  const n = Math.max(1, lum.segments);
  const phiSeg = (lum.lumens * level) / n; // 每段通量
  let e = 0;
  for (let i = 0; i < n; i++) {
    const c = segmentCenter(lum, i, n);
    const toLight = sub(c, P);
    const d = Math.max(length(toLight), MIN_D);
    const dir = normalize(toLight);
    const cosTheta = Math.max(0, dot(normal, dir));
    if (cosTheta <= 0) continue;
    e += (phiSeg / Math.PI) * (cosTheta / (d * d));
  }
  return e;
}

/** 定向灯(阅读/射灯):束角内 cos^n 衰减 */
function spotIlluminance(lum: Luminaire, level: number, P: Vec3, normal: Vec3): number {
  if (level <= EPS) return 0;
  const c = lum.start; // 点灯具 start=end
  const toSurface = sub(P, c); // 灯 -> 被测点(光传播方向)
  const d = Math.max(length(toSurface), MIN_D);
  const beamDir = normalize(toSurface);
  const aim = normalize(lum.aim);
  // 束角判定:光传播方向与灯轴的夹角
  const cosAngle = clamp01(dot(beamDir, aim));
  const halfAngle = (lum.beamAngleDeg * Math.PI) / 360;
  const cosHalf = Math.cos(halfAngle);
  if (cosAngle < cosHalf * 0.5) return 0;
  // 中心光强:通量 / 立体角
  const omega = 2 * Math.PI * (1 - cosHalf);
  const i0 = (lum.lumens * level) / Math.max(omega, EPS);
  const sharpness = Math.log(0.5) / Math.log(Math.max(cosHalf, EPS)); // 束角边缘降到 50%
  const beamFactor = Math.pow(cosAngle, sharpness);
  // 入射方向(点->灯)与表面法向
  const incoming = normalize(sub(c, P));
  const cosTheta = Math.max(0, dot(normal, incoming));
  return (i0 * beamFactor * cosTheta) / (d * d);
}

/** 舷窗天光贡献:靠窗越近、太阳越强,照度越高(上限 250 lux) */
function skyIlluminance(ac: AircraftModel, P: Vec3, sunIntensity: number): number {
  if (sunIntensity <= EPS) return 0;
  const zs = windowZPositions(ac);
  const sigma = 1.3;
  let w = 0;
  for (const side of [-1, 1]) {
    const wx = side * ac.crossSection.halfWidth;
    const wy = ac.window.sillY;
    for (const wz of zs) {
      const dx = P.x - wx;
      const dy = P.y - wy;
      const dz2 = (P.z - wz) ** 2;
      const d2 = dx * dx + dy * dy + dz2;
      w += Math.exp(-d2 / (2 * sigma * sigma));
    }
  }
  return 250 * sunIntensity * Math.min(1, w * 0.5);
}

function lumContribution(
  lum: Luminaire,
  level: number,
  P: Vec3,
  normal: Vec3,
): number {
  if (lum.kind === 'reading' || lum.kind === 'spot') {
    return spotIlluminance(lum, level, P, normal);
  }
  return stripIlluminance(lum, level, P, normal);
}

const UP: Vec3 = { x: 0, y: 1, z: 0 };

export function computeReport(
  scn: Scenario,
  ac: AircraftModel,
  layout: CabinLayout,
  luminaires: Luminaire[],
  states: LumState[],
  seats: SeatInstance[],
  timeSec: number,
): IllumReport {
  const sm = stateMap(states);
  const phase = phaseAt(scn, timeSec);
  const skySun = clamp01(phase.sky.sunIntensity);

  // ---- 阅读区测点:每个座椅的小桌板/读物高度,法向朝上 ----
  const reading: IllumPoint[] = seats.map((seat) => {
    const P: Vec3 = { x: seat.position.x, y: seat.position.y + 0.18, z: seat.position.z + 0.12 };
    const contributions = luminaires
      .map((lum) => {
        const st = sm.get(lum.id);
        return { luminaireId: lum.id, lux: st ? lumContribution(lum, st.level, P, UP) : 0 };
      })
      .filter((c) => c.lux > 1e-3);
    const direct = contributions.reduce((a, c) => a + c.lux, 0);
    const sky = skyIlluminance(ac, P, skySun);
    const lux = direct + sky;
    return {
      id: `rd-${seat.id}`,
      kind: 'reading' as const,
      label: `${seat.rowNumber}${seat.letter} 阅读区`,
      position: P,
      lux,
      targetLux: phase.readingLuxTarget,
      pass: lux >= phase.readingLuxTarget,
      contributions,
    };
  });

  // ---- 过道测点:沿每条过道,排距间隔,地板面 0.02m,法向朝上 ----
  const aisle: IllumPoint[] = [];
  const xs = aisleCenterX(ac, layout);
  const pitch = seats.length ? seats[0].spec.pitch : 0.81;
  let idx = 0;
  for (const x of xs) {
    for (let z = layout.firstRowZ; z <= layout.lastRowZ + 1e-6; z += pitch * 2) {
      const P: Vec3 = { x, y: 0.02, z };
      const contributions = luminaires
        .map((lum) => {
          const st = sm.get(lum.id);
          return { luminaireId: lum.id, lux: st ? lumContribution(lum, st.level, P, UP) : 0 };
        })
        .filter((c) => c.lux > 1e-3);
      const direct = contributions.reduce((a, c) => a + c.lux, 0);
      const sky = skyIlluminance(ac, P, skySun);
      const lux = direct + sky;
      aisle.push({
        id: `al-${idx++}`,
        kind: 'aisle' as const,
        label: `${xs.length > 1 ? (x < 0 ? '左' : '右') : ''}过道 z=${z.toFixed(1)}m`,
        position: P,
        lux,
        targetLux: phase.aisleLuxTarget,
        pass: lux >= phase.aisleLuxTarget,
        contributions,
      });
    }
  }

  const rate = (arr: IllumPoint[]) =>
    arr.length ? arr.filter((p) => p.pass).length / arr.length : 1;

  return {
    scenarioId: scn.id,
    aircraftId: ac.id,
    timeSec,
    phaseId: phase.id,
    reading,
    aisle,
    readingPassRate: rate(reading),
    aislePassRate: rate(aisle),
  };
}

/** 供 UI 的统计摘要 */
export function summarize(report: IllumReport) {
  const rl = report.reading.map((p) => p.lux);
  const al = report.aisle.map((p) => p.lux);
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const min = (a: number[]) => (a.length ? Math.min(...a) : 0);
  const max = (a: number[]) => (a.length ? Math.max(...a) : 0);
  return {
    readingAvg: avg(rl),
    readingMin: min(rl),
    readingMax: max(rl),
    aisleAvg: avg(al),
    aisleMin: min(al),
    aisleMax: max(al),
  };
}
