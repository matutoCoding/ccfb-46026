import './ui/styles.css';
import { store } from './db/store';
import { appState, pageFromHash, PAGES } from './ui/appState';
import { h, mount } from './ui/dom';
import { renderAircraftPage } from './ui/pages/aircraftPage';
import { renderLayoutPage } from './ui/pages/layoutPage';
import { renderLuminairePage } from './ui/pages/luminairePage';
import { renderScenarioPage } from './ui/pages/scenarioPage';
import { renderPreviewPage } from './ui/pages/previewPage';
import { renderReportPage } from './ui/pages/reportPage';

async function boot() {
  await store.init();
  appState.ensureAircraft();
  appState.set({ page: pageFromHash() });

  window.addEventListener('hashchange', () => appState.set({ page: pageFromHash() }));

  const render = () => {
    const root = document.getElementById('app')!;
    mount(root, shell());
  };

  const shell = () => {
    const st = appState.get();
    const aircraftOptions = store.cache.aircraft.map((a) =>
      h('option', { value: a.id, selected: a.id === st.aircraftId ? true : undefined }, a.name),
    );

    const topbar = h('header', { class: 'topbar' },
      h('div', { class: 'brand' }, '客舱情景照明设计台',
        h('small', {}, 'TypeScript · three.js · IndexedDB')),
      h('nav', { class: 'tabs' },
        ...PAGES.map((p) =>
          h('a', {
            class: p.id === st.page ? 'active' : undefined,
            onClick: () => appState.set({ page: p.id }),
          }, p.label),
        ),
      ),
      h('div', { class: 'global-select' },
        h('span', { class: 'muted' }, '机型'),
        h('select', {
          onChange: (e: Event) => {
            const id = (e.target as HTMLSelectElement).value;
            appState.set({ aircraftId: id, scenarioId: null });
          },
        }, ...aircraftOptions),
        h('button', {
          class: 'ghost small',
          title: '清空数据库并重新灌入两套示例数据',
          onClick: async () => {
            if (!confirm('将清空全部本地数据并恢复示例数据,确定?')) return;
            await store.init(true);
            appState.set({ aircraftId: store.cache.aircraft[0]?.id ?? null, scenarioId: null });
          },
        }, '重置数据'),
      ),
    );

    const main = h('main');
    const page = st.page;
    if (page === 'aircraft') renderAircraftPage(main);
    else if (page === 'layout') renderLayoutPage(main);
    else if (page === 'luminaires') renderLuminairePage(main);
    else if (page === 'scenario') renderScenarioPage(main);
    else if (page === 'preview') renderPreviewPage(main);
    else renderReportPage(main);

    return h('div', { style: 'display:contents' }, topbar, main);
  };

  appState.subscribe(render);
  store.subscribe(render);
  render();
}

boot().catch((err) => {
  document.getElementById('app')!.innerHTML =
    `<pre style="padding:20px;color:#ff8080">启动失败:${String(err?.stack ?? err)}</pre>`;
});
