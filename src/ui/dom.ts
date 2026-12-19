// Tiny DOM helpers. No framework.

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | undefined | null>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Splits text into paragraphs on blank lines. */
export function paragraphs(text: string | undefined): HTMLElement[] {
  if (!text) return [];
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((p) => h('p', null, p.replace(/\s*\n\s*/g, ' ')));
}

export function button(label: Child | Child[], onClick: () => void, cls = 'btn', extra: Attrs = {}): HTMLButtonElement {
  const b = h('button', { class: cls, type: 'button', ...extra }, ...(Array.isArray(label) ? label : [label]));
  b.addEventListener('click', () => {
    if (b.disabled) return;
    onClick();
  });
  return b;
}
