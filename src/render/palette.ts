// The one fixed 32-color palette for the whole game (sprites, scenes, UI).
// Exported to assets/palette/ by tools/gen-sprites.ts for use in Aseprite.

export const PALETTE = [
  // 0-7 neutrals
  ['ink', '#0d0b14'], ['night', '#1c1726'], ['slate', '#2f2838'], ['stone', '#4a4152'],
  ['ash', '#6e6574'], ['mist', '#9c93a0'], ['bone', '#cfc6c8'], ['parchment', '#f2ebe0'],
  // 8-12 skin and earth
  ['umber', '#3b2219'], ['brown', '#6b3d2a'], ['tan', '#a0653f'], ['peach', '#d49a6a'], ['cream', '#f0c9a0'],
  // 13-17 blood, fire, gold
  ['blood', '#5c1a1b'], ['red', '#9b2b26'], ['ember', '#d9532c'], ['orange', '#f29e38'], ['gold', '#f7d56b'],
  // 18-21 green
  ['pine', '#1f3326'], ['green', '#345c3a'], ['moss', '#6b8f4a'], ['lichen', '#a8b86b'],
  // 22-25 blue and ice
  ['navy', '#1a2440'], ['blue', '#2e4a78'], ['sky', '#4f7fb3'], ['ice', '#8fc1de'],
  // 26-28 violet
  ['plum', '#3d2352'], ['violet', '#6d3f8c'], ['lavender', '#a77bc7'],
  // 29-31 wood and leather
  ['bark', '#4a3524'], ['wood', '#7a5a3a'], ['straw', '#b08d5f'],
] as const;

export type ColorName = (typeof PALETTE)[number][0];
export const COLORS = Object.fromEntries(PALETTE) as Record<ColorName, string>;
export const COLOR_LIST: string[] = PALETTE.map(([, hex]) => hex);

export const RARITY_COLOR: Record<string, ColorName> = {
  common: 'mist',
  uncommon: 'lichen',
  rare: 'sky',
  epic: 'lavender',
  legendary: 'gold',
  cursed: 'ember',
};

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
