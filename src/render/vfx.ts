// Battle effects from assets/vfx (LPC-style sheets, built by tools/gen-vfx.ts), drawn at 1:1.
import manifest from '../../assets/vfx/manifest.json';

export interface VfxInfo { file: string; w: number; h: number; frames: number; ms: number; anchor: [number, number] }
export const VFX = manifest.effects as unknown as Record<string, VfxInfo>;
export type VfxName = keyof typeof manifest.effects;

const urls = import.meta.glob('../../assets/vfx/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const images = new Map<string, HTMLImageElement>();

export async function preloadVfx(): Promise<void> {
  await Promise.all(Object.entries(urls).map(([path, url]) => new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = url;
    images.set(path.split('/').pop()!, img);
  })));
}

/** Draws frame `frame` of an effect with its centre at (x, y). */
export function drawVfx(ctx: CanvasRenderingContext2D, name: string, frame: number, x: number, y: number, flip = false): void {
  const info = VFX[name];
  const img = info && images.get(info.file);
  if (!img?.naturalWidth) return;
  const f = Math.max(0, Math.min(info.frames - 1, frame));
  const dx = Math.round(x - (flip ? info.w - info.anchor[0] : info.anchor[0]));
  const dy = Math.round(y - info.anchor[1]);
  if (flip) {
    ctx.save();
    ctx.translate(dx + info.w, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(img, f * info.w, 0, info.w, info.h, 0, 0, info.w, info.h);
    ctx.restore();
  } else ctx.drawImage(img, f * info.w, 0, info.w, info.h, dx, dy, info.w, info.h);
}
