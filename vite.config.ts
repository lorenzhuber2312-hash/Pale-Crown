import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { loadContent } from './tools/lib/data.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const VIRTUAL = 'virtual:content';
const RESOLVED = '\0' + VIRTUAL;

/** Serves data/*.yaml as one JSON module and reloads the page when content changes. */
function contentPlugin(): Plugin {
  return {
    name: 'pale-crown-content',
    resolveId(id) {
      return id === VIRTUAL ? RESOLVED : undefined;
    },
    load(id) {
      if (id !== RESOLVED) return;
      const { content, issues } = loadContent();
      for (const i of issues) this.warn(`${i.file}: ${i.message}`);
      for (const ev of Object.values(content.events)) delete ev.file;
      return `export default ${JSON.stringify(content)};`;
    },
    configureServer(server) {
      server.watcher.add('data');
      server.watcher.on('all', (_event, file) => {
        if (!file.replace(/\\/g, '/').includes('/data/')) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [contentPlugin()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
