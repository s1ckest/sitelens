// End-to-end engine test: real Chromium against the local fixture site with intentional issues.
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer } from '../fixtures/server.ts';
import { runAudit, AuditError } from '../src/engine/audit.ts';
import { UnsafeUrlError } from '../src/engine/url-safety.ts';
import type { Audit } from '../src/shared/types.ts';

let server: Server;
let url: string;
let audit: Audit;
const progress: number[] = [];

beforeAll(async () => {
  ({ url, server } = await startFixtureServer());
  audit = await runAudit(url, { allowPrivate: true, maxPages: 5, onProgress: (e) => progress.push(e.percent) });
}, 120_000);
afterAll(() => server?.close());

const on = (path: string) => audit.issues.filter((i) => new URL(i.pageUrl).pathname === path).map((i) => i.id);

describe('audit of the fixture site', () => {
  it('crawls same-site HTML pages only, without duplicates or error pages', () => {
    expect(audit.pages.map((p) => new URL(p.url).pathname).sort()).toEqual(['/', '/about.html', '/overflow.html']);
  });

  it('detects every intentional issue on the home page', () => {
    const ids = on('/');
    for (const id of [
      'title-length', 'meta-description-missing', 'heading-skip', 'heading-empty', 'canonical-missing', 'og-incomplete',
      'charset-missing', 'favicon-missing', 'image-alt-missing', 'resources-broken', 'console-errors', 'https-missing',
      'viewport-missing', 'links-broken-internal', 'axe:button-name', 'axe:color-contrast', 'axe:html-has-lang',
    ]) expect(ids, id).toContain(id);
  });

  it('reports broken resources and links with details', () => {
    const res = audit.issues.find((i) => i.id === 'resources-broken')!;
    expect(res.severity).toBe('critical'); // a stylesheet failed
    expect(res.items!.join('\n')).toMatch(/404 stylesheet .*missing\.css/);
    expect(res.items!.join('\n')).toMatch(/404 image .*missing-photo\.png/);
    const links = audit.issues.find((i) => i.id === 'links-broken-internal')!.items!.join('\n');
    expect(links).toMatch(/HTTP 404 .*missing-page\.html/);
    expect(links).toMatch(/HTTP 500 .*server-error/);
    expect(links).not.toMatch(/redirect-me|about\.html|mailto/);
  });

  it('detects horizontal overflow on a responsive page', () => {
    const overflow = audit.issues.find((i) => i.id === 'horizontal-overflow')!;
    expect(new URL(overflow.pageUrl).pathname).toBe('/overflow.html');
    expect(overflow.items![0]).toMatch(/^div\.wide/);
  });

  it('keeps the well-formed control page nearly clean', () => {
    expect(on('/about.html')).toEqual(['https-missing']);
  });

  it('records real performance measurements', () => {
    for (const p of audit.pages) {
      expect(p.status).toBe(200);
      expect(p.metrics.fcp).toBeGreaterThan(0);
      expect(p.metrics.ttfb).toBeGreaterThan(0);
      expect(p.metrics.requests).toBeGreaterThan(0);
      expect(p.metrics.transferBytes).toBeGreaterThan(500);
      expect(p.accessibility.passes).toBeGreaterThan(0);
    }
  });

  it('scores pages consistently and reports monotonic progress', () => {
    const home = audit.pages.find((p) => new URL(p.url).pathname === '/')!;
    const about = audit.pages.find((p) => p.url.endsWith('/about.html'))!;
    expect(home.overall).toBeLessThan(about.overall);
    expect(audit.scores.overall).toBeGreaterThan(0);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });
});

describe('safety', () => {
  it('refuses local addresses unless explicitly allowed', async () => {
    await expect(runAudit(url)).rejects.toThrow(UnsafeUrlError);
    await expect(runAudit('http://169.254.169.254/latest/meta-data')).rejects.toThrow(UnsafeUrlError);
  });

  it('can be cancelled', async () => {
    const ac = new AbortController();
    const p = runAudit(url, { allowPrivate: true, signal: ac.signal, onProgress: (e) => { if (e.stage === 'page') ac.abort(); } });
    await expect(p).rejects.toThrow(AuditError);
    await expect(p).rejects.toThrow(/cancelled/);
  }, 60_000);

  it('reports unreachable sites clearly', async () => {
    await expect(runAudit('http://127.0.0.1:1/', { allowPrivate: true })).rejects.toThrow(/Could not reach/);
  });
});
