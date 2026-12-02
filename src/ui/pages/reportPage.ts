// ============================================================
// 照度报告页:阅读区/过道测点,不达标红色标出
// ============================================================

import type { IllumReport } from '../../types';
import { store } from '../../db/store';
import { appState } from '../appState';
import { h, clear, fmtTime } from '../dom';
import { evaluateScenario } from '../../core/scenario';
import { computeReport, summarize } from '../../core/photometry';
import { deriveSeats } from '../../core/geometry';
import { downloadText } from '../../core/exporter';

export function renderReportPage(root: HTMLElement) {
  const aircraftId = appState.ensureAircraft();
  if (!aircraftId) { root.append(h('p', {}, '请先选择机型')); return; }
  const ac = store.aircraftFor(aircraftId)!;
  const layout = store.layoutFor(aircraftId)[0];
  const lums = store.luminairesFor(aircraftId);
  const scenario = store.cache.scenarios.find((s) => s.id === appState.ensureScenario(aircraftId))
    ?? store.scenariosFor(aircraftId)[0];

  if (!layout || !scenario) {
    clear(root);
    root.append(h('h2', { class: 'page-title' }, '照度报告'),
      h('p', { class: 'page-sub' }, !layout ? '需要先完成客舱布局。' : '需要先创建情景。'));
    return;
  }

  const probe = { t: scenario.phases[0]?.startSec ?? 0 };

  const draw = () => {
    clear(root);
    const seats = deriveSeats(layout, store.cache.seatSpecs);
    const state = evaluateScenario(scenario, lums, probe.t);
    const report = computeReport(scenario, ac, layout, lums, state.luminaires, seats, probe.t);
    const sum = summarize(report);

    root.append(
      h('h2', { class: 'page-title' }, `照度报告 · ${ac.name}`),
      h('p', { class: 'page-sub' },
        '测点与 three.js 预览共用同一灯具分段模型;门槛值来自当前航段设定。此为方案阶段工程估算,不替代适航实测。'),
      timeSlider(scenario, probe, draw),
      summaryCards(report, sum),
      pointTable('阅读区照度(小桌板高度,法向朝上)', report.reading),
      pointTable('过道照度(地板面 0.02m)', report.aisle),
      exportBar(report),
    );
  };

  draw();
}

function timeSlider(scenario: ReturnType<typeof store.scenariosFor>[number], probe: { t: number }, draw: () => void) {
  return h('div', { class: 'card' },
    h('div', { class: 'transport' },
      h('span', { class: 'mono', style: 'min-width:56px' }, fmtTime(probe.t)),
      h('input', {
        type: 'range', min: '0', max: String(scenario.totalDurationSec), step: '1', value: String(probe.t),
        onInput: (e: Event) => { probe.t = Number((e.target as HTMLInputElement).value); draw(); },
      }),
    ),
    h('div', { class: 'toolbar', style: 'margin-top:8px' },
      ...scenario.phases.map((p) => h('button', {
        class: 'small ghost',
        onClick: () => { probe.t = p.startSec + 1; draw(); },
      }, `${p.name} ${fmtTime(p.startSec)}`)),
      ...[0, 0.25, 0.5, 0.75, 1].map((k) =>
        h('button', {
          class: 'small ghost',
          onClick: () => { probe.t = Math.round(k * scenario.totalDurationSec); draw(); },
        }, `${Math.round(k * 100)}%`)),
    ),
  );
}

function summaryCards(report: IllumReport, sum: ReturnType<typeof summarize>) {
  const stat = (k: string, v: string, sub: string) =>
    h('div', { class: 'stat' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v), h('span', { class: 'muted' }, sub));

  const rateEl = (rate: number) =>
    h('span', { class: rate >= 0.95 ? 'pass' : rate >= 0.7 ? '' : 'fail' }, `${(rate * 100).toFixed(1)}%`);

  return h('div', { class: 'grid cols-3' },
    h('div', { class: 'card' },
      h('h3', {}, '阅读区'),
      h('div', { class: 'grid cols-2' },
        stat('平均', `${sum.readingAvg.toFixed(0)} lux`, `最低 ${sum.readingMin.toFixed(0)} / 最高 ${sum.readingMax.toFixed(0)}`),
        h('div', { class: 'stat' }, h('span', { class: 'k' }, '达标率'), rateEl(report.readingPassRate),
          h('span', { class: 'muted' }, `门槛 ${report.reading[0]?.targetLux ?? '-'} lux · ${report.reading.filter((p) => !p.pass).length} 点不达标`)),
      ),
      miniBar(report.reading.map((p) => p.lux / Math.max(1, p.targetLux))),
    ),
    h('div', { class: 'card' },
      h('h3', {}, '过道'),
      h('div', { class: 'grid cols-2' },
        stat('平均', `${sum.aisleAvg.toFixed(0)} lux`, `最低 ${sum.aisleMin.toFixed(0)} / 最高 ${sum.aisleMax.toFixed(0)}`),
        h('div', { class: 'stat' }, h('span', { class: 'k' }, '达标率'), rateEl(report.aislePassRate),
          h('span', { class: 'muted' }, `门槛 ${report.aisle[0]?.targetLux ?? '-'} lux · ${report.aisle.filter((p) => !p.pass).length} 点不达标`)),
      ),
      miniBar(report.aisle.map((p) => p.lux / Math.max(1, p.targetLux))),
    ),
    h('div', { class: 'card' },
      h('h3', {}, '当前航段'),
      h('div', { style: 'font-size:15px;margin-bottom:8px' }, h('span', { class: `tag ${report.phaseId}` }, report.phaseId)),
      h('p', { class: 'muted' }, `时间点 ${fmtTime(report.timeSec)}s · 测点总数 ${report.reading.length + report.aisle.length}`),
      h('p', { class: 'muted', style: 'margin-bottom:0' }, '颜色条:相对门槛比值,<1 的区段即不达标。'),
    ),
  );
}

