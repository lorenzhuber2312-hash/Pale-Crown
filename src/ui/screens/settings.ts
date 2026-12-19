import { button, h } from '../dom.ts';
import type { App } from '../app.ts';
import { parseSave, serializeSave, SaveError, type Settings } from '../../engine/save.ts';
import type { DefenseDifficulty } from '../../engine/stats.ts';
import { downloadText, pickTextFile, saveFileName } from '../../platform/files.ts';
import { confirmDialog, screenHeader, toast } from './common.ts';
import { titleScreen } from './title.ts';
import { applyAudioSettings } from '../../audio/audio.ts';
import { trainingScreen } from './training.ts';

const DIFFICULTIES: [DefenseDifficulty, string][] = [
  ['veryEasy', 'Sehr leicht'],
  ['easy', 'Leicht'],
  ['normal', 'Normal'],
  ['hard', 'Schwer'],
];

export function settingsScreen(app: App): HTMLElement {
  const root = h('div', { class: 'screen settings-screen' });
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => {
    app.meta.settings[k] = v;
    applyAudioSettings(app.meta.settings);
    void app.saveMeta();
  };

  const slider = (label: string, key: 'musicVolume' | 'sfxVolume') => {
    const input = h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(app.meta.settings[key] * 100), 'aria-label': label });
    const out = h('span', { class: 'num' }, `${Math.round(app.meta.settings[key] * 100)} %`);
    input.addEventListener('input', () => {
      set(key, Number(input.value) / 100);
      out.textContent = `${input.value} %`;
    });
    return h('label', { class: 'setting' }, h('span', null, label), input, out);
  };

  const toggle = (label: string, key: 'muted' | 'vibration') =>
    button([h('span', null, label), h('span', { class: 'toggle-state' }, app.meta.settings[key] ? 'An' : 'Aus')], () => {
      set(key, !app.meta.settings[key]);
      render();
    }, `btn setting-toggle ${app.meta.settings[key] ? 'on' : ''}`, { 'aria-pressed': app.meta.settings[key] });

  const render = () => {
    const st = app.meta.settings;
    const offset = h('input', { type: 'range', min: -100, max: 100, step: 10, value: st.inputOffset, 'aria-label': 'Eingabe-Versatz' });
    const offsetOut = h('span', { class: 'num' }, `${st.inputOffset} ms`);
    offset.addEventListener('input', () => {
      set('inputOffset', Number(offset.value));
      offsetOut.textContent = `${offset.value} ms`;
    });
    root.replaceChildren(
      screenHeader('Einstellungen', () => app.show(titleScreen)),
      h('div', { class: 'scroll' },
        h('h2', null, 'Ton'),
        h('div', { class: 'panel' }, slider('Musik', 'musicVolume'), slider('Effekte', 'sfxVolume'), toggle('Stumm', 'muted')),
        h('h2', null, 'Abwehr'),
        h('div', { class: 'panel' },
          h('p', { class: 'small' }, 'Größe der Zeitfenster bei der Abwehr im Kampf.'),
          h('div', { class: 'segmented' }, DIFFICULTIES.map(([k, label]) =>
            button(label, () => { set('defenseDifficulty', k); render(); }, `btn ${st.defenseDifficulty === k ? 'selected' : ''}`, { 'aria-pressed': st.defenseDifficulty === k }))),
          h('label', { class: 'setting' }, h('span', null, 'Eingabe-Versatz'), offset, offsetOut),
          h('p', { class: 'small' }, 'Wenn deine Abwehr regelmäßig zu spät gewertet wird, schiebe den Regler nach rechts.'),
          toggle('Vibration', 'vibration'),
          button('Abwehr üben', () => app.show(trainingScreen(settingsScreen)), 'btn'),
        ),
        h('h2', null, 'Spielstand'),
        h('div', { class: 'panel stack' },
          button('Spielstand exportieren', () => {
            downloadText(saveFileName(), serializeSave(app.run, app.meta));
            toast('Spielstand gespeichert.');
          }),
          button('Spielstand importieren', async () => {
            const text = await pickTextFile();
            if (!text) return;
            try {
              const { run, meta } = parseSave(text);
              confirmDialog('Der importierte Spielstand ersetzt den aktuellen Helden, die Ruhmeshalle und die Einstellungen.', 'Ersetzen', () => {
                app.replaceAll(run, meta);
                applyAudioSettings(meta.settings);
                toast('Spielstand geladen.');
                render();
              });
            } catch (e) {
              toast(e instanceof SaveError ? e.message : 'Die Datei konnte nicht gelesen werden.');
            }
          }),
          app.run ? button('Aktuellen Helden aufgeben', () =>
            confirmDialog(`${app.run!.hero.name} wird gelöscht und erscheint nicht in der Ruhmeshalle.`, 'Löschen', () => {
              app.abandonRun();
              toast('Held gelöscht.');
              render();
            }), 'btn btn-danger') : null,
        ),
        h('p', { class: 'small dim center' }, `Version ${__APP_VERSION__} · Läuft vollständig offline.`),
      ),
    );
  };
  render();
  return root;
}
