// ============================================================
// 极简 DOM 构建辅助
// ============================================================

type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: any[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, val] of Object.entries(attrs)) {
    if (val === undefined || val === null || val === false) continue;
    if (k.startsWith('on') && typeof val === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), val as EventListener);
    } else if (k === 'class') {
      el.className = String(val);
    } else if (k === 'html') {
      el.innerHTML = String(val);
    } else {
      el.setAttribute(k, String(val));
    }
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el: HTMLElement): void {
  el.replaceChildren();
}

export function mount(el: HTMLElement, node: Node): void {
  el.replaceChildren(node);
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function toast(msg: string, duration = 2200): void {
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), duration);
}

export function confirmDialog(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const dlg = h('dialog', {},
      h('p', { style: 'margin-top:0' }, message),
      h('div', { style: 'display:flex;gap:8px;justify-content:flex-end' },
        h('button', {
          class: 'ghost',
          onClick: () => { dlg.close(); resolve(false); },
        }, '取消'),
        h('button', {
          class: 'danger',
          onClick: () => { dlg.close(); resolve(true); },
        }, '确认删除'),
      ),
    ) as HTMLDialogElement;
    document.body.append(dlg);
    dlg.showModal();
    dlg.onclose = () => dlg.remove();
  });
}
