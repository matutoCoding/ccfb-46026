// ============================================================
// 灯具页:LED 灯带色温/亮度/安装位置录入
// ============================================================

import type { Luminaire, LuminaireKind } from '../../types';
import { store } from '../../db/store';
import { appState } from '../appState';
import { h, clear, toast, confirmDialog } from '../dom';
import { cctToLinear, linearToHex } from '../../core/color';
import { createDefaultLuminaires } from '../../core/luminaireFactory';
import { uid } from '../../core/geometry';

const KIND_LABEL: Record<LuminaireKind, string> = {
  cove: '檐口灯带',
  sidewall: '侧壁洗墙',
  reading: '阅读灯',
  floor: '地脚灯带',
  spot: '重点射灯',
};

function editor(lum: Luminaire, onDone: () => void) {
  const draft = structuredClone(lum);
  const num = (key: 'x' | 'y' | 'z' | keyof Luminaire, labelTxt: string, step = 0.05, which?: 'start' | 'end') => {
    let value: number;
    if (which) value = draft[which][key as 'x'];
    else value = draft[key as keyof Luminaire] as number;
    return h('label', { class: 'field' }, h('span', {}, h('b', {}, labelTxt)),
      h('input', {
        type: 'number', step: String(step), value: String(value),
        onChange: (e: Event) => {
          const v = Number((e.target as HTMLInputElement).value);
          if (which) draft[which][key as 'x'] = v;
          else (draft as unknown as Record<string, number>)[key] = v;
        },
      }));
  };

  const isPoint = draft.kind === 'reading' || draft.kind === 'spot';

  const positionBlock = isPoint
    ? h('div', {},
        h('h4', { style: 'margin:14px 0 6px' }, `指向 / 束角 ${draft.beamAngleDeg}°`),
        h('div', { class: 'grid cols-2' },
          h('label', { class: 'field' }, h('span', {}, h('b', {}, '束角(全角 °)')),
            h('input', { type: 'number', min: '10', max: '120', value: String(draft.beamAngleDeg),
              onChange: (e: Event) => { draft.beamAngleDeg = Number((e.target as HTMLInputElement).value); } })),
          h('label', { class: 'field' }, h('span', {}, h('b', {}, '指向 y(默认 -1 向下)')),
            h('input', { type: 'number', step: '0.1', value: String(draft.aim.y),
              onChange: (e: Event) => { draft.aim.y = Number((e.target as HTMLInputElement).value); } })),
        ),
      )
    : h('div', {},
        h('h4', { style: 'margin:14px 0 6px' }, '灯带终点'),
        h('div', { class: 'grid cols-3' }, num('x', 'x (m)', 0.05, 'end'), num('y', 'y (m)', 0.05, 'end'), num('z', 'z (m)', 0.1, 'end')),
      );

  return h('dialog', { class: 'lum-dialog' },
    h('h3', { style: 'margin-top:0' }, lum.id ? `编辑灯具 · ${lum.name}` : '新建灯具'),
    h('div', { class: 'grid cols-2' },
      h('label', { class: 'field' }, h('span', {}, h('b', {}, '名称')),
        h('input', { value: draft.name, onInput: (e: Event) => { draft.name = (e.target as HTMLInputElement).value; } })),
      h('label', { class: 'field' }, h('span', {}, h('b', {}, '类型')),
        h('select', {
          onChange: (e: Event) => { draft.kind = (e.target as HTMLSelectElement).value as LuminaireKind; },
        }, ...Object.entries(KIND_LABEL).map(([k, labelTxt]) =>
          h('option', { value: k, selected: k === draft.kind ? true : undefined }, labelTxt)))),
      h('label', { class: 'field' }, h('span', {}, h('b', {}, '色温 CCT (K)')),
        h('input', {
          type: 'number', min: '1800', max: '12000', step: '100', value: String(draft.cct),
          onChange: (e: Event) => {
            draft.cct = Number((e.target as HTMLInputElement).value);
            draft.color = linearToHex(cctToLinear(draft.cct));
          },
        })),
      h('label', { class: 'field' }, h('span', {}, h('b', {}, '额定光通量 (lm)')),
        h('input', { type: 'number', min: '0', step: '50', value: String(draft.lumens),
          onChange: (e: Event) => { draft.lumens = Number((e.target as HTMLInputElement).value); } })),
      h('label', { class: 'field' }, h('span', {}, h('b', {}, '调光上限 maxLevel')),
        h('input', { type: 'number', min: '0', max: '1', step: '0.05', value: String(draft.maxLevel),
          onChange: (e: Event) => { draft.maxLevel = Number((e.target as HTMLInputElement).value); } })),
      h('label', { class: 'field' }, h('span', {}, h('b', {}, '分段数')),
        h('input', { type: 'number', min: '1', max: '32', value: String(draft.segments),
          onChange: (e: Event) => { draft.segments = Number((e.target as HTMLInputElement).value); } })),
    ),
    h('h4', { style: 'margin:14px 0 6px' }, isPoint ? '安装位置 (x, y, z)' : '灯带起点'),
    h('div', { class: 'grid cols-3' }, num('x', 'x (m)', 0.05, 'start'), num('y', 'y (m)', 0.05, 'start'), num('z', 'z (m)', 0.1, 'start')),
    positionBlock,
    h('div', { class: 'toolbar', style: 'margin-top:16px' },
      h('span', { class: 'muted' }, '固有色(未被情景覆盖时):'),
      h('input', {
        type: 'color', style: 'width:54px;padding:0', value: draft.color,
        onChange: (e: Event) => { draft.color = (e.target as HTMLInputElement).value; },
      }),
      h('span', { class: 'spacer' }),
      h('button', {
        onClick: async () => {
          if (isPoint) draft.end = structuredClone(draft.start);
          draft.updatedAt = Date.now();
          await store.saveLuminaire(draft);
          toast('灯具已保存');
          (document.querySelector('dialog.lum-dialog') as HTMLDialogElement)?.close();
          onDone();
        },
      }, '保存'),
      h('button', { class: 'ghost', onClick: () => (document.querySelector('dialog.lum-dialog') as HTMLDialogElement)?.close() }, '取消'),
    ),
  ) as HTMLDialogElement;
}

