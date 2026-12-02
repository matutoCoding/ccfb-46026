// ============================================================
// 情景编排页:航段 + 时间轴关键帧,颜色/亮度渐变
// ============================================================

import type { FlightPhase, Keyframe, LuminaireKind, Scenario } from '../../types';
import { store } from '../../db/store';
import { appState } from '../appState';
import { h, clear, toast, confirmDialog, fmtTime } from '../dom';
import { EASING_OPTIONS } from '../../core/easing';
import { evaluateScenario } from '../../core/scenario';
import { buildControllerFile, buildTimelineCsv, downloadText } from '../../core/exporter';
import { uid } from '../../core/geometry';

const PHASE_COLORS: Record<string, string> = {
  boarding: '#4f8cff',
  cruise: '#3ecf8e',
  sleep: '#7878dc',
  sunrise: '#ff9e5a',
};

const KIND_TARGETS: { id: LuminaireKind | 'all'; label: string }[] = [
  { id: 'all', label: '全部灯具' },
  { id: 'cove', label: '檐口灯带' },
  { id: 'sidewall', label: '侧壁洗墙' },
  { id: 'reading', label: '阅读灯' },
  { id: 'floor', label: '地脚灯带' },
  { id: 'spot', label: '重点射灯' },
];

function targetLabel(kf: Keyframe): string {
  if (kf.target.kind === 'all') return '全部灯具';
  if (kf.target.kind === 'group') return `组:${kf.target.group}`;
  return `${kf.target.ids.length} 个指定灯具`;
}

export function renderScenarioPage(root: HTMLElement) {
  const aircraftId = appState.ensureAircraft();
  if (!aircraftId) { root.append(h('p', {}, '请先选择机型')); return; }
  const ac = store.aircraftFor(aircraftId)!;
  const scenarioId = appState.ensureScenario(aircraftId);
  const scenario = store.cache.scenarios.find((s) => s.id === scenarioId) ?? store.scenariosFor(aircraftId)[0];
  const selectedKf = { id: null as string | null };

  if (!scenario) {
    clear(root);
    root.append(h('h2', { class: 'page-title' }, '情景编排'), noScenarioCard(ac.id, aircraftId));
    return;
  }

  const draw = () => {
    clear(root);
    const lums = store.luminairesFor(aircraftId);
    const probeT = { t: 0 };
    const probeHost = h('div', {});
    const refreshProbe = () => {
      const st = evaluateScenario(scenario, lums, probeT.t);
      clear(probeHost);
      probeHost.append(
        h('div', { class: 'grid cols-3' },
          ...st.luminaires.slice(0, 9).map((s) =>
            h('div', { class: 'legend-row' },
              h('span', { class: 'swatch', style: `background:${s.colorHex}` }),
              h('span', { class: 'mono muted', style: 'flex:1' },
                lums.find((l) => l.id === s.luminaireId)?.name ?? s.luminaireId),
              h('span', { class: 'mono' }, `${(s.level * 100).toFixed(0)}%`))),
        ),
        ...(st.luminaires.length > 9
          ? [h('p', { class: 'muted' }, `…其余 ${st.luminaires.length - 9} 个状态相同结构,预览页可见全部`)]
          : []),
      );
    };

    root.append(
      h('h2', { class: 'page-title' }, `情景编排 · ${scenario.name}`),
      h('p', { class: 'page-sub' }, '渐变在 linear-sRGB 空间按缓动函数插值;同一时刻求值结果与播放历史无关(纯函数)。'),
      phaseCard(scenario, draw),
      timelineCard(scenario, selectedKf, draw),
      keyframeTableCard(scenario, selectedKf, draw, probeT, refreshProbe, probeHost),
      exportCard(scenario, ac.id, lums),
    );
    refreshProbe();
  };
  draw();
}

// ---------- 航段 ----------

