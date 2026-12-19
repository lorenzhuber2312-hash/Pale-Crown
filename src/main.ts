import '@fontsource/pixelify-sans/latin-400.css';
import '@fontsource/pixelify-sans/latin-600.css';
import '@fontsource/alegreya/latin-400.css';
import '@fontsource/alegreya/latin-400-italic.css';
import '@fontsource/alegreya/latin-700.css';
import './style.css';
import content from 'virtual:content';
import { App } from './ui/app.ts';
import { titleScreen } from './ui/screens/title.ts';
import { isNativeApp, requestPersistence } from './platform/storage.ts';
import { PALETTE } from './render/palette.ts';
import { preloadScenes } from './render/scenes.ts';
import { preloadVfx } from './render/vfx.ts';
import { applyAudioSettings, installAudioUnlock, setSongs } from './audio/audio.ts';

// palette as CSS variables: --c-ink, --c-gold, ...
for (const [name, hex] of PALETTE) document.documentElement.style.setProperty(`--c-${name}`, hex);

async function boot() {
  const root = document.getElementById('app')!;
  const app = new App(content, root);
  await Promise.all([app.load(), preloadScenes(), preloadVfx()]);
  applyAudioSettings(app.meta.settings);
  setSongs(content.music);
  installAudioUnlock();
  void requestPersistence();
  app.show(titleScreen);
  (window as unknown as { app: App }).app = app; // for debugging and screenshot scripts
}

if ('serviceWorker' in navigator && import.meta.env.PROD && !isNativeApp()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('service worker failed', e));
  });
}

void boot();
