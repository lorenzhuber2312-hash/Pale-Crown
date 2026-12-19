// npm run shots – builds nothing; serves dist/ with `vite preview`, plays a short scripted run in portrait
// phone viewports, saves screenshots to screenshots/ and fails on console errors. Also checks the offline start.
// Usage: node tools/shots.ts [--only=412] [--flow=basic]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './lib/data.ts';

const require = createRequire(import.meta.url);
// Playwright is pre-installed globally (not a project dependency), so it is loaded untyped.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { chromium } = require('playwright') as { chromium: any };

const PORT = 4173;
const URL = `http://localhost:${PORT}/`;
const OUT = join(ROOT, 'screenshots');
mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { name: '412', width: 412, height: 915, deviceScaleFactor: 2 },
  { name: 's24', width: 384, height: 832, deviceScaleFactor: 2.8125 },
];
const only = process.argv.find((a) => a.startsWith('--only='))?.split('=')[1];

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(URL);
      if (r.ok) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('preview server did not start');
}


/** Plays a battle to its end: attacks, and answers every defense cue perfectly (or deliberately misses one). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fight(page: any, shot: (n: string) => Promise<void>, opts: { shotKinds?: Set<string>; missFirst?: boolean; maxRounds?: number } = {}) {
  let missed = !opts.missFirst;
  for (let round = 0; round < (opts.maxRounds ?? 20); round++) {
    const result = page.locator('.battle-result');
    if (await result.count()) return;
    const attack = page.getByRole('button', { name: 'Angriff' });
    await Promise.race([attack.waitFor({ timeout: 15000 }), result.waitFor({ timeout: 15000 })]);
    if (await result.count()) return;
    await attack.click();
    // targets
    if (await page.locator('.battle-sub-title').count()) await page.locator('.battle-actions .option').first().click();
    // enemy phase: answer cues until the player can act again or the fight ends
    for (let k = 0; k < 6; k++) {
      const got = await page.waitForFunction(() => {
        const d = (window as unknown as { battleDebug?: { cue(): unknown } }).battleDebug;
        return d?.cue() ?? (document.querySelector('.battle-grid, .battle-result') ? 'none' : null);
      }, null, { timeout: 20000 }).then((h: { jsonValue(): Promise<unknown> }) => h.jsonValue());
      if (got === 'none') break;
      const cue = got as { kind: string };
      const miss = !missed;
      missed = true;
      await page.evaluate(({ miss }: { miss: boolean }) => {
        const d = (window as unknown as { battleDebug: { cue(): { kind: string; impacts: number[]; dir?: string; start: number } | null } }).battleDebug;
        const c = d.cue()!;
        const el = document.querySelector('.battle-screen')!;
        const at = (ms: number, fn: () => void) => setTimeout(fn, Math.max(0, c.start + ms - performance.now()));
        const ev = (type: string, x: number, y: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1 }));
        if (miss) return;
        const T = c.impacts[0];
        if (c.kind === 'tap') at(T, () => { ev('pointerdown', 200, 600); ev('pointerup', 200, 600); });
        if (c.kind === 'swipe') {
          const v = { left: [-80, 0], right: [80, 0], up: [0, -80], down: [0, 80] }[c.dir as 'left'] ?? [80, 0];
          at(T - 30, () => ev('pointerdown', 200, 600));
          at(T, () => { ev('pointermove', 200 + v[0], 600 + v[1]); ev('pointerup', 200 + v[0], 600 + v[1]); });
        }
        if (c.kind === 'hold') {
          at(100, () => ev('pointerdown', 200, 600));
          at(T, () => ev('pointerup', 200, 600));
        }
        if (c.kind === 'sequence') for (const imp of c.impacts) at(imp, () => { ev('pointerdown', 200, 600); ev('pointerup', 200, 600); });
      }, { miss });
      if (opts.shotKinds && !opts.shotKinds.has(cue.kind)) {
        opts.shotKinds.add(cue.kind);
        const c2 = cue as unknown as { impacts: number[] };
        await page.waitForTimeout(Math.max(0, c2.impacts[0] * 0.6));
        await shot(`20-defense-${cue.kind}`);
      }
      await page.waitForFunction(() => !(window as unknown as { battleDebug: { cue(): unknown } }).battleDebug.cue(), null, { timeout: 20000 });
    }
  }
}

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
const errors: string[] = [];
let failed = false;

try {
  await waitForServer();
  const browser = await chromium.launch();
  for (const vp of VIEWPORTS.filter((v) => !only || v.name === only)) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.deviceScaleFactor, hasTouch: true, isMobile: true, locale: 'de-DE' });
    const page = await context.newPage();
    page.on('console', (m: { type(): string; text(): string }) => m.type() === 'error' && errors.push(`[${vp.name}] ${m.text()}`));
    page.on('pageerror', (e: Error) => errors.push(`[${vp.name}] ${e.message}`));
    const shot = async (name: string) => {
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(OUT, `${vp.name}-${name}.png`) });
    };
    const tap = (name: string | RegExp) => page.getByRole('button', { name }).first().click();

    await page.goto(URL);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByText('Neues Spiel').waitFor();
    await shot('01-title');

    await tap('Neues Spiel');
    await page.locator('.face').nth(3).click();
    await shot('02-hero');
    await tap('Weiter');
    await page.locator('.card').nth(1).click(); // ranger
    await shot('03-class');
    await tap('Weiter');
    await page.locator('.card').first().click();
    await shot('04-story');
    await tap('Weiter');
    await page.getByRole('button', { name: 'Geschick erhöhen' }).click();
    await shot('05-finish');
    await tap('Aufbrechen');
    await shot('06-intro');
    await tap('Aufbrechen');
    await page.locator('.option').first().waitFor();
    await shot('07-event');
    await page.locator('.option').filter({ hasText: 'Jagdhorn' }).click();
    await shot('08-outcome');
    await tap('Weiter');
    // play a few events, take a screenshot of each new card type
    for (let i = 0; i < 12; i++) {
      if (await page.locator('.battle-screen').count()) {
        await page.getByRole('button', { name: 'Angriff' }).waitFor();
        await shot('09-battle');
        await fight(page, shot);
        await shot('09-battle-result');
        await tap('Weiter');
      } else if (await page.getByRole('button', { name: 'Weiter' }).count()) {
        await tap('Weiter');
      } else {
        const opts = page.locator('.option:not([disabled])');
        await opts.last().click();
      }
      await page.waitForTimeout(50);
      if (i === 1) await shot('10-event-2');
    }
    // a story battle against two enemies: resume after reload, then win with loot
    await page.evaluate(() => {
      const app = (window as unknown as { app: { session: { run: { combat?: unknown; outcome?: unknown } } } }).app;
      app.session.run.outcome = undefined;
      app.session.run.combat = { spec: { enemies: ['moor_rat', 'will_o_wisp'] }, sourceEvent: 'test' };
    });
    await page.getByRole('button', { name: 'Menü' }).click();
    await tap(/Fortsetzen/);
    await page.getByRole('button', { name: 'Angriff' }).waitFor();
    await page.waitForTimeout(400);
    await shot('17-battle-two');
    await page.reload();
    await tap(/Fortsetzen/);
    await page.getByRole('button', { name: 'Angriff' }).waitFor();
    await fight(page, shot, { maxRounds: 30 });
    await page.locator('.battle-result').waitFor();
    await shot('18-battle-won');
    await tap('Weiter');
    await page.locator('.hud').waitFor();
    await page.locator('.hud-portrait').click();
    await shot('11-sheet');
    await page.getByRole('button', { name: 'Zurück' }).click();

    // inventory: overflowing bag blocks the run, compare + equip, curse lock, purify, discard
    await page.evaluate(() => {
      type E = { item: string; count: number };
      const app = (window as unknown as { app: { c: { items: Record<string, { story?: boolean }> }; session: { run: { outcome?: unknown; hero: { bag: E[]; bagSize: number; unlockedSlots: string[] } } } } }).app;
      const hero = app.session.run.hero;
      for (const s of ['head', 'cloak']) if (!hero.unlockedSlots.includes(s)) hero.unlockedSlots.push(s);
      for (const id of ['horned_helm', 'gravedigger_scythe', 'purifying_water', 'crimson_mantle', 'plate_harness', 'moonsilver_ring', 'greater_healing']) hero.bag.push({ item: id, count: 1 });
      const used = () => hero.bag.filter((e) => !app.c.items[e.item]?.story).length;
      while (used() <= hero.bagSize) hero.bag.push({ item: 'wide_belt', count: 1 });
      app.session.run.outcome = undefined;
    });
    await page.getByRole('button', { name: 'Menü' }).click();
    await tap(/Fortsetzen/);
    await page.locator('.warn-box').waitFor();
    await shot('22-overflow');
    await tap('Tasche ordnen');
    await shot('23-bag');
    const openItem = async (name: string) => { await page.locator('.item-row', { hasText: name }).first().click(); await page.locator('.item-sheet').waitFor(); };
    const act = async (label: string) => { await page.locator('.item-sheet').getByRole('button', { name: label, exact: true }).click(); await page.waitForTimeout(150); };
    await openItem('Hörnerhelm');
    await shot('24-item-compare');
    await act('Anlegen');
    await openItem('Blutroter Mantel');
    await act('Anlegen');
    await openItem('Sense des Totengräbers');
    await act('Anlegen');
    await page.getByRole('tab', { name: 'Ausrüstung' }).click();
    await page.waitForTimeout(300);
    await shot('25-gear');
    await openItem('Sense des Totengräbers');
    await shot('26-cursed');
    await page.locator('.item-sheet').getByRole('button', { name: 'Schließen' }).click();
    await page.getByRole('tab', { name: /Tasche/ }).click();
    await openItem('Läuterwasser');
    await act('Benutzen');
    await page.getByRole('tab', { name: 'Ausrüstung' }).click();
    await openItem('Sense des Totengräbers');
    if (await page.locator('.item-sheet').getByRole('button', { name: 'Ablegen' }).isDisabled()) throw new Error('purify did not lift the curse');
    await page.locator('.item-sheet').getByRole('button', { name: 'Schließen' }).click();
    await page.getByRole('tab', { name: /Tasche/ }).click();
    while (await page.locator('.warn-box').count()) {
      await openItem('Breiter Ledergürtel');
      await act('Wegwerfen');
      await page.locator('.dialog').getByRole('button', { name: 'Wegwerfen' }).click();
      await page.waitForTimeout(100);
    }
    await page.getByRole('tab', { name: /Werte/ }).click();
    await shot('27-skills');
    await page.getByRole('button', { name: 'Zurück' }).click();
    await page.locator('.option').first().waitFor();
    await page.getByRole('button', { name: 'Tagebuch' }).click();
    await shot('12-journal');
    await page.getByRole('button', { name: 'Zurück' }).click();

    // persistence: reload and continue
    await page.reload();
    await page.getByText('Fortsetzen').waitFor();
    await shot('13-title-continue');
    await tap(/Fortsetzen/);
    await page.locator('.hud').waitFor();

    // death -> hall of fame (uses the debug handle)
    await page.evaluate(() => {
      const app = (window as unknown as { app: { session: { die(c: string): void } } }).app;
      app.session.die('Im Moor ertrunken, als das Lied begann');
    });
    await page.getByRole('button', { name: 'Menü' }).click();
    await tap(/Fortsetzen/);
    await page.waitForTimeout(200);
    await shot('14-end');
    await tap('Ruhmeshalle');
    await shot('15-hall');
    await page.getByRole('button', { name: 'Zurück' }).click();
    await tap('Einstellungen');
    await shot('16-settings');
    // training fight: every defense kind once, one deliberate miss
    await tap('Abwehr üben');
    await page.getByRole('button', { name: 'Angriff' }).waitFor();
    await page.waitForTimeout(300);
    await shot('19-training');
    await tap('Fähigkeit');
    await shot('19-skills');
    await tap('Zurück');
    const kinds = new Set<string>();
    await fight(page, shot, { shotKinds: kinds, missFirst: true, maxRounds: 10 });
    if (await page.locator('.battle-result').count()) {
      await shot('21-training-result');
      await tap('Weiter');
    } else {
      await page.screenshot({ path: join(OUT, `${vp.name}-21-training-open.png`) });
      await page.evaluate(() => (window as unknown as { app: { show(s: unknown): void } }).app);
    }
    console.log(`[${vp.name}] Abwehrarten gesehen: ${[...kinds].join(', ')}`);
    if (!(await page.getByText('Einstellungen').count())) await page.goto(URL);
    // export, then import the same file
    const [download] = await Promise.all([page.waitForEvent('download'), tap('Spielstand exportieren')]);
    const savePath = join(OUT, `${vp.name}-export.json`);
    await download.saveAs(savePath);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tap('Spielstand importieren')]);
    await chooser.setFiles(savePath);
    await tap('Ersetzen');
    await page.getByText('Spielstand geladen.').waitFor();
    await tap('Zurück');
    await tap('Ruhmeshalle');
    await page.getByText('Im Moor ertrunken', { exact: false }).first().waitFor();
    await tap('Zurück');

    // offline: service worker must serve everything
    await page.goto(URL);
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, null, { timeout: 10000 }).catch(() => undefined);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 10000 });
    await context.setOffline(true);
    await page.reload();
    await page.getByText('Neues Spiel').waitFor({ timeout: 5000 });
    await shot('17-offline-title');
    await context.setOffline(false);
    await context.close();
    console.log(`[${vp.name}] ok`);
  }
  await browser.close();
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  server.kill();
}

if (errors.length) {
  console.error('Console errors:\n' + errors.join('\n'));
  failed = true;
}
console.log(failed ? 'shots FAILED' : `shots ok → ${OUT}`);
process.exit(failed ? 1 : 0);