function phaseCard(scenario: Scenario, draw: () => void) {
  const updatePhase = async (phase: FlightPhase, patch: Partial<FlightPhase>) => {
    const next = structuredClone(scenario);
    const p = next.phases.find((x) => x.id === phase.id)!;
    Object.assign(p, patch);
    next.updatedAt = Date.now();
    await store.saveScenario(next);
    draw();
  };

  return h('div', { class: 'card' },
    h('h3', {}, '航段定义'),
    h('div', { class: 'grid cols-2' },
      ...scenario.phases.map((p) =>
        h('div', { style: `border-left:3px solid ${PHASE_COLORS[p.id]};padding-left:10px` },
          h('div', { style: 'display:flex;align-items:center;gap:8px' },
            h('span', { class: `tag ${p.id}` }, p.name),
            h('span', { class: 'mono muted' }, `${fmtTime(p.startSec)} 起 · ${p.durationSec}s`),
          ),
          h('div', { class: 'grid cols-2', style: 'margin-top:8px' },
            h('label', { class: 'field' }, h('span', {}, '阅读区门槛 lux'),
              h('input', { type: 'number', value: String(p.readingLuxTarget),
                onChange: (e: Event) => updatePhase(p, { readingLuxTarget: Number((e.target as HTMLInputElement).value) }) })),
            h('label', { class: 'field' }, h('span', {}, '过道门槛 lux'),
              h('input', { type: 'number', value: String(p.aisleLuxTarget),
                onChange: (e: Event) => updatePhase(p, { aisleLuxTarget: Number((e.target as HTMLInputElement).value) }) })),
            h('label', { class: 'field' }, h('span', {}, '天空天顶色'),
              h('input', { type: 'color', value: p.sky.topColor,
                onChange: (e: Event) => updatePhase(p, { sky: { ...p.sky, topColor: (e.target as HTMLInputElement).value } }) })),
            h('label', { class: 'field' }, h('span', {}, '地平线色'),
              h('input', { type: 'color', value: p.sky.horizonColor,
                onChange: (e: Event) => updatePhase(p, { sky: { ...p.sky, horizonColor: (e.target as HTMLInputElement).value } }) })),
            h('label', { class: 'field' }, h('span', {}, '地面色'),
              h('input', { type: 'color', value: p.sky.groundColor,
                onChange: (e: Event) => updatePhase(p, { sky: { ...p.sky, groundColor: (e.target as HTMLInputElement).value } }) })),
            h('label', { class: 'field' }, h('span', {}, `太阳强度 ${p.sky.sunIntensity.toFixed(2)}`),
              h('input', { type: 'range', min: '0', max: '1', step: '0.02', value: String(p.sky.sunIntensity),
                onChange: (e: Event) => updatePhase(p, { sky: { ...p.sky, sunIntensity: Number((e.target as HTMLInputElement).value) } }) })),
          ),
        ),
      ),
    ),
  );
}

// ---------- 时间轴 ----------

function timelineCard(scenario: Scenario, selectedKf: { id: string | null }, draw: () => void) {
  const total = scenario.totalDurationSec;
  const pct = (t: number) => `${(t / total) * 100}%`;

  const bands = scenario.phases.map((p) =>
    h('div', {
      class: 'phase-band',
      style: `left:${pct(p.startSec)};width:${pct(p.durationSec)};background:${PHASE_COLORS[p.id]}`,
      title: `${p.name} ${fmtTime(p.startSec)}`,
    }),
  );

  const dots = scenario.keyframes
    .slice()
    .sort((a, b) => a.timeSec - b.timeSec)
    .map((kf) => {
      const color = kf.color ?? '#cccccc';
      return h('div', {
        class: `kf-dot ${selectedKf.id === kf.id ? 'selected' : ''}`,
        style: `left:${pct(kf.timeSec)};top:${kf.target.kind === 'all' ? '30%' : '62%'};background:${color}`,
        title: `${fmtTime(kf.timeSec)} · ${targetLabel(kf)} · level=${kf.level ?? '—'}`,
        onClick: () => { selectedKf.id = kf.id; draw(); },
      });
    });

  const playhead = h('div', { class: 'playhead', style: 'left:0%' });

  return h('div', { class: 'card' },
    h('h3', {}, '时间轴(上排=全局帧,下排=分组帧;点击圆点选中)'),
    h('div', { class: 'timeline' }, ...bands, ...dots, playhead),
    h('div', { class: 'toolbar', style: 'margin-top:10px' },
      ...scenario.phases.map((p) => h('span', { class: 'legend-row' },
        h('span', { style: `width:10px;height:10px;border-radius:2px;background:${PHASE_COLORS[p.id]};display:inline-block` }),
        h('span', {}, `${p.name} ${fmtTime(p.startSec)}`))),
      h('span', { class: 'spacer' }),
      h('span', { class: 'mono muted' }, `总时长 ${fmtTime(total)}`),
    ),
  );
}

