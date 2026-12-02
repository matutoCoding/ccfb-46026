// ============================================================
// 机型页:按机身截面 + 长度建模,带 2D 截面预览
// ============================================================

import type { AircraftModel } from '../../types';
import { store } from '../../db/store';
import { appState } from '../appState';
import { h, clear, toast, confirmDialog } from '../dom';
import { crownY, sectionOutline, uid, windowZPositions } from '../../core/geometry';

function sectionSvg(ac: AircraftModel): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const W = 360;
  const H = 260;
  svg.setAttribute('viewBox', `-2.6 -0.4 5.2 ${crownY(ac.crossSection) + 0.6}`);
  svg.setAttribute('width', String(W));
  svg.setAttribute('height', String(H));
  svg.style.background = '#111826';
  svg.style.borderRadius = '10px';

  const outline = sectionOutline(ac.crossSection, 30);
  const pts = outline.map((p) => `${p.x},${p.y}`).join(' ');
  const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  poly.setAttribute('points', pts);
  poly.setAttribute('fill', 'rgba(79,140,255,0.12)');
  poly.setAttribute('stroke', '#4f8cff');
  poly.setAttribute('stroke-width', '0.03');
  svg.append(poly);

  // 地板线
  const floor = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  floor.setAttribute('x1', String(-ac.crossSection.halfWidth));
  floor.setAttribute('x2', String(ac.crossSection.halfWidth));
  floor.setAttribute('y1', '0');
  floor.setAttribute('y2', '0');
  floor.setAttribute('stroke', '#93a0b4');
  floor.setAttribute('stroke-width', '0.02');
  svg.append(floor);

  // 舷窗位置标记
  for (const side of [-1, 1]) {
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', String(side * (ac.crossSection.halfWidth - 0.04)));
    c.setAttribute('cy', String(ac.window.sillY));
    c.setAttribute('r', '0.07');
    c.setAttribute('fill', '#ffd48a');
    svg.append(c);
  }

  // 尺寸标注文字
  const label = (x: number, y: number, text: string) => {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', String(x));
    t.setAttribute('y', String(y));
    t.setAttribute('fill', '#93a0b4');
    t.setAttribute('font-size', '0.16');
    t.textContent = text;
    svg.append(t);
  };
  label(-ac.crossSection.halfWidth, crownY(ac.crossSection) + 0.3,
    `半宽 ${ac.crossSection.halfWidth}m · 舱高 ${crownY(ac.crossSection).toFixed(2)}m`);
  return svg;
}

function sideSvg(ac: AircraftModel): SVGSVGElement {
  const total = ac.cabinLength + ac.noseLength + ac.tailLength;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `${-total / 2 - 0.5} -0.5 ${total + 1} 3.6`);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '180');
  svg.style.background = '#111826';
  svg.style.borderRadius = '10px';

  const top = crownY(ac.crossSection);
  const z0 = -ac.cabinLength / 2;
  const z1 = ac.cabinLength / 2;

  // 机身侧影(简化):圆柱段 + 收尖首尾
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute(
    'd',
    `M ${z0} 0 L ${z0} ${top} L ${z1} ${top} L ${z1} 0 Z
     M ${z0} ${top * 0.7} Q ${z0 - ac.noseLength} ${top * 0.5} ${z0 - ac.noseLength - 0.6} ${top * 0.35}
     M ${z1} ${top * 0.7} Q ${z1 + ac.tailLength} ${top * 0.6} ${z1 + ac.tailLength + 0.8} ${top * 0.9}`,
  );
  shape.setAttribute('fill', 'rgba(79,140,255,0.1)');
  shape.setAttribute('stroke', '#4f8cff');
  shape.setAttribute('stroke-width', '0.04');
  svg.append(shape);

  // 舷窗
  for (const z of windowZPositions(ac)) {
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    r.setAttribute('x', String(z - ac.window.width / 2));
    r.setAttribute('y', String(ac.window.sillY - ac.window.height / 2));
    r.setAttribute('width', String(ac.window.width));
    r.setAttribute('height', String(ac.window.height));
    r.setAttribute('fill', '#ffd48a');
    svg.append(r);
  }
  return svg;
}

