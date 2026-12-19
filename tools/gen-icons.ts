// Generates app icons (pale crown on night background) into public/icons.
import { COLORS } from '../src/render/palette.ts';
import { Img, drawMap } from './lib/png.ts';
import { join } from 'node:path';
import { ROOT } from './lib/data.ts';

const crown = [
  '................................',
  '................................',
  '................................',
  '................................',
  '................................',
  '................................',
  '................................',
  '.......o.......o.......o........',
  '......oGo.....oGo.....oGo.......',
  '......oBo.....oBo.....oBo.......',
  '.....oBBBo...oBBBo...oBBBo......',
  '.....oBBBo...oBBBo...oBBBo......',
  '....oBBBBBo.oBBBBBo.oBBBBBo.....',
  '....oBBBBBBoBBBBBBBoBBBBBBo.....',
  '....oBBBBBBBBBBBBBBBBBBBBBo.....',
  '....oBBBBBBBBBBBBBBBBBBBBBo.....',
  '....oBBRBBBBBBBIBBBBBBBRBBo.....',
  '....oBRRRBBBBBIIIBBBBBRRRBo.....',
  '....oBBRBBBBBBBIBBBBBBBRBBo.....',
  '....oMMMMMMMMMMMMMMMMMMMMMo.....',
  '....oBBBBBBBBBBBBBBBBBBBBBo.....',
  '....oMMMMMMMMMMMMMMMMMMMMMo.....',
  '.....ooooooooooooooooooooo......',
  '................................',
];
const colors = { o: COLORS.ink, B: COLORS.bone, M: COLORS.mist, G: COLORS.gold, R: COLORS.red, I: COLORS.ice };

function icon(maskable: boolean): Img {
  const img = new Img(32, 32);
  img.rect(0, 0, 32, 32, COLORS.night);
  if (!maskable) {
    img.rect(0, 0, 32, 1, COLORS.ink);
    img.rect(0, 31, 32, 1, COLORS.ink);
  }
  drawMap(img, 1, 3, crown, colors);
  return img;
}

const dir = join(ROOT, 'public', 'icons');
icon(false).scaled(6).save(join(dir, 'icon-192.png'));
icon(false).scaled(16).save(join(dir, 'icon-512.png'));
icon(true).scaled(16).save(join(dir, 'icon-maskable-512.png'));
console.log('icons written to public/icons');
