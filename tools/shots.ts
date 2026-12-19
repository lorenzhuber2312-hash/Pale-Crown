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
      if (await page.getByRole('button', { name: /Kampf gewinnen/ }).count()) {
        await shot(`09-combat-placeholder`);
        await tap(/Kampf gewinnen/);
      } else if (await page.getByRole('button', { name: 'Weiter' }).count()) {
        await tap('Weiter');
      } else {
        const opts = page.locator('.option:not([disabled])');
        await opts.last().click();
      }
      await page.waitForTimeout(50);
      if (i === 1) await shot('10-event-2');
    }
    await page.locator('.hud-portrait').click();
    await shot('11-sheet');
    await page.getByRole('button', { name: 'Zurück' }).click();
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
