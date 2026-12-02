// ============================================================
// 客舱布局页:座椅排/块、过道、行李架、厨房厕所模块
// ============================================================

import type { AircraftModel, CabinLayout, CabinModule, SeatRow } from '../../types';
import { store } from '../../db/store';
import { appState } from '../appState';
import { h, clear, toast, confirmDialog } from '../dom';
import { aisleCenterX, crownY, deriveSeats, uid } from '../../core/geometry';

function planSvg(ac: AircraftModel, layout: CabinLayout) {
  const seats = deriveSeats(layout, store.cache.seatSpecs);
  const W = 1000;
  const margin = 60;
  const zMin = -ac.cabinLength / 2;
  const zMax = ac.cabinLength / 2;
  const zToX = (z: number) => margin + ((z - zMin) / (zMax - zMin)) * (W - margin * 2);
  const scaleX = (W - margin * 2) / (zMax - zMin);
  const halfW = ac.crossSection.halfWidth;
  const H = halfW * 2 * scaleX + 80;
  const yCenter = H / 2;
  const yFor = (x: number) => yCenter - x * scaleX;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', '100%');
  svg.style.background = '#111826';
  svg.style.borderRadius = '10px';

  // 机身轮廓
  const hull = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  hull.setAttribute('x', String(margin));
  hull.setAttribute('y', String(yFor(halfW)));
  hull.setAttribute('width', String(W - margin * 2));
  hull.setAttribute('height', String(halfW * 2 * scaleX));
  hull.setAttribute('rx', '24');
  hull.setAttribute('fill', 'rgba(79,140,255,0.06)');
  hull.setAttribute('stroke', '#4f8cff');
  hull.setAttribute('stroke-width', '2');
  svg.append(hull);

  // 过道
  for (const ax of aisleCenterX(ac, layout)) {
    const lane = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    lane.setAttribute('x', String(margin));
    lane.setAttribute('y', String(yFor(ax + layout.aisleWidth / 2)));
    lane.setAttribute('width', String(W - margin * 2));
    lane.setAttribute('height', String(layout.aisleWidth * scaleX));
    lane.setAttribute('fill', 'rgba(255,255,255,0.05)');
    svg.append(lane);
  }

  // 模块
  for (const mod of layout.modules) {
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    r.setAttribute('x', String(zToX(mod.zCenter - mod.length / 2)));
    r.setAttribute('y', String(yFor(mod.width / 2)));
    r.setAttribute('width', String(mod.length * scaleX));
    r.setAttribute('height', String(mod.width * scaleX));
    r.setAttribute('fill', mod.color);
    r.setAttribute('opacity', '0.85');
    r.setAttribute('rx', '6');
    svg.append(r);
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', String(zToX(mod.zCenter)));
    t.setAttribute('y', String(yCenter + 4));
    t.setAttribute('fill', '#e6ebf4');
    t.setAttribute('font-size', '11');
    t.setAttribute('text-anchor', 'middle');
    t.textContent = mod.name;
    svg.append(t);
  }

  // 座椅
  const seatW = 0.46 * scaleX * 0.9;
  for (const s of seats) {
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    r.setAttribute('x', String(zToX(s.position.z) - seatW / 2));
    r.setAttribute('y', String(yFor(s.position.x + s.spec.seatWidth / 2)));
    r.setAttribute('width', String(seatW));
    r.setAttribute('height', String(s.spec.seatWidth * scaleX * 0.92));
    r.setAttribute('rx', '2');
    r.setAttribute('fill', s.spec.cushionColor);
    r.setAttribute('stroke', 'rgba(0,0,0,0.4)');
    svg.append(r);
  }

  // 排号
  const seen = new Set<number>();
  for (const s of seats) {
    if (seen.has(s.rowNumber)) continue;
    seen.add(s.rowNumber);
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', String(zToX(s.position.z)));
    t.setAttribute('y', String(yFor(halfW) - 8));
    t.setAttribute('fill', '#93a0b4');
    t.setAttribute('font-size', '10');
    t.setAttribute('text-anchor', 'middle');
    t.textContent = String(s.rowNumber);
    svg.append(t);
  }
  return svg;
}