// ---------- 关键帧表 + 编辑 ----------

function keyframeTableCard(
  scenario: Scenario,
  selectedKf: { id: string | null },
  draw: () => void,
  probeT: { t: number },
  refreshProbe: () => void,
  probeHost: HTMLElement,
) {
  const save = async (next: Scenario) => {
    next.updatedAt = Date.now();
    await store.saveScenario(next);
    draw();
  };

  const addKf = () => {
    const next = structuredClone(scenario);
    const kf: Keyframe = {
      id: uid('kf'),
      timeSec: Math.min(next.totalDurationSec, 30),
      phase: next.phases[0].id,
      target: { kind: 'group', group: 'cove' },
      level: 0.8,
      color: '#ffe7c4',
      easing: 'smoothstep',
    };
    next.keyframes.push(kf);
    selectedKf.id = kf.id;
    void save(next);
  };

  const current = scenario.keyframes.find((k) => k.id === selectedKf.id) ?? null;

  const editor = current ? kfEditor(scenario, current, async (patch) => {
    const next = structuredClone(scenario);
    const k = next.keyframes.find((x) => x.id === current.id)!;
    Object.assign(k, patch);
    if ('timeSec' in patch) k.phase = phaseAtTime(next, k.timeSec);
    await save(next);
  }, async () => {
    if (!(await confirmDialog('删除该关键帧?'))) return;
    const next = structuredClone(scenario);
    next.keyframes = next.keyframes.filter((x) => x.id !== current.id);
    selectedKf.id = null;
    await save(next);
  }) : h('p', { class: 'muted' }, '在时间轴上选择一个关键帧进行编辑,或新建。');

  return h('div', { class: 'card' },
    h('h3', {}, '关键帧'),
    h('div', { class: 'toolbar' },
      h('button', { class: 'small', onClick: addKf }, '新建关键帧'),
      h('span', { class: 'spacer' }),
      h('label', { class: 'field', style: 'flex-direction:row;align-items:center;gap:8px' },
        h('span', { class: 'muted' }, '探针时间'),
        h('input', {
          type: 'range', min: '0', max: String(scenario.totalDurationSec), value: String(probeT.t),
          style: 'width:220px',
          onInput: (e: Event) => { probeT.t = Number((e.target as HTMLInputElement).value); refreshProbe(); },
        }),
        h('span', { class: 'mono' }, fmtTime(probeT.t))),
    ),
    h('table', {},
      h('thead', {}, h('tr', {},
        h('th', {}, '时间'), h('th', {}, '航段'), h('th', {}, '目标'), h('th', {}, '亮度'), h('th', {}, '颜色'), h('th', {}, '缓动'), h('th', {}, ''))),
      h('tbody', {},
        ...scenario.keyframes.slice().sort((a, b) => a.timeSec - b.timeSec).map((kf) =>
          h('tr', { style: selectedKf.id === kf.id ? 'background:rgba(79,140,255,.12)' : undefined },
            h('td', { class: 'mono' }, fmtTime(kf.timeSec)),
            h('td', {}, h('span', { class: `tag ${kf.phase}` }, kf.phase)),
            h('td', {}, targetLabel(kf)),
            h('td', { class: 'mono' }, kf.level === null ? '不变' : `${(kf.level * 100).toFixed(0)}%`),
            h('td', {}, kf.color ? h('span', { class: 'swatch', style: `background:${kf.color}` }) : '不变'),
            h('td', { class: 'muted' }, EASING_OPTIONS.find((e) => e.id === kf.easing)?.label),
            h('td', {}, h('button', { class: 'small ghost', onClick: () => { selectedKf.id = kf.id; draw(); } }, '选中')),
          )),
      ),
    ),
    h('div', { style: 'margin-top:14px' }, editor),
    h('h4', { style: 'margin:16px 0 6px' }, '探针:该时刻实际灯光状态(确定性求值)'),
    probeHost,
  );
}

function phaseAtTime(scn: Scenario, t: number): FlightPhase['id'] {
  const sorted = scn.phases.slice().sort((a, b) => a.startSec - b.startSec);
  let cur = sorted[0];
  for (const p of sorted) if (t >= p.startSec) cur = p;
  return cur.id;
}

