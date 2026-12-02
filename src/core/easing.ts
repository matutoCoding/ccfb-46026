// ============================================================
// 缓动函数:确定性、单调,保证亮度/颜色渐变无跳变
// ============================================================

import { clamp01 } from './color';
import type { EasingId } from '../types';

export function ease(t: number, id: EasingId): number {
  const x = clamp01(t);
  switch (id) {
    case 'linear':
      return x;
    case 'smoothstep':
      return x * x * (3 - 2 * x);
    case 'easeIn':
      return x * x;
    case 'easeOut':
      return 1 - (1 - x) * (1 - x);
  }
}

export const EASING_OPTIONS: { id: EasingId; label: string }[] = [
  { id: 'smoothstep', label: '平滑 S 曲线' },
  { id: 'linear', label: '线性' },
  { id: 'easeIn', label: '渐入' },
  { id: 'easeOut', label: '渐出' },
];
