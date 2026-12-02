// ============================================================
// 客舱预览页:three.js 自定义光照渲染 + 任意座位视角
// ============================================================

import type { ScenarioState } from '../../types';
import { store } from '../../db/store';
import { appState } from '../appState';
import { h, clear, fmtTime } from '../dom';
import { CabinRenderer } from '../../three/CabinRenderer';
import { evaluateScenario } from '../../core/scenario';

const PHASE_LABEL: Record<string, string> = {
  boarding: '登机',
  cruise: '巡航',
  sleep: '睡眠',
  sunrise: '日出',
};

export function renderPreviewPage(root: HTMLElement) {
  const aircraftId = appState.ensureAircraft();
  if (!aircraftId) { root.append(h('p', {}, '请先选择机型')); return; }
  const ac = store.aircraftFor(aircraftId)!;
  const layout = store.layoutFor(aircraftId)[0];
  const lums = store.luminairesFor(aircraftId);
  const scenarioId = appState.ensureScenario(aircraftId);
  const scenario = store.cache.scenarios.find((s) => s.id === scenarioId) ?? store.scenariosFor(aircraftId)[0];

  if (!layout || !scenario) {
    clear(root);
    root.append(
      h('h2', { class: 'page-title' }, '客舱预览'),
      h('p', { class: 'page-sub' }, !layout ? '请先在客舱布局页创建布局。' : '请先在情景编排页创建情景。'),
    );
    return;
  }

  clear(root);
  root.append(
    h('h2', { class: 'page-title' }, `客舱预览 · ${ac.name}`),
    h('p', { class: 'page-sub' }, '灯光完全由自定义 shader 计算(无 three.js 内置光源);拖动时间轴或播放,渐变按确定性求值器逐帧更新。'),
  );

  const viewportHost = h('div', { class: 'viewport' });
  const sidePanel = h('div', { class: 'side-panel' });
  root.append(h('div', { class: 'preview-wrap' }, viewportHost, sidePanel));

  const renderer = new CabinRenderer(viewportHost);
  renderer.loadCabin(ac, layout, store.cache.seatSpecs, lums);
  renderer.gotoOverview();

  // ---- 播放状态 ----
  const play = { running: false, t: 0, speed: 1 };
  let lastWall = 0;
  let raf = 0;
  let currentState: ScenarioState | null = null;

  const hud = h('div', { class: 'hud' });
  viewportHost.append(hud);

  const timeLabel = h('span', { class: 'mono' }, fmtTime(0));
  const phaseTag = h('span', { class: 'tag boarding' }, '登机');

  function pushState(t: number) {
    play.t = Math.max(0, Math.min(scenario.totalDurationSec, t));
    currentState = evaluateScenario(scenario, lums, play.t);
    renderer.applyState(currentState);
    updateHud();
    slider.value = String(play.t);
    timeLabel.textContent = fmtTime(play.t);
    phaseTag.className = `tag ${currentState.phaseId}`;
    phaseTag.textContent = PHASE_LABEL[currentState.phaseId];
  }

  function updateHud() {
    if (!currentState) return;
    const active = currentState.luminaires.filter((s) => s.level > 0.01).length;
    clear(hud);
    hud.append(
      h('div', {}, h('b', {}, scenario.name)),
      h('div', {}, `航段: ${PHASE_LABEL[currentState.phaseId]} · ${fmtTime(play.t)} / ${fmtTime(scenario.totalDurationSec)}`),
      h('div', { class: 'muted' }, `点亮灯具 ${active} / ${currentState.luminaires.length} · 天空太阳强度 ${currentState.sky.sunIntensity.toFixed(2)}`),
    );
  }

  // ---- 传输控制 ----
  const slider = h('input', {
    type: 'range', min: '0', max: String(scenario.totalDurationSec), step: '0.1', value: '0',
    onInput: (e: Event) => {
      play.running = false;
      playBtn.textContent = '播放';
      pushState(Number((e.target as HTMLInputElement).value));
    },
  }) as HTMLInputElement;

  const playBtn = h('button', {
    onClick: () => {
      play.running = !play.running;
      playBtn.textContent = play.running ? '暂停' : '播放';
      if (play.running) {
        if (play.t >= scenario.totalDurationSec - 0.1) pushState(0);
        lastWall = performance.now();
      }
    },
  }, '播放');

  const tick = (wall: number) => {
    raf = requestAnimationFrame(tick);
    if (!play.running) { lastWall = wall; return; }
    const dt = (wall - lastWall) / 1000;
    lastWall = wall;
    const next = play.t + dt * play.speed;
    if (next >= scenario.totalDurationSec) {
      pushState(scenario.totalDurationSec);
      play.running = false;
      playBtn.textContent = '播放';
      return;
    }
    pushState(next);
  };
  raf = requestAnimationFrame(tick);

  // ---- 侧栏 ----
  const seatSelect = h('select', {
    onChange: (e: Event) => {
      const id = (e.target as HTMLSelectElement).value;
      if (id === 'overview') renderer.gotoOverview();
      else {
        const seat = renderer.seats.find((s) => s.id === id);
        if (seat) renderer.gotoSeat(seat);
      }
    },
  },
    h('option', { value: 'overview' }, '全景俯瞰'),
    ...renderer.seats.map((s) =>
      h('option', { value: s.id }, `${s.rowNumber}${s.letter} · ${s.seatClass}`)),
  );

  const phaseButtons = scenario.phases.map((p) =>
    h('button', {
      class: 'small ghost',
      onClick: () => {
        play.running = false;
        playBtn.textContent = '播放';
        pushState(p.startSec + 0.05);
      },
    }, `${PHASE_LABEL[p.id]} ${fmtTime(p.startSec)}`),
  );

  sidePanel.append(
    h('div', { class: 'card' },
      h('h3', {}, '播放控制'),
      h('div', { class: 'transport' }, playBtn, timeLabel),
      slider,
      h('div', { class: 'toolbar', style: 'margin-top:8px' }, ...phaseButtons),
      h('label', { class: 'field', style: 'margin-top:8px' }, h('span', {}, h('b', {}, '播放速度')),
        h('select', {
          onChange: (e: Event) => { play.speed = Number((e.target as HTMLSelectElement).value); },
        },
        h('option', { value: '0.5' }, '0.5×'),
        h('option', { value: '1', selected: true }, '1×'),
        h('option', { value: '2' }, '2×'),
        h('option', { value: '4' }, '4×'))),
    ),
    h('div', { class: 'card' },
      h('h3', {}, '视角'),
      seatSelect,
      h('p', { class: 'muted', style: 'margin-bottom:0' }, '选择座位进入第一人称视角(眼位 = 坐垫上方 0.78m,朝机头);鼠标拖拽环视,滚轮缩放。'),
      h('button', { class: 'small ghost', style: 'margin-top:8px', onClick: () => {
        (seatSelect as HTMLSelectElement).value = 'overview';
        renderer.gotoOverview();
      } }, '回到全景'),
    ),
    lumStatusCard(() => currentState),
  );

  pushState(0);

  // 路由切走时释放 WebGL 资源
  const unsub = appState.subscribe(() => {
    // 简单策略:容器被清空即销毁
    if (!viewportHost.isConnected) {
      cancelAnimationFrame(raf);
      renderer.dispose();
      unsub();
    }
  });
}

function lumStatusCard(getState: () => ScenarioState | null) {
  const host = h('div', { class: 'card' }, h('h3', {}, '当前灯光状态'));
  const body = h('div', {});
  host.append(body);
  const render2 = () => {
    const st = getState();
    if (!st) return;
    clear(body);
    const grouped = new Map<string, { name: string; level: number; hex: string }[]>();
    for (const s of st.luminaires) {
      const lum = store.cache.luminaires.find((l) => l.id === s.luminaireId);
      const key = lum?.kind ?? 'x';
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push({ name: lum?.name ?? s.luminaireId, level: s.level, hex: s.colorHex });
    }
    for (const [kind, arr] of grouped) {
      const avg = arr.reduce((a, x) => a + x.level, 0) / arr.length;
      body.append(
        h('div', { class: 'legend-row' },
          h('span', { class: `tag ${kind}` }, kind),
          h('span', { class: 'muted', style: 'flex:1' }, `${arr.length} 个`),
          h('span', { class: 'mono' }, `均亮度 ${(avg * 100).toFixed(0)}%`)),
      );
    }
    requestAnimationFrame(render2);
  };
  render2();
  return host;
}

