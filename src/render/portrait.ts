// Placeholder portraits (32x32) drawn from a hero's `look`. Replaced by layered sprite sheets in stage 4/6.
import { COLORS, type ColorName } from './palette.ts';

const SKIN: Record<string, [ColorName, ColorName]> = {
  pale: ['cream', 'peach'], fair: ['peach', 'tan'], tan: ['tan', 'brown'], brown: ['brown', 'umber'], dark: ['umber', 'ink'],
};
const HAIR: Record<string, [ColorName, ColorName]> = {
  straw: ['straw', 'wood'], black: ['night', 'ink'], white: ['bone', 'mist'], red: ['red', 'blood'], brown: ['wood', 'bark'],
  copper: ['ember', 'red'], ash: ['mist', 'ash'],
};

export function drawPortrait(ctx: CanvasRenderingContext2D, look: Record<string, string>, bg: ColorName = 'slate'): void {
  const p = (x: number, y: number, c: ColorName, w = 1, h = 1) => {
    ctx.fillStyle = COLORS[c];
    ctx.fillRect(x, y, w, h);
  };
  const [skin, skinShade] = SKIN[look.skin] ?? SKIN.fair;
  const [hair, hairShade] = HAIR[look.hairColor] ?? HAIR.brown;
  p(0, 0, bg, 32, 32);
  // shoulders
  p(6, 26, 'stone', 20, 6);
  p(8, 25, 'stone', 16, 1);
  p(13, 22, skinShade, 6, 4);
  // head
  p(10, 8, skin, 12, 14);
  p(11, 22, skin, 10, 1);
  p(9, 11, skin, 1, 8);
  p(22, 11, skin, 1, 8);
  p(20, 9, skinShade, 2, 13);
  // eyes and mouth
  p(12, 14, 'ink', 2, 2);
  p(18, 14, 'ink', 2, 2);
  p(12, 14, 'bone');
  p(18, 14, 'bone');
  p(14, 19, skinShade, 4, 1);
  // hair styles
  const style = look.hair ?? 'short';
  if (style !== 'bald' && style !== 'shaved') {
    p(9, 6, hair, 14, 4);
    p(8, 8, hair, 2, 4);
    p(22, 8, hair, 2, 4);
    p(10, 5, hairShade, 12, 1);
  }
  if (style === 'shaved') p(10, 7, hairShade, 12, 2);
  if (style === 'receding') p(10, 8, skin, 12, 2);
  if (style === 'long' || style === 'locks') {
    p(7, 9, hair, 3, 17);
    p(22, 9, hair, 3, 17);
    if (style === 'locks') for (let y = 12; y < 26; y += 3) p(7, y, hairShade, 3, 1), p(22, y, hairShade, 3, 1);
  }
  if (style === 'braid') {
    p(22, 10, hair, 3, 6);
    p(23, 16, hairShade, 2, 10);
  }
  if (style === 'bun') p(13, 2, hair, 6, 4);
  if (style === 'ponytail') p(23, 9, hair, 3, 10);
  if (style === 'curls') {
    for (let x = 8; x < 24; x += 2) p(x, 5 + (x % 4 === 0 ? 0 : 1), hair, 2, 2);
    p(7, 9, hair, 2, 6);
    p(23, 9, hair, 2, 6);
  }
  if (style === 'bob') {
    p(8, 9, hair, 3, 11);
    p(21, 9, hair, 3, 11);
  }
  if (style === 'messy') for (let x = 9; x < 23; x += 3) p(x, 4, hair, 2, 2);
  // features
  const f = look.feature;
  if (f === 'beard' || f === 'fullbeard') p(11, 19, hair, 10, f === 'fullbeard' ? 5 : 3);
  if (f === 'fullbeard') p(10, 16, hair, 1, 6), p(21, 16, hair, 1, 6);
  if (f === 'stubble') for (let x = 11; x < 21; x += 2) p(x, 20, skinShade);
  if (f === 'mustache') p(13, 18, hair, 6, 1);
  if (f === 'scar') p(19, 12, 'red', 1, 5);
  if (f === 'eyepatch') p(11, 13, 'ink', 4, 4), p(10, 11, 'ink', 12, 1);
  if (f === 'freckles') p(12, 17, skinShade), p(14, 17, skinShade), p(18, 17, skinShade), p(20, 17, skinShade);
  if (f === 'earring') p(22, 18, 'gold', 1, 2);
  if (f === 'tattoo') p(11, 10, 'blue', 1, 4), p(10, 12, 'blue', 2, 1);
}
