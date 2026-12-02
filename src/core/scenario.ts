// ============================================================
// 情景求值器:确定性纯函数
// 对同一个 (scenario, luminaires, t),任何调用顺序、任何页面
// (three.js 预览 / 照度报告 / 控制器导出) 都得到逐位一致的灯光状态
//
// 渐变规则:
//  - 先按 target 过滤关键帧,按 timeSec 排序
//  - 亮度在 0..1 标量空间插值;颜色在 linear-sRGB 空间插值
//  - 区间缓动由"右侧关键帧"的 easing 决定;首帧之前保持首帧,末帧之后保持末帧
//  - 不做任何浮点累加器/时间积分,因此与帧速率、播放历史完全无关
// ============================================================

import type {
  FlightPhase,
  FlightPhaseId,
  Keyframe,
  Luminaire,
  LumState,
  Scenario,
  ScenarioState,
  SkyState,
} from '../types';
import { clamp01, hexToLinear, lerp, lerpLinear, type RGB } from './color';
import { ease } from './easing';

function kfApplies(kf: Keyframe, lumId: string, kind: Luminaire['kind']): boolean {
  if (kf.target.kind === 'all') return true;
  if (kf.target.kind === 'group') return kf.target.group === kind;
  return kf.target.ids.includes(lumId);
}

function findSpan<T extends { timeSec: number }>(frames: T[], t: number): [T, T] {
  // 调用方已保证 frames 非空且按 timeSec 升序
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (t <= first.timeSec) return [first, first];
  if (t >= last.timeSec) return [last, last];
  // 二分查找右侧帧(满足 frames[lo-1].timeSec <= t < frames[lo].timeSec)
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].timeSec <= t) lo = mid + 1;
    else hi = mid;
  }
  return [frames[lo - 1], frames[lo]];
}

function sortFrames(frames: Keyframe[]): Keyframe[] {
  return frames.slice().sort((a, b) => a.timeSec - b.timeSec || a.id.localeCompare(b.id));
}

function evalLevel(frames: Keyframe[], t: number): number | null {
  const withLevel = sortFrames(frames.filter((f) => f.level !== null));
  if (withLevel.length === 0) return null;
  const [a, b] = findSpan(withLevel, t);
  if (a === b) return clamp01(a.level as number);
  const raw = (t - a.timeSec) / (b.timeSec - a.timeSec);
  return clamp01(lerp(a.level as number, b.level as number, ease(raw, b.easing)));
}

function evalColor(frames: Keyframe[], t: number): RGB | null {
  const withColor = sortFrames(frames.filter((f) => f.color !== null));
  if (withColor.length === 0) return null;
  const [a, b] = findSpan(withColor, t);
  if (a === b) return hexToLinear(a.color as string);
  const ca = hexToLinear(a.color as string);
  const cb = hexToLinear(b.color as string);
  const raw = (t - a.timeSec) / (b.timeSec - a.timeSec);
  return lerpLinear(ca, cb, ease(raw, b.easing));
}

export function phaseAt(scn: Scenario, t: number): FlightPhase {
  const sorted = [...scn.phases].sort((a, b) => a.startSec - b.startSec);
  let current = sorted[0];
  for (const p of sorted) {
    if (t >= p.startSec) current = p;
  }
  return current;
}

function hex(h: string): RGB {
  return hexToLinear(h);
}

function lerpSky(a: SkyState, b: SkyState, k: number): SkyState {
  const mix = (x: string, y: string) => lerpLinear(hex(x), hex(y), k);
  const top = mix(a.topColor, b.topColor);
  const horizon = mix(a.horizonColor, b.horizonColor);
  const ground = mix(a.groundColor, b.groundColor);
  const toHex = (c: RGB) =>
    `#${c
      .map((v) =>
        Math.round(clamp01(v) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`;
  return {
    topColor: toHex(top),
    horizonColor: toHex(horizon),
    groundColor: toHex(ground),
    sunIntensity: lerp(a.sunIntensity, b.sunIntensity, k),
    sunAzimuth: lerp(a.sunAzimuth, b.sunAzimuth, k),
    sunElevation: lerp(a.sunElevation, b.sunElevation, k),
  };
}

/** 天空也随时间跨航段平滑过渡(航段边界前后各 SKY_BLEND 秒混合) */
const SKY_BLEND_SEC = 8;

export function evaluateSky(scn: Scenario, t: number): { sky: SkyState; blend: number; phaseId: FlightPhaseId } {
  const sorted = [...scn.phases].sort((a, b) => a.startSec - b.startSec);
  const current = phaseAt(scn, t);
  const idx = sorted.findIndex((p) => p.id === current.id);
  const next = sorted[idx + 1];
  if (!next) return { sky: current.sky, blend: 0, phaseId: current.id };
  const dt = next.startSec - t;
  if (dt >= SKY_BLEND_SEC) return { sky: current.sky, blend: 0, phaseId: current.id };
  const k = clamp01(1 - dt / SKY_BLEND_SEC);
  const eased = k * k * (3 - 2 * k);
  return { sky: lerpSky(current.sky, next.sky, eased), blend: eased, phaseId: current.id };
}

/**
 * 主入口:求 t 时刻全部灯具状态。
 * @param fallbackColor 灯具未被任何颜色帧命中时,用固有色还是 CCT 色 —— 由调用方传入
 */
export function evaluateScenario(
  scn: Scenario,
  luminaires: Luminaire[],
  timeSec: number,
): ScenarioState {
  const t = Math.max(0, Math.min(scn.totalDurationSec, timeSec));
  const all = sortFrames(scn.keyframes);
  const skyInfo = evaluateSky(scn, t);

  const states: LumState[] = luminaires.map((lum) => {
    const mine = all.filter((kf) => kfApplies(kf, lum.id, lum.kind));
    const level = evalLevel(mine, t) ?? 0;
    let color = evalColor(mine, t);
    let colorHex = lum.color;
    if (!color) {
      color = hexToLinear(lum.color);
      colorHex = lum.color;
    } else {
      // 记录回 sRGB hex 供 UI/导出
      const [r, g, b] = color;
      colorHex = `#${[r, g, b]
        .map((v) =>
          Math.round(clamp01(v) * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')}`;
    }
    return {
      luminaireId: lum.id,
      level: clamp01(level * lum.maxLevel),
      colorLinear: color,
      colorHex,
    };
  });

  return {
    timeSec: t,
    phaseId: skyInfo.phaseId,
    sky: skyInfo.sky,
    skyBlend: skyInfo.blend,
    luminaires: states,
  };
}

/** 确定性自检:同 t 多次求值必须严格相等(开发环境与测试调用) */
export function assertDeterministic(scn: Scenario, luminaires: Luminaire[], t: number): boolean {
  const a = evaluateScenario(scn, luminaires, t);
  const b = evaluateScenario(scn, luminaires, t);
  return JSON.stringify(a) === JSON.stringify(b);
}
