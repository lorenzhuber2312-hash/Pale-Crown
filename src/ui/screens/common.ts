import { h } from '../dom.ts';
import { createPixelView } from '../../render/pixelCanvas.ts';
import { COLORS } from '../../render/palette.ts';
import { drawHeroPortrait, PORTRAIT } from '../../render/sprites.ts';
import type { HeroState } from '../../engine/types.ts';
import type { App } from '../app.ts';
import type { ColorName } from '../../render/palette.ts';

/**
 * A portrait canvas (LPC front view) at `scale` device pixels per art pixel: 4 like the scenes, or 8 for large
 * views, so pixel sizes stay in step. Shows worn gear if given.
 */
export function portraitCanvas(app: App, heroId: string, scale: 4 | 8, bg: ColorName = 'slate', equipment?: HeroState['equipment']): HTMLCanvasElement {
  const dpr = window.devicePixelRatio || 1;
  const cssSize = (PORTRAIT * scale + 0.5) / dpr;
  const view = createPixelView(PORTRAIT, PORTRAIT, 'portrait');
  const paint = () => {
    view.ctx.fillStyle = COLORS[bg];
    view.ctx.fillRect(0, 0, PORTRAIT, PORTRAIT);
    // soft vignette: darker lower corners in the same pixel grid
    view.ctx.fillStyle = COLORS.ink;
    view.ctx.globalAlpha = 0.35;
    view.ctx.fillRect(0, PORTRAIT - 6, PORTRAIT, 6);
    view.ctx.globalAlpha = 1;
  };
  paint();
  view.fit(cssSize, cssSize);
  void drawHeroPortrait(view.ctx, app.c, heroId, equipment).then(() => view.present());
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
