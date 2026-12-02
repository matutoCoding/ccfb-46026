// ============================================================
// 领域模型:机型 / 客舱布局 / 灯具 / 情景
// 所有数据可结构化克隆,可直接存入 IndexedDB
// 坐标系:机身轴线 = Z(机头 +Z),机翼展向 = X(右舷 +X),向上 = +Y,单位米
// ============================================================

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

// ---------- 机型 ----------

/**
 * 机身截面(关于 Y 轴对称):
 *  - 地板以下为可选的下腹弧;地板以上为半椭圆弧
 *  - 地板 y=0;地板宽度 = 2 * halfWidth(椭圆在 θ=0 处切线竖直,与侧壁自然衔接)
 *  - 客舱可用高度 = floorY(0) 到 crownY
 */
export interface CrossSection {
  halfWidth: number; // 地板/截面半宽 rx (m)
  sideHeight: number; // 直侧壁高 (m),侧壁顶 y = sideHeight
  crownHeight: number; // 侧壁顶到拱顶的弧高 (m),拱顶 y = sideHeight + crownHeight
  bellyHeight: number; // 地板以下腹舱高度 (m)
}

export interface AircraftModel {
  id: string;
  name: string;
  manufacturer: string;
  aisleCount: 1 | 2; // 单通道 / 双通道
  crossSection: CrossSection;
  cabinLength: number; // 客舱段长度 (m),z ∈ [-cabinLength/2, +cabinLength/2]
  noseLength: number; // 前段(含驾驶舱)长度,仅预览外观用
  tailLength: number; // 后段长度
  window: {
    count: number; // 每侧舷窗数
    width: number; // 弦向宽 (m)
    height: number;
    sillY: number; // 窗中心离地高度
  };
  createdAt: number;
  updatedAt: number;
}

// ---------- 客舱布局 ----------

export type SeatClass = 'economy' | 'premium' | 'business' | 'first';
export type ModuleKind = 'galley' | 'lavatory' | 'closet';

export interface SeatSpec {
  id: string;
  name: string;
  seatClass: SeatClass;
  seatWidth: number; // 单座宽 (m)
  pitch: number; // 排距 (m)
  recline: number; // 靠背倾角(度),展示用
  cushionColor: string; // sRGB hex
  shellColor: string;
}

export interface SeatRow {
  id: string;
  rowNumber: number; // 行号(可重复于不同舱位,此处全局唯一递增)
  seatSpecId: string;
  blockCounts: number[]; // 每个座椅块的座位数,长度 = aisleCount + 1
}

export interface CabinModule {
  id: string;
  kind: ModuleKind;
  name: string;
  zCenter: number; // 沿机身位置
  length: number; // 沿 z 占长
  width: number; // 横向占宽(居中)
  color: string;
}

export interface CabinLayout {
  id: string;
  aircraftId: string;
  name: string;
  aisleWidth: number; // 单条过道宽 (m)
  firstRowZ: number; // 第一排 z
  lastRowZ: number; // 最后一排 z(录入边界,实际排数由排距推出)
  binDepth: number; // 行李架下垂深度 (m)
  binWidth: number; // 单侧行李架横向宽 (m)
  rows: SeatRow[];
  modules: CabinModule[];
  updatedAt: number;
}

// 由布局派生的具体座椅实例
export interface SeatInstance {
  id: string; // `${rowId}-${blockIndex}-${seatIndex}`
  rowId: string;
  rowNumber: number;
  seatClass: SeatClass;
  blockIndex: number;
  seatIndexInBlock: number;
  letter: string; // 座位号字母 A/B/C...
  position: Vec3; // 坐垫中心
  spec: SeatSpec;
}

// ---------- 灯具 ----------

export type LuminaireKind =
  | 'cove' // 檐口灯带(天花板间接照明)
  | 'sidewall' // 侧壁洗墙灯带
  | 'reading' // 阅读灯(定向)
  | 'floor' // 地脚/过道灯带
  | 'spot'; // 重点射灯(厨房/门区)

export interface Luminaire {
  id: string;
  aircraftId: string;
  name: string;
  kind: LuminaireKind;
  /** 灯带:沿 z 的起点/终点;点灯具:start === end */
  start: Vec3;
  end: Vec3;
  /** 色温 (K),用于报告与默认颜色;实际颜色可被情景覆盖 */
  cct: number;
  /** 额定亮度 0..1(调光上限) */
  maxLevel: number;
  /** 额定光通量 (lm),整灯带总通量;照度计算用 */
  lumens: number;
  /** 定向灯(阅读/射灯)束角(全角,度) */
  beamAngleDeg: number;
  /** 阅读灯指向(单位向量,无需归一化,求值时归一) */
  aim: Vec3;
  /** 灯带分段数:shader 与照度计算的分段粒度 */
  segments: number;
  color: string; // 未被情景覆盖时的固有颜色 hex
  updatedAt: number;
}

// ---------- 情景编排 ----------

export type EasingId = 'linear' | 'smoothstep' | 'easeIn' | 'easeOut';

export type LumTarget = { kind: 'all' } | { kind: 'group'; group: LuminaireKind } | { kind: 'ids'; ids: string[] };

export interface Keyframe {
  id: string;
  timeSec: number; // 时间轴位置
  phase: FlightPhaseId; // 所属航段
  target: LumTarget;
  /** 0..1,空数组表示该帧不改亮度 */
  level: number | null;
  /** null 表示不改颜色;否则 sRGB hex,渐变在 linear-sRGB 空间插值 */
  color: string | null;
  easing: EasingId;
}

export type FlightPhaseId = 'boarding' | 'cruise' | 'sleep' | 'sunrise';

export interface SkyState {
  topColor: string; // 天顶
  horizonColor: string; // 地平线
  groundColor: string; // 下方
  sunIntensity: number; // 0..1
  sunAzimuth: number; // 度,绕机身
  sunElevation: number; // 度
}

export interface FlightPhase {
  id: FlightPhaseId;
  name: string;
  startSec: number;
  durationSec: number;
  sky: SkyState;
  /** 该航段照度达标门槛 (lux) */
  readingLuxTarget: number;
  aisleLuxTarget: number;
}

export interface Scenario {
  id: string;
  aircraftId: string;
  name: string;
  totalDurationSec: number;
  phases: FlightPhase[]; // 按 startSec 升序
  keyframes: Keyframe[];
  updatedAt: number;
}

// ---------- 求值结果 ----------

export interface LumState {
  luminaireId: string;
  level: number; // 0..1
  /** linear-sRGB 0..1 */
  colorLinear: [number, number, number];
  /** 原始 sRGB hex,调试/UI 用 */
  colorHex: string;
}

export interface ScenarioState {
  timeSec: number;
  phaseId: FlightPhaseId;
  /** 航段内 0..1 的天空混合权重(跨航段渐变用) */
  sky: SkyState;
  skyBlend: number;
  luminaires: LumState[];
}

// ---------- 照度报告 ----------

export interface IllumPoint {
  id: string;
  kind: 'reading' | 'aisle';
  label: string;
  position: Vec3;
  lux: number;
  targetLux: number;
  pass: boolean;
  /** 各灯具贡献(lm 占比诊断用) */
  contributions: { luminaireId: string; lux: number }[];
}

export interface IllumReport {
  scenarioId: string;
  aircraftId: string;
  timeSec: number;
  phaseId: FlightPhaseId;
  reading: IllumPoint[];
  aisle: IllumPoint[];
  readingPassRate: number;
  aislePassRate: number;
}