export function renderLuminairePage(root: HTMLElement) {
  const aircraftId = appState.ensureAircraft();
  if (!aircraftId) { root.append(h('p', {}, '请先创建机型')); return; }
  const ac = store.aircraftFor(aircraftId)!;
  const layout = store.layoutFor(aircraftId)[0];
  const filter = { kind: 'all' as LuminaireKind | 'all' };

  const draw = () => {
    clear(root);
    const all = store.luminairesFor(aircraftId);
    const list = filter.kind === 'all' ? all : all.filter((l) => l.kind === filter.kind);
    const counts = all.reduce<Record<string, number>>((acc, l) => {
      acc[l.kind] = (acc[l.kind] ?? 0) + 1;
      return acc;
    }, {});

    root.append(
      h('h2', { class: 'page-title' }, `灯具录入 · ${ac.name}`),
      h('p', { class: 'page-sub' },
        `共 ${all.length} 个灯具:` +
        Object.entries(counts).map(([k, n]) => `${KIND_LABEL[k as LuminaireKind]} ${n}`).join('、')),
      h('div', { class: 'toolbar' },
        h('button', {
          onClick: () => {
            if (!layout) return toast('请先创建客舱布局');
            const draft: Luminaire = {
              id: uid('lum'),
              aircraftId: ac.id,
              name: '新灯带',
              kind: 'cove',
              start: { x: 0, y: 2, z: -ac.cabinLength / 2 + 1 },
              end: { x: 0, y: 2, z: ac.cabinLength / 2 - 1 },
              cct: 3500,
              maxLevel: 1,
              lumens: 1500,
              beamAngleDeg: 120,
              aim: { x: 0, y: -1, z: 0 },
              segments: 12,
              color: linearToHex(cctToLinear(3500)),
              updatedAt: Date.now(),
            };
            const dlg = editor(draft, draw);
            document.body.append(dlg);
            dlg.showModal();
            dlg.onclose = () => dlg.remove();
          },
        }, '新建灯具'),
        h('button', {
          class: 'ghost',
          onClick: async () => {
            if (!layout) return toast('请先创建客舱布局');
            if (!(await confirmDialog('将按当前布局重新生成全套默认灯具,已有灯具会被替换,确定?'))) return;
            const made = createDefaultLuminaires(ac, layout, store.cache.seatSpecs);
            // 先删旧的,再写新的
            for (const old of all) await store.delete('luminaires', old.id);
            await store.saveLuminaires(made);
            toast(`已生成 ${made.length} 个灯具`);
            draw();
          },
        }, '按布局重新生成默认灯具'),
        h('span', { class: 'spacer' }),
        h('select', {
          onChange: (e: Event) => { filter.kind = (e.target as HTMLSelectElement).value as LuminaireKind | 'all'; draw(); },
        },
          h('option', { value: 'all' }, '全部类型'),
          ...Object.entries(KIND_LABEL).map(([k, labelTxt]) => h('option', { value: k }, labelTxt))),
      ),
      h('div', { class: 'card' },
        h('table', {},
          h('thead', {}, h('tr', {},
            h('th', {}, '名称'), h('th', {}, '类型'), h('th', {}, 'CCT'), h('th', {}, '亮度上限'),
            h('th', {}, '通量(lm)'), h('th', {}, '位置/长度'), h('th', {}, '分段'), h('th', {}, ''))),
          h('tbody', {},
            ...list.map((lum) => {
              const len = Math.hypot(
                lum.end.x - lum.start.x, lum.end.y - lum.start.y, lum.end.z - lum.start.z,
              );
              return h('tr', {},
                h('td', {}, h('span', { class: 'swatch', style: `background:${lum.color}` }), lum.name),
                h('td', {}, h('span', { class: `tag ${lum.kind}` }, KIND_LABEL[lum.kind])),
                h('td', { class: 'mono' }, `${lum.cct}K`),
                h('td', { class: 'mono' }, lum.maxLevel.toFixed(2)),
                h('td', { class: 'mono' }, String(lum.lumens)),
                h('td', { class: 'mono' },
                  len < 0.02
                    ? `点 (${lum.start.x.toFixed(2)}, ${lum.start.y.toFixed(2)}, ${lum.start.z.toFixed(2)})`
                    : `带长 ${len.toFixed(2)}m`),
                h('td', { class: 'mono' }, String(lum.segments)),
                h('td', { class: 'row-actions' },
                  h('button', {
                    class: 'small ghost',
                    onClick: () => {
                      const dlg = editor(lum, draw);
                      document.body.append(dlg);
                      dlg.showModal();
                      dlg.onclose = () => dlg.remove();
                    },
                  }, '编辑'),
                  h('button', {
                    class: 'small danger',
                    onClick: async () => {
                      if (!(await confirmDialog(`删除灯具 ${lum.name}?`))) return;
                      await store.delete('luminaires', lum.id);
                      draw();
                    },
                  }, '删')),
              );
            }),
          ),
        ),
      ),
    );
  };
  draw();
}