function rowEditor(row: SeatRow, ac: AircraftModel, onSave: (r: SeatRow) => void, onDelete: () => void) {
  const draft = structuredClone(row);
  const specOptions = store.cache.seatSpecs.map((s) =>
    h('option', { value: s.id, selected: s.id === draft.seatSpecId ? true : undefined }, s.name),
  );
  const blocksHost = h('div', {});
  const drawBlocks = () => {
    clear(blocksHost);
    draft.blockCounts.forEach((n, i) => {
      blocksHost.append(
        h('label', { class: 'field' },
          h('span', {}, h('b', {}, `块 ${i + 1} 座位数`)),
          h('input', {
            type: 'number', min: '1', max: '5', value: String(n),
            onChange: (e: Event) => { draft.blockCounts[i] = Number((e.target as HTMLInputElement).value); },
          })),
      );
    });
  };
  drawBlocks();

  return h('dialog', { class: 'row-dialog' },
    h('h3', { style: 'margin-top:0' }, `编辑第 ${draft.rowNumber} 排`),
    h('div', { class: 'grid cols-2' },
      h('label', { class: 'field' }, h('span', {}, h('b', {}, '排号')),
        h('input', { type: 'number', value: String(draft.rowNumber), onChange: (e: Event) => { draft.rowNumber = Number((e.target as HTMLInputElement).value); } })),
      h('label', { class: 'field' }, h('span', {}, h('b', {}, '座椅规格')),
        h('select', { onChange: (e: Event) => { draft.seatSpecId = (e.target as HTMLSelectElement).value; } }, ...specOptions)),
    ),
    h('div', { class: 'grid cols-3', style: 'margin-top:10px' }, blocksHost),
    h('div', { class: 'toolbar', style: 'margin-top:12px' },
      h('button', { class: 'small ghost', onClick: () => { draft.blockCounts.push(2); drawBlocks(); } }, '加块'),
      h('button', { class: 'small ghost', onClick: () => { if (draft.blockCounts.length > ac.aisleCount + 1) { draft.blockCounts.pop(); drawBlocks(); } } }, '减块'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'danger small', onClick: onDelete }, '删除本排'),
      h('button', {
        onClick: () => {
          if (draft.blockCounts.length !== ac.aisleCount + 1) return toast(`块数必须为 ${ac.aisleCount + 1}`);
          onSave(draft);
        },
      }, '保存'),
      h('button', { class: 'ghost', onClick: () => (document.querySelector('dialog.row-dialog') as HTMLDialogElement)?.close() }, '关闭'),
    ),
  ) as HTMLDialogElement;
}

export function renderLayoutPage(root: HTMLElement) {
  const aircraftId = appState.ensureAircraft();
  if (!aircraftId) { root.append(h('p', {}, '请先创建机型')); return; }
  const ac = store.aircraftFor(aircraftId)!;
  const layouts = store.layoutFor(aircraftId);
  const layout = layouts[0];

  const draw = () => {
    clear(root);
    root.append(
      h('h2', { class: 'page-title' }, `客舱布局 · ${ac.name}`),
      h('p', { class: 'page-sub' }, '块间为过道;排 z 由首排位置与座椅排距自动推出。俯视图标注了排号与厨房/厕所位置。'),
    );
    if (!layout) {
      root.append(newLayoutCard(ac, draw));
      return;
    }
    const seats = deriveSeats(layout, store.cache.seatSpecs);
    root.append(
      h('div', { class: 'card' },
        h('h3', {}, '俯视图'),
        planSvg(ac, layout),
        h('p', { class: 'muted', style: 'margin-top:8px' },
          `共 ${seats.length} 座 · ${layout.rows.length} 排 · 拱顶高 ${crownY(ac.crossSection).toFixed(2)}m`),
      ),
      layoutParamsCard(ac, layout, draw),
      rowsCard(ac, layout, draw),
      modulesCard(ac, layout, draw),
    );
  };
  draw();
}

function layoutParamsCard(ac: AircraftModel, layout: CabinLayout, draw: () => void) {
  const draft = structuredClone(layout);
  const field = (key: 'aisleWidth' | 'firstRowZ' | 'lastRowZ' | 'binDepth' | 'binWidth', labelTxt: string, step = 0.05) =>
    h('label', { class: 'field' }, h('span', {}, h('b', {}, labelTxt)),
      h('input', {
        type: 'number', step: String(step), value: String(draft[key]),
        onChange: (e: Event) => { (draft as unknown as Record<string, number>)[key] = Number((e.target as HTMLInputElement).value); },
      }));
  return h('div', { class: 'card' },
    h('h3', {}, '布局参数'),
    h('div', { class: 'grid cols-3' },
      field('aisleWidth', '过道宽 (m)', 0.01),
      field('firstRowZ', '首排 z (m)'),
      field('lastRowZ', '末排边界 z (m)'),
      field('binDepth', '行李架下垂深 (m)', 0.02),
      field('binWidth', '行李架宽 (m)', 0.02),
    ),
    h('div', { class: 'toolbar', style: 'margin-top:12px' },
      h('button', {
        onClick: async () => {
          draft.updatedAt = Date.now();
          await store.saveLayout(draft);
          toast('布局参数已保存');
          draw();
        },
      }, '保存参数'),
    ),
  );
}

