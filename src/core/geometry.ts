// ============================================================
// 机身截面 / 客舱几何派生
// ============================================================

import type { AircraftModel, CabinLayout, CrossSection, SeatInstance, SeatSpec, Vec3 } from '../types';

export const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function length(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

export function normalize(a: Vec3): Vec3 {
  const l = length(a) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

export function lerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

// ---------- 截面 ----------

/** 地板以上截面内半宽:侧壁段恒定,拱顶段按半椭圆收缩 */
export function halfWidthAtY(cs: CrossSection, y: number): number {
  if (y <= cs.sideHeight) return cs.halfWidth;
  const dy = (y - cs.sideHeight) / Math.max(cs.crownHeight, 1e-6);
  const c = 1 - dy * dy;
  return cs.halfWidth * Math.sqrt(Math.max(0, c));
}

export function crownY(cs: CrossSection): number {
  return cs.sideHeight + cs.crownHeight;
}

export function floorY(): number {
  return 0;
}

/** 截面轮廓点(从左地板角 -> 拱顶 -> 右地板角),用于挤出机身 */
export function sectionOutline(cs: CrossSection, arcSegments = 24): Vec3[] {
  const pts: Vec3[] = [];
  pts.push({ x: -cs.halfWidth, y: 0, z: 0 });
  pts.push({ x: -cs.halfWidth, y: cs.sideHeight, z: 0 });
  for (let i = 1; i < arcSegments; i++) {
    const theta = Math.PI - (Math.PI * i) / arcSegments; // π..0
    pts.push({
      x: cs.halfWidth * Math.cos(theta),
      y: cs.sideHeight + cs.crownHeight * Math.sin(theta),
      z: 0,
    });
  }
  pts.push({ x: cs.halfWidth, y: cs.sideHeight, z: 0 });
  pts.push({ x: cs.halfWidth, y: 0, z: 0 });
  return pts;
}

/** 舷窗在侧壁上的 z 坐标(等间距) */
export function windowZPositions(ac: AircraftModel): number[] {
  const n = ac.window.count;
  const span = ac.cabinLength * 0.92;
  const start = -span / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    out.push(start + (span * i) / Math.max(1, n - 1));
  }
  return out;
}

// ---------- 布局派生 ----------

const SEAT_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K'];

/**
 * 由布局 + 座椅规格派生全部座椅实例。
 * 块沿 x 居中排列,块间为过道;每行 z 由首排 z + 排距*序号推出,截断到 lastRowZ。
 */
export function deriveSeats(layout: CabinLayout, specs: SeatSpec[]): SeatInstance[] {
  const specById = new Map(specs.map((s) => [s.id, s]));
  const out: SeatInstance[] = [];
  for (const row of layout.rows) {
    const spec = specById.get(row.seatSpecId);
    if (!spec) continue;
    const rowIndex = layout.rows.indexOf(row);
    const z = layout.firstRowZ + rowIndex * spec.pitch;
    if (z > layout.lastRowZ + 1e-6) break;

    const blockWidths = row.blockCounts.map((n) => n * spec.seatWidth);
    const totalWidth =
      blockWidths.reduce((a, b) => a + b, 0) + layout.aisleWidth * (row.blockCounts.length - 1);
    let cursorX = -totalWidth / 2;
    let letterCursor = 0;
    row.blockCounts.forEach((count, blockIndex) => {
      for (let i = 0; i < count; i++) {
        const x = cursorX + spec.seatWidth * (i + 0.5);
        const letter = SEAT_LETTERS[letterCursor] ?? String(letterCursor + 1);
        letterCursor++;
        out.push({
          id: `${row.id}-${blockIndex}-${i}`,
          rowId: row.id,
          rowNumber: row.rowNumber,
          seatClass: spec.seatClass,
          blockIndex,
          seatIndexInBlock: i,
          letter,
          position: { x, y: 0.46, z }, // 坐垫高度固定参考点
          spec,
        });
      }
      cursorX += blockWidths[blockIndex] + layout.aisleWidth;
    });
  }
  return out;
}

/** 过道中心线 x 坐标列表 */
export function aisleCenterX(ac: AircraftModel, layout: CabinLayout): number[] {
  const cs = ac.crossSection;
  if (ac.aisleCount === 1) return [0];
  // 双通道:用过道宽把可用地板宽三等分推算
  const usable = cs.halfWidth * 2 - layout.aisleWidth * 2;
  const blockW = usable / 3;
  return [-(blockW / 2 + layout.aisleWidth / 2), blockW / 2 + layout.aisleWidth / 2];
}

/** 行李架内缘/下缘位置(供建模与灯具默认安装位) */
export function binGeometry(ac: AircraftModel, layout: CabinLayout) {
  const cs = ac.crossSection;
  const yBottom = crownY(cs) - layout.binDepth - 0.05;
  const xInner = cs.halfWidth - layout.binWidth;
  return { yBottom, xInner, yTop: crownY(cs) - 0.05 };
}

export function uid(prefix: string): string {
  // 不使用随机:时间戳 + 计数器,保证同一次运行内唯一且可复现
  uid.counter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uid.counter.toString(36)}`;
}
uid.counter = 0;
