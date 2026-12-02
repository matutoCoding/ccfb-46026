// ============================================================
// 颜色数学:所有渐变在 linear-sRGB 空间进行,避免 sRGB 直插导致的跳色/发灰
// 纯函数,无随机,跨平台位运算结果一致
// ============================================================

export type RGB = [number, number, number];

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** sRGB 分量(0..1) -> linear */
export function srgbToLinear(c: number): number {
  c = clamp01(c);
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** linear -> sRGB 分量 */
export function linearToSrgb(c: number): number {
  c = clamp01(c);
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

export function hexToSrgb(hex: string): RGB {
  let h = hex.trim().replace('#', '');
  if (h.length === 3) {
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const n = parseInt(h, 16);
  if (Number.isNaN(n) || h.length !== 6) return [1, 1, 1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function srgbToHex(r: number, g: number, b: number): string {
  const to = (v: number) =>
    Math.round(clamp01(v) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function hexToLinear(hex: string): RGB {
  const [r, g, b] = hexToSrgb(hex);
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
}

export function linearToHex(c: RGB): string {
  return srgbToHex(linearToSrgb(c[0]), linearToSrgb(c[1]), linearToSrgb(c[2]));
}

export function lerpLinear(a: RGB, b: RGB, t: number): RGB {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/**
 * 相关色温 (K) -> linear RGB(近似黑体轨迹,Tanner Helland 算法 + sRGB 转换)
 * 用于把灯具 CCT 转成参考色,以及情景未指定颜色时的回退
 */
export function cctToLinear(kelvin: number): RGB {
  const t = clamp(kelvin, 1000, 40000) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return hexToLinear(srgbToHex(clamp01(r / 255), clamp01(g / 255), clamp01(b / 255)));
}

/** 亮度感知的灰度(linear 空间),供 UI 显示与诊断 */
export function luminanceLinear(c: RGB): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
