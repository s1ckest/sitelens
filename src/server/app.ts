import express, { type NextFunction, type Request, type Response } from 'express';
import type { Audit, StreamMessage } from '../shared/types.ts';
import { AuditError, MAX_PAGES, runAudit, type AuditOptions } from '../engine/audit.ts';
import { normalizeUrl, UnsafeUrlError } from '../engine/url-safety.ts';
import { renderPdf } from './report.ts';
import type { Store } from './store.ts';

export interface AppOptions {
  store: Store;
  allowPrivate?: boolean;
  maxConcurrent?: number;
  audit?: (url: string, opts: AuditOptions) => Promise<Audit>;
}

const fileName = (a: Audit, ext: string) =>
  `sitelens-${new URL(a.url).hostname.replace(/[^a-z0-9.-]/gi, '')}-${a.startedAt.slice(0, 10)}.${ext}`;

export function createApp({ store, allowPrivate = false, maxConcurrent = 2, audit = runAudit }: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));
  let running = 0;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, allowPrivate, maxPages: MAX_PAGES });
  });

  app.post('/api/audits', async (req, res) => {
    const { url, maxPages = 1 } = req.body ?? {};
    if (typeof url !== 'string') return void res.status(400).json({ error: 'Enter a website address to audit.' });
    if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_PAGES)
      return void res.status(400).json({ error: `Pages to audit must be a whole number from 1 to ${MAX_PAGES}.` });
    try {
      normalizeUrl(url);
    } catch (e) {
      return void res.status(400).json({ error: (e as Error).message });
    }
    if (running >= maxConcurrent)
      return void res.status(429).json({ error: `Already running ${running} audits. Wait for one to finish and try again.` });

    running++;
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    res.status(200).set({ 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    res.flushHeaders();
    const send = (m: StreamMessage) => { if (!res.writableEnded) res.write(JSON.stringify(m) + '\n'); };
    try {
      const result = await audit(url, {
        maxPages,
        allowPrivate,
        signal: controller.signal,
        onProgress: (event) => send({ type: 'progress', event }),
      });
      await store.save(result);
      send({ type: 'done', audit: result });
    } catch (e) {
      const known = e instanceof AuditError || e instanceof UnsafeUrlError;
      if (!known) console.error('Audit failed:', e);
      send({ type: 'error', message: known ? (e as Error).message : 'The audit failed unexpectedly. Check the server log for details.' });
    } finally {
      running--;
      res.end();
    }
  });

  app.get('/api/audits', async (_req, res) => {
    res.json(await store.list());
  });

  const load = async (req: Request, res: Response) => {
    const a = await store.get(String(req.params.id));
    if (!a) res.status(404).json({ error: 'Audit not found.' });
    return a;
  };

  app.get('/api/audits/:id', async (req, res) => {
    const a = await load(req, res);
    if (a) res.json(a);
  });

  app.delete('/api/audits/:id', async (req, res) => {
    if (await store.remove(String(req.params.id))) res.status(204).end();
    else res.status(404).json({ error: 'Audit not found.' });
  });

  app.get('/api/audits/:id/report.json', async (req, res) => {
    const a = await load(req, res);
    if (a) res.attachment(fileName(a, 'json')).type('application/json').send(JSON.stringify(a, null, 2));
  });

  app.get('/api/audits/:id/report.pdf', async (req, res) => {
    const a = await load(req, res);
    if (!a) return;
    try {
      const pdf = await renderPdf(a);
      res.attachment(fileName(a, 'pdf')).type('application/pdf').send(pdf);
    } catch (e) {
      console.error('PDF export failed:', e);
      res.status(500).json({ error: 'Could not generate the PDF. Make sure Chromium is installed (npm run setup:browser).' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (err.type === 'entity.parse.failed') return void res.status(400).json({ error: 'Request body must be valid JSON.' });
    if (err.status && err.status < 500) return void res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