function rowsCard(ac: AircraftModel, layout: CabinLayout, draw: () => void) {
  const openEditor = (row: SeatRow) => {
    const dlg = rowEditor(
      row,
      ac,
      async (saved) => {
        const idx = layout.rows.findIndex((r) => r.id === saved.id);
        const next = structuredClone(layout);
        next.rows[idx] = saved;
        next.updatedAt = Date.now();
        await store.saveLayout(next);
        dlg.close();
        draw();
      },
      async () => {
        const next = structuredClone(layout);
        next.rows = next.rows.filter((r) => r.id !== row.id);
        next.updatedAt = Date.now();
        await store.saveLayout(next);
        dlg.close();
        draw();
      },
    );
    document.body.append(dlg);
    dlg.showModal();
    dlg.onclose = () => dlg.remove();
  };

  const addRow = async () => {
    const maxNo = Math.max(0, ...layout.rows.map((r) => r.rowNumber));
    const blocks = ac.aisleCount === 1 ? [3, 3] : [3, 4, 3];
    const next = structuredClone(layout);
    next.rows.push({
      id: uid('row'),
      rowNumber: maxNo + 1,
      seatSpecId: store.cache.seatSpecs[0]?.id ?? 'spec-economy',
      blockCounts: blocks,
    });
    next.updatedAt = Date.now();
    await store.saveLayout(next);
    draw();
  };

  return h('div', { class: 'card' },
    h('h3', {}, `座椅排 (${layout.rows.length})`),
    h('table', {},
      h('thead', {}, h('tr', {},
        h('th', {}, '排号'), h('th', {}, '规格'), h('th', {}, '块布局'), h('th', {}, '座位数'), h('th', {}, ''))),
      h('tbody', {},
        ...layout.rows.map((row) => {
          const spec = store.seatSpec(row.seatSpecId);
          return h('tr', {},
            h('td', { class: 'mono' }, String(row.rowNumber)),
            h('td', {}, spec?.name ?? '?'),
            h('td', { class: 'mono' }, row.blockCounts.join(' — ')),
            h('td', {}, String(row.blockCounts.reduce((a, b) => a + b, 0))),
            h('td', {}, h('button', { class: 'small ghost', onClick: () => openEditor(row) }, '编辑')),
          );
        }),
      ),
    ),
    h('div', { class: 'toolbar', style: 'margin-top:10px' },
      h('button', { class: 'small', onClick: addRow }, '追加一排'),
      h('button', {
        class: 'small ghost',
        onClick: async () => {
          if (!(await confirmDialog('确认删除最后一排?'))) return;
          const next = structuredClone(layout);
          next.rows.pop();
          next.updatedAt = Date.now();
          await store.saveLayout(next);
          draw();
        },
      }, '删除末排'),
    ),
  );
}

function modulesCard(ac: AircraftModel, layout: CabinLayout, draw: () => void) {
  const addModule = async (kind: CabinModule['kind']) => {
    const next = structuredClone(layout);
    next.modules.push({
      id: uid('mod'),
      kind,
      name: kind === 'galley' ? '新厨房' : kind === 'lavatory' ? '新厕所' : '新储物柜',
      zCenter: next.modules.length ? 0 : -ac.cabinLength / 2 + 2,
      length: 1.2,
      width: kind === 'galley' ? 2.4 : 1.2,
      color: kind === 'galley' ? '#8a8f98' : '#9aa0a8',
    });
    next.updatedAt = Date.now();
    await store.saveLayout(next);
    draw();
  };

  return h('div', { class: 'card' },
    h('h3', {}, '厨房 / 厕所 / 储物柜'),
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, '名称'), h('th', {}, '类型'), h('th', {}, 'z 中心'), h('th', {}, '长×宽'), h('th', {}, ''))),
      h('tbody', {},
        ...layout.modules.map((mod) => h('tr', {},
          h('td', {}, mod.name),
          h('td', {}, mod.kind),
          h('td', { class: 'mono' }, mod.zCenter.toFixed(2)),
          h('td', { class: 'mono' }, `${mod.length} × ${mod.width} m`),
          h('td', {}, h('button', {
            class: 'small danger',
            onClick: async () => {
              const next = structuredClone(layout);
              next.modules = next.modules.filter((m) => m.id !== mod.id);
              next.updatedAt = Date.now();
              await store.saveLayout(next);
              draw();
            },
          }, '删除')),
        )),
      ),
    ),
    h('div', { class: 'toolbar', style: 'margin-top:10px' },
      h('button', { class: 'small ghost', onClick: () => addModule('galley') }, '加厨房'),
      h('button', { class: 'small ghost', onClick: () => addModule('lavatory') }, '加厕所'),
      h('button', { class: 'small ghost', onClick: () => addModule('closet') }, '加储物柜'),
    ),
  );
}

function newLayoutCard(ac: AircraftModel, draw: () => void) {
  const draft: CabinLayout = {
    id: uid('lay'),
    aircraftId: ac.id,
    name: `${ac.name} 自定义布局`,
    aisleWidth: ac.aisleCount === 1 ? 0.5 : 0.55,
    firstRowZ: -ac.cabinLength / 2 + 2.5,
    lastRowZ: ac.cabinLength / 2 - 2.5,
    binDepth: 0.45,
    binWidth: 0.55,
    rows: [],
    modules: [],
    updatedAt: Date.now(),
  };
  return h('div', { class: 'card' },
    h('h3', {}, '该机型还没有布局,创建一套'),
    h('label', { class: 'field' }, h('span', {}, h('b', {}, '布局名称')),
      h('input', { value: draft.name, onInput: (e: Event) => { draft.name = (e.target as HTMLInputElement).value; } })),
    h('div', { class: 'toolbar', style: 'margin-top:12px' },
      h('button', {
        onClick: async () => {
          await store.saveLayout(draft);
          toast('布局已创建,开始追加座椅排');
          draw();
        },
      }, '创建空布局'),
    ),
  );
}