function editor(ac: AircraftModel, onDone: () => void) {
  const draft: AircraftModel = structuredClone(ac);
  const num = (key: keyof AircraftModel['crossSection'] | 'cabinLength' | 'noseLength' | 'tailLength', labelTxt: string, step = 0.05) => {
    const isCs = key in draft.crossSection;
    const input = h('input', {
      type: 'number', step: String(step), min: '0.1',
      value: String(isCs ? draft.crossSection[key as keyof AircraftModel['crossSection']] : draft[key as 'cabinLength']),
      onChange: (e: Event) => {
        const val = Number((e.target as HTMLInputElement).value);
        if (isCs) (draft.crossSection as unknown as Record<string, number>)[key] = val;
        else (draft as unknown as Record<string, number>)[key] = val;
        refresh();
      },
    });
    return h('label', { class: 'field' }, h('span', {}, h('b', {}, labelTxt)), input);
  };

  const previewHost = h('div', { class: 'grid cols-2' });
  const refresh = () => {
    clear(previewHost);
    previewHost.append(
      h('div', {}, h('div', { class: 'muted', style: 'margin-bottom:6px' }, '机身截面(地板 y=0)'), sectionSvg(draft)),
      h('div', {}, h('div', { class: 'muted', style: 'margin-bottom:6px' }, '侧视与舷窗排布'), sideSvg(draft)),
    );
  };
  refresh();

  return h('div', {},
    h('div', { class: 'card' },
      h('h3', {}, `编辑机型 · ${ac.name}`),
      h('div', { class: 'grid cols-3' },
        num('halfWidth', '截面半宽 rx (m)'),
        num('sideHeight', '直侧壁高 (m)'),
        num('crownHeight', '拱顶弧高 (m)'),
        num('bellyHeight', '腹舱高度 (m)'),
        num('cabinLength', '客舱长度 (m)', 0.5),
        num('noseLength', '机头段长 (m)', 0.1),
      ),
      h('div', { class: 'grid cols-3', style: 'margin-top:12px' },
        num('tailLength', '机尾段长 (m)', 0.1),
        h('label', { class: 'field' }, h('span', {}, h('b', {}, '每侧舷窗数')),
          h('input', {
            type: 'number', min: '4', max: '80', value: String(draft.window.count),
            onChange: (e: Event) => { draft.window.count = Number((e.target as HTMLInputElement).value); refresh(); },
          })),
        h('label', { class: 'field' }, h('span', {}, h('b', {}, '舷窗离地高 (m)')),
          h('input', {
            type: 'number', step: '0.02', value: String(draft.window.sillY),
            onChange: (e: Event) => { draft.window.sillY = Number((e.target as HTMLInputElement).value); refresh(); },
          })),
      ),
      h('div', { class: 'toolbar', style: 'margin-top:14px' },
        h('button', {
          onClick: async () => {
            draft.updatedAt = Date.now();
            await store.saveAircraft(draft);
            toast('机型已保存');
            onDone();
          },
        }, '保存'),
        h('button', { class: 'ghost', onClick: onDone }, '取消'),
      ),
    ),
    h('div', { class: 'card' }, previewHost),
  );
}

