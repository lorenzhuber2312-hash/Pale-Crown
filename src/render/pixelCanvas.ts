// Integer scaling in *device* pixels. The S24+ has devicePixelRatio ≈ 2.81, so integer CSS scaling
// would still blur: we size the backing store in device pixels and pick an integer factor there.

export interface PixelView {
  /** low-resolution buffer to draw on, logical pixels */
  buffer: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** visible canvas */
  canvas: HTMLCanvasElement;
  scale: number;
  present(): void;
  /** recompute scale for a new available CSS width; returns true if changed */
  fit(availableCssWidth: number, availableCssHeight?: number): boolean;
}

export function createPixelView(width: number, height: number, className = 'pixel-view'): PixelView {
  const buffer = document.createElement('canvas');
  buffer.width = width;
  buffer.height = height;
  const ctx = buffer.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const canvas = document.createElement('canvas');
  canvas.className = className;
  const out = canvas.getContext('2d')!;

  const view: PixelView = {
    buffer,
    ctx,
    canvas,
    scale: 1,
    present() {
      out.imageSmoothingEnabled = false;
      out.clearRect(0, 0, canvas.width, canvas.height);
      out.drawImage(buffer, 0, 0, width * view.scale, height * view.scale);
    },
    fit(availW: number, availH = Infinity) {
      const dpr = window.devicePixelRatio || 1;
      const maxW = Math.floor(availW * dpr);
      const maxH = Math.floor(availH * dpr);
      const scale = Math.max(1, Math.min(Math.floor(maxW / width), Math.floor(maxH / height)));
      const changed = scale !== view.scale || canvas.width !== width * scale;
      view.scale = scale;
      canvas.width = width * scale;
      canvas.height = height * scale;
      canvas.style.width = `${(width * scale) / dpr}px`;
      canvas.style.height = `${(height * scale) / dpr}px`;
      view.present();
      return changed;
    },
  };
  return view;
}
