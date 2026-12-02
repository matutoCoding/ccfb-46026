// ============================================================
// 灯光控制器情景文件导出
// 输出机器可读 JSON:固定键序、固定小数位 -> 同一方案每次导出内容一致
// 另附 CSV 时间轴便于人工核对
// ============================================================

import type { AircraftModel, Luminaire, Scenario } from '../types';
import { evaluateScenario } from './scenario';

function round(v: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

export interface ControllerFile {
  fileVersion: string;
  exportedAt: string;
  aircraft: { id: string; name: string; aisleCount: number };
  scenario: { id: string; name: string; totalDurationSec: number };
  phases: {
    id: string;
    name: string;
    startSec: number;
    durationSec: number;
    readingLuxTarget: number;
    aisleLuxTarget: number;
  }[];
  luminaires: {
    id: string;
    name: string;
    kind: string;
    cct: number;
    maxLevel: number;
    start: [number, number, number];
    end: [number, number, number];
  }[];
  /** 按固定步长(1s)采样的灯光指令表,控制器按 timeSec 查表回放 */
  timeline: {
    timeSec: number;
    phase: string;
    states: { id: string; level: number; rgb: [number, number, number] }[];
  }[];
}

export function buildControllerFile(
  scn: Scenario,
  ac: AircraftModel,
  luminaires: Luminaire[],
  stepSec = 1,
): ControllerFile {
  const timeline = [];
  for (let t = 0; t <= scn.totalDurationSec; t += stepSec) {
    const state = evaluateScenario(scn, luminaires, t);
    timeline.push({
      timeSec: t,
      phase: state.phaseId,
      states: state.luminaires.map((s) => ({
        id: s.luminaireId,
        level: round(s.level, 4),
        rgb: [round(s.colorLinear[0], 4), round(s.colorLinear[1], 4), round(s.colorLinear[2], 4)] as [
          number,
          number,
          number,
        ],
      })),
    });
  }
  return {
    fileVersion: '1.0',
    exportedAt: 'deterministic', // 不含时间戳:同方案导出可逐字节比对
    aircraft: { id: ac.id, name: ac.name, aisleCount: ac.aisleCount },
    scenario: { id: scn.id, name: scn.name, totalDurationSec: scn.totalDurationSec },
    phases: scn.phases
      .slice()
      .sort((a, b) => a.startSec - b.startSec)
      .map((p) => ({
        id: p.id,
        name: p.name,
        startSec: p.startSec,
        durationSec: p.durationSec,
        readingLuxTarget: p.readingLuxTarget,
        aisleLuxTarget: p.aisleLuxTarget,
      })),
    luminaires: luminaires
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((l) => ({
        id: l.id,
        name: l.name,
        kind: l.kind,
        cct: l.cct,
        maxLevel: l.maxLevel,
        start: [round(l.start.x, 3), round(l.start.y, 3), round(l.start.z, 3)] as [number, number, number],
        end: [round(l.end.x, 3), round(l.end.y, 3), round(l.end.z, 3)] as [number, number, number],
      })),
    timeline,
  };
}

/** CSV:每秒每灯一行(level + sRGB hex),方便灯光工程师在表格软件核对 */
export function buildTimelineCsv(scn: Scenario, luminaires: Luminaire[], stepSec = 5): string {
  const header = ['timeSec', 'phase', 'luminaireId', 'level', 'colorHex'];
  const lines = [header.join(',')];
  for (let t = 0; t <= scn.totalDurationSec; t += stepSec) {
    const state = evaluateScenario(scn, luminaires, t);
    for (const s of state.luminaires) {
      lines.push([t, state.phaseId, s.luminaireId, round(s.level, 4), s.colorHex].join(','));
    }
  }
  return lines.join('\n');
}

export function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
