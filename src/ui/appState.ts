// ============================================================
// 应用级状态:当前机型 + 路由,localStorage 持久化选择(非业务数据)
// ============================================================

import { store } from '../db/store';

export type PageId =
  | 'aircraft'
  | 'layout'
  | 'luminaires'
  | 'scenario'
  | 'preview'
  | 'report';

export const PAGES: { id: PageId; label: string }[] = [
  { id: 'aircraft', label: '机型' },
  { id: 'layout', label: '客舱布局' },
  { id: 'luminaires', label: '灯具' },
  { id: 'scenario', label: '情景编排' },
  { id: 'preview', label: '客舱预览' },
  { id: 'report', label: '照度报告' },
];

interface AppState {
  page: PageId;
  aircraftId: string | null;
  scenarioId: string | null;
}

const KEY = 'cms-ui-state-v1';
const listeners = new Set<() => void>();

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaultState(), ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return defaultState();
}

function defaultState(): AppState {
  return { page: 'preview', aircraftId: null, scenarioId: null };
}

let state: AppState = load();

function persist() {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export const appState = {
  get(): AppState {
    return state;
  },
  set(patch: Partial<AppState>) {
    state = { ...state, ...patch };
    persist();
    if (patch.page) location.hash = patch.page;
    emit();
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  ensureAircraft(): string | null {
    if (state.aircraftId && store.aircraftFor(state.aircraftId)) return state.aircraftId;
    const first = store.cache.aircraft[0];
    if (first) {
      state = { ...state, aircraftId: first.id };
      persist();
    }
    return state.aircraftId;
  },
  ensureScenario(aircraftId: string): string | null {
    if (state.scenarioId) {
      const scn = store.cache.scenarios.find((s) => s.id === state.scenarioId && s.aircraftId === aircraftId);
      if (scn) return scn.id;
    }
    const first = store.scenariosFor(aircraftId)[0];
    if (first) {
      state = { ...state, scenarioId: first.id };
      persist();
    }
    return state.scenarioId;
  },
};

function emit() {
  for (const fn of listeners) fn();
}

export function pageFromHash(): PageId {
  const h = location.hash.replace('#', '') as PageId;
  return PAGES.some((p) => p.id === h) ? h : 'preview';
}
