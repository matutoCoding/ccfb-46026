// ============================================================
// 灯具工厂:按机型截面与布局生成标准灯带/阅读灯
// 生成结果只依赖输入数据 -> 确定性,可重复"重置为默认"
// ============================================================

import type { AircraftModel, CabinLayout, Luminaire, LuminaireKind, SeatSpec, Vec3 } from '../types';
import { binGeometry, crownY } from './geometry';
import { cctToLinear, linearToHex } from './color';

function cctHex(cct: number): string {
  return linearToHex(cctToLinear(cct));
}

let counter = 0;
function lid(prefix: string, acId: string, tag: string): string {
  counter += 1;
  return `${acId}-${prefix}-${tag}`;
}

function strip(
  acId: string,
  kind: LuminaireKind,
  name: string,
  tag: string,
  start: Vec3,
  end: Vec3,
  cct: number,
  lumens: number,
  segments = 12,
  maxLevel = 1,
): Luminaire {
  return {
    id: lid(kind, acId, tag),
    aircraftId: acId,
    name,
    kind,
    start,
    end,
    cct,
    maxLevel,
    lumens,
    beamAngleDeg: kind === 'spot' ? 36 : kind === 'reading' ? 80 : 120,
    aim: { x: 0, y: -1, z: 0 },
    segments,
    color: cctHex(cct),
    updatedAt: 0,
  };
}

/** 檐口灯带:贴行李架内缘上方,左右各一(双通道再加两条内侧) */
export function createCoveStrips(ac: AircraftModel, layout: CabinLayout): Luminaire[] {
  const out: Luminaire[] = [];
  const z0 = -ac.cabinLength / 2 + 0.6;
  const z1 = ac.cabinLength / 2 - 0.6;
  const bin = binGeometry(ac, layout);
  const y = bin.yTop - 0.12;
  const xs =
    ac.aisleCount === 1
      ? [-bin.xInner - 0.05, bin.xInner + 0.05]
      : [-bin.xInner - 0.05, -0.85, 0.85, bin.xInner + 0.05];
  xs.forEach((x, i) => {
    out.push(
      strip(
        ac.id,
        'cove',
        `檐口灯带 ${i + 1}`,
        `cove${i}`,
        { x, y, z: z0 },
        { x, y, z: z1 },
        3500,
        2600,
        14,
      ),
    );
  });
  return out;
}

/** 侧壁洗墙灯带:舷窗上方沿机身 */
export function createSidewallStrips(ac: AircraftModel): Luminaire[] {
  const z0 = -ac.cabinLength / 2 + 0.5;
  const z1 = ac.cabinLength / 2 - 0.5;
  const y = ac.window.sillY + 0.55;
  return [-1, 1].map((side, i) =>
    strip(
      ac.id,
      'sidewall',
      `侧壁洗墙灯 ${side < 0 ? '左' : '右'}`,
      `side${i}`,
      { x: side * (ac.crossSection.halfWidth - 0.06), y, z: z0 },
      { x: side * (ac.crossSection.halfWidth - 0.06), y, z: z1 },
      3000,
      1800,
      14,
    ),
  );
}

/** 地脚灯带:座椅区外侧地板边 */
export function createFloorStrips(ac: AircraftModel): Luminaire[] {
  const z0 = -ac.cabinLength / 2 + 0.8;
  const z1 = ac.cabinLength / 2 - 0.8;
  return [-1, 1].map((side, i) =>
    strip(
      ac.id,
      'floor',
      `地脚灯带 ${side < 0 ? '左' : '右'}`,
      `floor${i}`,
      { x: side * (ac.crossSection.halfWidth - 0.25), y: 0.12, z: z0 },
      { x: side * (ac.crossSection.halfWidth - 0.25), y: 0.12, z: z1 },
      2700,
      900,
      12,
    ),
  );
}

/** 门区/厨房射灯:客舱两端各一组 */
export function createSpotLights(ac: AircraftModel): Luminaire[] {
  const out: Luminaire[] = [];
  const y = crownY(ac.crossSection) - 0.2;
  const zs = [-ac.cabinLength / 2 + 1.2, ac.cabinLength / 2 - 1.2];
  zs.forEach((z, i) => {
    out.push(
      strip(
        ac.id,
        'spot',
        `门区射灯 ${i + 1}`,
        `spot${i}`,
        { x: 0, y, z },
        { x: 0, y, z },
        4000,
        1200,
        1,
      ),
    );
  });
  return out;
}

/**
 * 阅读灯:每排每个座椅块上方一个点灯具,垂直向下
 * 位置 = 块中心 x、行李架下缘高度、排 z
 */
export function createReadingLights(
  ac: AircraftModel,
  layout: CabinLayout,
  specs: SeatSpec[],
): Luminaire[] {
  const out: Luminaire[] = [];
  const bin = binGeometry(ac, layout);
  const specById = new Map(specs.map((s) => [s.id, s]));
  layout.rows.forEach((row, rowIndex) => {
    const spec = specById.get(row.seatSpecId);
    if (!spec) return;
    const z = layout.firstRowZ + rowIndex * spec.pitch;
    const blockWidths = row.blockCounts.map((n) => n * spec.seatWidth);
    const total =
      blockWidths.reduce((a, b) => a + b, 0) + layout.aisleWidth * (row.blockCounts.length - 1);
    let cursor = -total / 2;
    row.blockCounts.forEach((count, bi) => {
      const bw = blockWidths[bi];
      const x = cursor + bw / 2;
      out.push(
        strip(
          ac.id,
          'reading',
          `阅读灯 ${row.rowNumber}排 块${bi + 1}`,
          `read-r${row.rowNumber}-b${bi}`,
          { x, y: bin.yBottom - 0.08, z },
          { x, y: bin.yBottom - 0.08, z },
          4000,
          260 * count,
          1,
        ),
      );
      cursor += bw + layout.aisleWidth;
    });
  });
  return out;
}

export function createDefaultLuminaires(
  ac: AircraftModel,
  layout: CabinLayout,
  specs: SeatSpec[],
): Luminaire[] {
  return [
    ...createCoveStrips(ac, layout),
    ...createSidewallStrips(ac),
    ...createFloorStrips(ac),
    ...createSpotLights(ac),
    ...createReadingLights(ac, layout, specs),
  ].map((l, i) => ({ ...l, updatedAt: 1_700_000_000_000 + i }));
}
