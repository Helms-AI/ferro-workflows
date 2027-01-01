import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { writeDocs } from './docs-pages';

const root = import.meta.dirname;
const site = /<meta name="application-name" content="([^"]+)"/.exec(readFileSync(`${root}/index.html`, 'utf8'))?.[1] ?? 'Documentation';

export default defineConfig(() => ({
  base: './',
  build: { rollupOptions: { input: writeDocs(root, site) } },
  plugins: [{
    name: 'docs-pages',
    configureServer(server) {
      server.watcher.add(`${root}/content/docs`);
      server.watcher.on('all', (_event, file) => {
        if (!file.startsWith(`${root}/content/docs/`)) return;
        try { writeDocs(root, site); server.ws.send({ type: 'full-reload' }); } catch (error) { server.config.logger.error(String(error)); }
      });
    }
  }]
}));