function miniBar(ratios: number[]) {
  const host = h('div', { style: 'display:flex;gap:2px;margin-top:10px;height:26px;align-items:flex-end' });
  const step = Math.max(1, Math.floor(ratios.length / 60));
  for (let i = 0; i < ratios.length; i += step) {
    const r = Math.min(1.6, ratios[i]);
    const color = r >= 1 ? 'var(--ok)' : r >= 0.7 ? 'var(--warn)' : 'var(--bad)';
    host.append(h('div', {
      style: `flex:1;min-width:2px;height:${(r / 1.6) * 100}%;background:${color};border-radius:2px 2px 0 0`,
      title: `比值 ${ratios[i].toFixed(2)}`,
    }));
  }
  return host;
}

function pointTable(title: string, points: IllumReport['reading']) {
  const fails = points.filter((p) => !p.pass).length;
  return h('div', { class: 'card' },
    h('h3', {}, title, h('span', { class: fails > 0 ? 'fail' : 'pass', style: 'margin-left:10px;font-size:12px' },
      fails > 0 ? `${fails} 点不达标` : '全部达标')),
    h('table', {},
      h('thead', {}, h('tr', {},
        h('th', {}, '测点'), h('th', {}, '位置 (x, y, z)'), h('th', {}, '实测 lux'), h('th', {}, '门槛 lux'), h('th', {}, '比值'), h('th', {}, '判定'), h('th', {}, '主要贡献灯具'))),
      h('tbody', {},
        ...points.map((p) => {
          const top = p.contributions.slice().sort((a, b) => b.lux - a.lux).slice(0, 2);
          return h('tr', { style: !p.pass ? 'background:rgba(255,107,107,.07)' : undefined },
            h('td', {}, p.label),
            h('td', { class: 'mono muted' }, `(${p.position.x.toFixed(2)}, ${p.position.y.toFixed(2)}, ${p.position.z.toFixed(2)})`),
            h('td', { class: 'mono', style: 'font-weight:700' }, p.lux.toFixed(1)),
            h('td', { class: 'mono muted' }, String(p.targetLux)),
            h('td', { class: 'mono' }, (p.lux / Math.max(1, p.targetLux)).toFixed(2)),
            h('td', {}, h('span', { class: p.pass ? 'pass' : 'fail' }, p.pass ? '达标' : '不达标')),
            h('td', { class: 'muted mono' }, top.map((c) => {
              const lum = store.cache.luminaires.find((l) => l.id === c.luminaireId);
              return `${lum?.name ?? c.luminaireId} ${c.lux.toFixed(0)}`;
            }).join('; ')),
          );
        }),
      ),
    ),
  );
}

function exportBar(report: IllumReport) {
  return h('div', { class: 'card' },
    h('h3', {}, '导出报告'),
    h('div', { class: 'toolbar' },
      h('button', {
        onClick: () => {
          const payload = {
            generatedBy: 'cabin-moodlight-studio',
            deterministic: true,
            ...report,
            reading: report.reading.map(stripContrib),
            aisle: report.aisle.map(stripContrib),
          };
          downloadText(`illum-report-t${Math.round(report.timeSec)}.json`, JSON.stringify(payload, null, 2), 'application/json');
        },
      }, '导出当前时间点 JSON'),
      h('button', {
        class: 'ghost',
        onClick: () => {
          const lines = ['kind,label,x,y,z,lux,targetLux,pass'];
          for (const p of [...report.reading, ...report.aisle]) {
            lines.push([p.kind, p.label, p.position.x, p.position.y, p.position.z, p.lux.toFixed(2), p.targetLux, p.pass].join(','));
          }
          downloadText(`illum-report-t${Math.round(report.timeSec)}.csv`, lines.join('\n'), 'text/csv');
        },
      }, '导出 CSV'),
    ),
  );
}

function stripContrib(p: IllumReport['reading'][number]) {
  const { contributions, ...rest } = p;
  void contributions;
  return rest;
}
