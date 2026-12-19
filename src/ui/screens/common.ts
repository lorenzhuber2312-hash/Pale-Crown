import { h } from '../dom.ts';
import { createPixelView } from '../../render/pixelCanvas.ts';
import { drawPortrait } from '../../render/portrait.ts';
import type { App } from '../app.ts';
import type { ColorName } from '../../render/palette.ts';

/** A portrait canvas, integer-scaled to roughly `cssSize` CSS pixels. */
export function portraitCanvas(app: App, heroId: string, cssSize: number, bg: ColorName = 'slate'): HTMLCanvasElement {
  const view = createPixelView(32, 32, 'portrait');
  drawPortrait(view.ctx, app.c.heroes[heroId]?.look ?? {}, bg);
  view.fit(cssSize, cssSize);
  return view.canvas;
}

export function screenHeader(title: string, onBack?: () => void): HTMLElement {
  return h(
    'header',
    { class: 'screen-header' },
    onBack ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Zurück', onclick: onBack }, '‹') : h('span', { class: 'icon-spacer' }),
    h('h1', null, title),
    h('span', { class: 'icon-spacer' }),
  );
}

export function bar(value: number, max: number, cls: string, label: string): HTMLElement {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return h('div', { class: `bar ${cls}`, role: 'meter', 'aria-label': label, 'aria-valuenow': value, 'aria-valuemax': max },
    h('div', { class: 'bar-fill', style: `width:${pct}%` }),
    h('span', { class: 'bar-text' }, `${value}/${max}`),
  );
}

export function confirmDialog(text: string, yes: string, onYes: () => void, no = 'Abbrechen'): void {
  const overlay = h('div', { class: 'overlay' });
  const close = () => overlay.remove();
  overlay.append(
    h('div', { class: 'dialog panel' },
      h('p', null, text),
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn', type: 'button', onclick: close }, no),
        h('button', { class: 'btn btn-danger', type: 'button', onclick: () => { close(); onYes(); } }, yes),
      ),
    ),
  );
  document.body.append(overlay);
}

export function toast(text: string): void {
  const el = h('div', { class: 'toast', role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 2600);
}
