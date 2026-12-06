import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApp } from './app.ts';
import { createStore } from './store.ts';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');
const dev = process.argv.includes('--dev');
const allowPrivate = process.argv.includes('--allow-private');
const port = Number(process.env.PORT ?? 5170);
// Bound to loopback by default: the server can make the browser fetch arbitrary public URLs, so it should not be exposed on a network.
const host = process.env.HOST ?? '127.0.0.1';
const store = createStore(resolve(process.env.SITELENS_DATA_DIR ?? join(root, 'data', 'audits')));

const app = createApp({ store, allowPrivate });

if (dev) {
  const { createServer } = await import('vite');
  const vite = await createServer({ configFile: join(root, 'vite.config.ts'), server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
} else {
  const web = join(root, 'dist', 'web');
  if (!existsSync(join(web, 'index.html'))) {
    console.error('The web app is not built yet. Run "npm run build" first, or use "npm run dev".');
    process.exit(1);
  }
  app.use(express.static(web, { index: 'index.html', maxAge: '1h' }));
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(join(web, 'index.html')) : next()));
}

app.listen(port, host, () => {
  console.log(`SiteLens running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}${dev ? ' (development)' : ''}`);
  console.log(`Audits are saved in ${store.dir}`);
  if (allowPrivate) console.warn('Warning: --allow-private is on. Local and private network addresses can be audited.');
}).on('error', (e) => {
  console.error(`Could not start the server: ${e.message}`);
  process.exit(1);
});