export function renderAircraftPage(root: HTMLElement) {
  const editingId = { current: null as string | null };

  const draw = () => {
    clear(root);
    const list = store.cache.aircraft;
    root.append(
      h('h2', { class: 'page-title' }, '机型管理'),
      h('p', { class: 'page-sub' }, '按机身截面(侧壁 + 椭圆拱顶)与长度参数化建模,数据保存于 IndexedDB。'),
    );

    if (editingId.current) {
      const ac = list.find((a) => a.id === editingId.current);
      if (ac) {
        root.append(editor(ac, () => { editingId.current = null; draw(); }));
        return;
      }
    }

    const cards = list.map((ac) => {
      const cs = ac.crossSection;
      const layoutCount = store.layoutFor(ac.id).length;
      const lumCount = store.luminairesFor(ac.id).length;
      return h('div', { class: 'card' },
        h('div', { style: 'display:flex;align-items:center;gap:10px' },
          h('h3', { style: 'margin:0;flex:1' }, ac.name),
          h('span', { class: `tag ${ac.aisleCount === 1 ? 'boarding' : 'sunrise'}` },
            ac.aisleCount === 1 ? '单通道' : '双通道'),
        ),
        h('p', { class: 'muted' }, `${ac.manufacturer} · 客舱长 ${ac.cabinLength}m · 截面 ${cs.halfWidth * 2}m × ${crownY(cs).toFixed(2)}m · 舷窗 ${ac.window.count * 2} 个`),
        sectionSvg(ac),
        h('p', { class: 'muted', style: 'margin-top:8px' }, `关联布局 ${layoutCount} 套 · 灯具 ${lumCount} 个`),
        h('div', { class: 'toolbar', style: 'margin:8px 0 0' },
          h('button', { class: 'small', onClick: () => { editingId.current = ac.id; draw(); } }, '编辑截面/长度'),
          h('button', {
            class: 'small ghost',
            onClick: () => { appState.set({ aircraftId: ac.id, page: 'layout' }); },
          }, '去布局'),
          h('button', {
            class: 'small danger',
            onClick: async () => {
              if (layoutCount > 0) return toast('该机型仍有关联布局,不能删除');
              if (!(await confirmDialog(`删除机型 ${ac.name}?`))) return;
              await store.delete('aircraft', ac.id);
              draw();
            },
          }, '删除'),
        ),
      );
    });

    root.append(
      h('div', { class: 'grid cols-2' }, ...cards),
      h('div', { class: 'card' },
        h('h3', {}, '新建机型'),
        newAircraftForm(draw),
      ),
    );
  };
  draw();
}

function newAircraftForm(draw: () => void) {
  const draft: AircraftModel = {
    id: uid('ac'),
    name: '新机型',
    manufacturer: '自定义',
    aisleCount: 1,
    crossSection: { halfWidth: 1.9, sideHeight: 1.5, crownHeight: 0.8, bellyHeight: 1.0 },
    cabinLength: 20,
    noseLength: 4,
    tailLength: 5,
    window: { count: 24, width: 0.32, height: 0.42, sillY: 1.2 },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const nameInput = h('input', { value: draft.name, onInput: (e: Event) => { draft.name = (e.target as HTMLInputElement).value; } });
  return h('div', { class: 'grid cols-3' },
    h('label', { class: 'field' }, h('span', {}, h('b', {}, '机型名称')), nameInput),
    h('label', { class: 'field' }, h('span', {}, h('b', {}, '通道数')),
      h('select', {
        onChange: (e: Event) => { draft.aisleCount = Number((e.target as HTMLSelectElement).value) as 1 | 2; },
      }, h('option', { value: '1' }, '单通道'), h('option', { value: '2' }, '双通道'))),
    h('label', { class: 'field' }, h('span', {}, h('b', {}, '客舱长度 (m)')),
      h('input', { type: 'number', value: String(draft.cabinLength), onInput: (e: Event) => { draft.cabinLength = Number((e.target as HTMLInputElement).value); } })),
    h('div', { style: 'grid-column:1/-1' },
      h('button', {
        onClick: async () => {
          if (!draft.name.trim()) return toast('请填写机型名称');
          await store.saveAircraft(draft);
          toast('机型已创建,可在卡片中编辑截面');
          draw();
        },
      }, '创建机型')),
  );
}

