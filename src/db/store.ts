// ============================================================
// 数据仓库:IndexedDB 读写 + 内存缓存 + 变更订阅 + 种子引导
// ============================================================

import type {
  AircraftModel,
  CabinLayout,
  Luminaire,
  Scenario,
  SeatSpec,
} from '../types';
import { idb, type StoreName } from './indexeddb';
import { buildSeedBundle } from '../data/seed';

interface DataCache {
  aircraft: AircraftModel[];
  seatSpecs: SeatSpec[];
  layouts: CabinLayout[];
  luminaires: Luminaire[];
  scenarios: Scenario[];
}

type Listener = () => void;

class Store {
  cache: DataCache = { aircraft: [], seatSpecs: [], layouts: [], luminaires: [], scenarios: [] };
  private listeners = new Set<Listener>();
  private loaded = false;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  async init(forceReseed = false): Promise<void> {
    if (forceReseed) {
      await Promise.all(
        (['aircraft', 'seatSpecs', 'layouts', 'luminaires', 'scenarios'] as StoreName[]).map((s) =>
          idb.clear(s),
        ),
      );
    }
    const aircraftCount = await idb.count('aircraft');
    if (aircraftCount === 0) {
      const seed = buildSeedBundle();
      await idb.putAll('aircraft', seed.aircraft);
      await idb.putAll('seatSpecs', seed.seatSpecs);
      await idb.putAll('layouts', seed.layouts);
      await idb.putAll('luminaires', seed.luminaires);
      await idb.putAll('scenarios', seed.scenarios);
    }
    await this.reload();
  }

  async reload(): Promise<void> {
    const [aircraft, seatSpecs, layouts, luminaires, scenarios] = await Promise.all([
      idb.getAll<AircraftModel>('aircraft'),
      idb.getAll<SeatSpec>('seatSpecs'),
      idb.getAll<CabinLayout>('layouts'),
      idb.getAll<Luminaire>('luminaires'),
      idb.getAll<Scenario>('scenarios'),
    ]);
    this.cache = {
      aircraft: aircraft.sort((a, b) => a.name.localeCompare(b.name)),
      seatSpecs,
      layouts: layouts.sort((a, b) => a.name.localeCompare(b.name)),
      luminaires: luminaires.sort((a, b) => a.id.localeCompare(b.id)),
      scenarios: scenarios.sort((a, b) => a.name.localeCompare(b.name)),
    };
    this.loaded = true;
    this.emit();
  }

  // ---- 查询 ----
  aircraftFor(id: string) {
    return this.cache.aircraft.find((a) => a.id === id);
  }
  layoutFor(aircraftId: string) {
    return this.cache.layouts.filter((l) => l.aircraftId === aircraftId);
  }
  luminairesFor(aircraftId: string) {
    return this.cache.luminaires.filter((l) => l.aircraftId === aircraftId);
  }
  scenariosFor(aircraftId: string) {
    return this.cache.scenarios.filter((s) => s.aircraftId === aircraftId);
  }
  seatSpec(id: string) {
    return this.cache.seatSpecs.find((s) => s.id === id);
  }

  // ---- 写入 ----
  async saveAircraft(v: AircraftModel) {
    await idb.put('aircraft', v);
    await this.reload();
  }
  async saveLayout(v: CabinLayout) {
    await idb.put('layouts', v);
    await this.reload();
  }
  async saveLuminaire(v: Luminaire) {
    await idb.put('luminaires', v);
    await this.reload();
  }
  async saveLuminaires(v: Luminaire[]) {
    await idb.putAll('luminaires', v);
    await this.reload();
  }
  async saveScenario(v: Scenario) {
    await idb.put('scenarios', v);
    await this.reload();
  }
  async saveSeatSpec(v: SeatSpec) {
    await idb.put('seatSpecs', v);
    await this.reload();
  }

  async delete(store: StoreName, id: string) {
    await idb.remove(store, id);
    await this.reload();
  }

  get isLoaded() {
    return this.loaded;
  }
}

export const store = new Store();