function kfEditor(
  scenario: Scenario,
  kf: Keyframe,
  onChange: (patch: Partial<Keyframe>) => void,
  onDelete: () => void,
) {
  return h('div', { class: 'grid cols-3', style: 'border:1px solid var(--border);border-radius:10px;padding:14px' },
    h('label', { class: 'field' }, h('span', {}, h('b', {}, '时间 (秒)')),
      h('input', {
        type: 'number', min: '0', max: String(scenario.totalDurationSec), value: String(kf.timeSec),
        onChange: (e: Event) => onChange({ timeSec: Number((e.target as HTMLInputElement).value) }),
      })),
    h('label', { class: 'field' }, h('span', {}, h('b', {}, '目标灯具')),
      h('select', {
        value: kf.target.kind === 'group' ? kf.target.group : kf.target.kind,
        onChange: (e: Event) => {
          const v = (e.target as HTMLSelectElement).value;
          if (v === 'all') onChange({ target: { kind: 'all' } });
          else onChange({ target: { kind: 'group', group: v as LuminaireKind } });
        },
      }, ...KIND_TARGETS.map((t) => h('option', { value: t.id }, t.label)))),
    h('label', { class: 'field' }, h('span', {}, h('b', {}, '缓动')),
      h('select', {
        value: kf.easing,
        onChange: (e: Event) => onChange({ easing: (e.target as HTMLSelectElement).value as Keyframe['easing'] }),
      }, ...EASING_OPTIONS.map((e) => h('option', { value: e.id }, e.label)))),
    h('label', { class: 'field' }, h('span', {}, h('b', {}, `亮度 ${kf.level === null ? '不变' : (kf.level * 100).toFixed(0) + '%'}`)),
      h('input', {
        type: 'range', min: '0', max: '1', step: '0.01',
        value: String(kf.level ?? 0),
        onChange: (e: Event) => onChange({ level: Number((e.target as HTMLInputElement).value) }),
      })),
    h('label', { class: 'field' }, h('span', {}, h('b', {}, '颜色 (sRGB,内部转 linear 插值)')),
      h('input', {
        type: 'color', value: kf.color ?? '#ffffff',
        onChange: (e: Event) => onChange({ color: (e.target as HTMLInputElement).value }),
      })),
    h('div', { style: 'display:flex;align-items:flex-end;gap:8px' },
      h('button', { class: 'small ghost', onClick: () => onChange({ level: null }) }, '亮度保持'),
      h('button', { class: 'small ghost', onClick: () => onChange({ color: null }) }, '颜色保持'),
      h('button', { class: 'small danger', style: 'margin-left:auto', onClick: onDelete }, '删除帧'),
    ),
  );
}

// ---------- 导出 ----------

function exportCard(scenario: Scenario, aircraftId: string, lums: ReturnType<typeof store.luminairesFor>) {
  const ac = store.aircraftFor(aircraftId)!;
  return h('div', { class: 'card' },
    h('h3', {}, '导出灯光控制器情景文件'),
    h('p', { class: 'muted' },
      'JSON 按 1 秒步长采样全部灯具的 level + linear RGB,固定键序与小数位;同一方案每次导出内容一致(不含时间戳)。'),
    h('div', { class: 'toolbar' },
      h('button', {
        onClick: () => {
          const file = buildControllerFile(scenario, ac, lums, 1);
          downloadText(`${scenario.id}-controller.json`, JSON.stringify(file, null, 2), 'application/json');
          toast(`已导出 ${file.timeline.length} 秒指令表`);
        },
      }, '导出控制器 JSON'),
      h('button', {
        class: 'ghost',
        onClick: () => {
          const csv = buildTimelineCsv(scenario, lums, 5);
          downloadText(`${scenario.id}-timeline.csv`, csv, 'text/csv');
          toast('已导出 CSV 时间轴(5 秒步长)');
        },
      }, '导出 CSV 核对表'),
    ),
  );
}

function noScenarioCard(aircraftId: string, _selectedId: string) {
  return h('div', { class: 'card' },
    h('p', {}, '该机型还没有情景。'),
    h('button', {
      onClick: async () => {
        const scn: Scenario = {
          id: uid('scn'),
          aircraftId,
          name: '新情景',
          totalDurationSec: 600,
          phases: [],
          keyframes: [],
          updatedAt: Date.now(),
        };
        await store.saveScenario(scn);
        appState.set({ scenarioId: scn.id });
      },
    }, '创建空情景'),
  );
}
