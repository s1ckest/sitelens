import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.ts';
import { createStore } from '../src/server/store.ts';
import { AuditError, type AuditOptions } from '../src/engine/audit.ts';
import type { Audit, StreamMessage } from '../src/shared/types.ts';

const fakeAudit = (id: string, url = 'https://example.com/'): Audit => ({
  id, url, startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), durationMs: 5, options: { maxPages: 1 },
  pages: [], issues: [], scores: { overall: 90, categories: { performance: 90, accessibility: 90, seo: 90, 'best-practices': 90, mobile: 90 } },
  linksChecked: 0, engine: { playwright: 'test', axe: 'test', userAgent: 'test' }, notes: [],
});

let dir: string;
let server: Server;
let base: string;
let auditImpl: (url: string, opts: AuditOptions) => Promise<Audit>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sitelens-test-'));
  auditImpl = async (_url, opts) => {
    opts.onProgress?.({ stage: 'page', message: 'Auditing', percent: 50 });
    return fakeAudit('mabc1234-0123abcd');
  };
  const app = createApp({ store: createStore(dir), maxConcurrent: 1, audit: (u, o) => auditImpl(u, o) });
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

const post = (body: unknown) => fetch(`${base}/api/audits`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const lines = async (res: Response) => (await res.text()).trim().split('\n').map((l) => JSON.parse(l) as StreamMessage);

describe('POST /api/audits', () => {
  it('streams progress, then the saved audit', async () => {
    const res = await post({ url: 'example.com' });
    expect(res.headers.get('content-type')).toContain('application/x-ndjson');
    const msgs = await lines(res);
    expect(msgs.map((m) => m.type)).toEqual(['progress', 'done']);
    const list = await (await fetch(`${base}/api/audits`)).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'mabc1234-0123abcd', overall: 90, counts: { critical: 0, warning: 0, info: 0 } });
  });

  it.each([
    [{}, /Enter a website/],
    [{ url: 'javascript:alert(1)' }, /Only http and https/],
    [{ url: 'https://example.com', maxPages: 0 }, /1 to 10/],
    [{ url: 'https://example.com', maxPages: 11 }, /1 to 10/],
    [{ url: 'https://example.com', maxPages: 2.5 }, /1 to 10/],
  ])('rejects invalid input %j', async (body, msg) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(msg);
  });

  it('rejects malformed JSON', async () => {
    const res = await fetch(`${base}/api/audits`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
    expect(res.status).toBe(400);
  });

  it('reports audit errors in the stream without saving', async () => {
    auditImpl = async () => { throw new AuditError('Could not reach example.com.'); };
    const msgs = await lines(await post({ url: 'example.com' }));
    expect(msgs).toEqual([{ type: 'error', message: 'Could not reach example.com.' }]);
    expect(await (await fetch(`${base}/api/audits`)).json()).toEqual([]);
  });

  it('hides unexpected error details', async () => {
    auditImpl = async () => { throw new Error('secret stack detail'); };
    const orig = console.error;
    console.error = () => {};
    const msgs = await lines(await post({ url: 'example.com' }));
    console.error = orig;
    expect(msgs[0]).toMatchObject({ type: 'error' });
    expect(JSON.stringify(msgs)).not.toContain('secret');
  });

  it('limits concurrent audits and aborts when the client disconnects', async () => {
    let aborted = false;
    auditImpl = (_u, opts) => new Promise((_, reject) => {
      opts.signal!.addEventListener('abort', () => { aborted = true; reject(new AuditError('cancelled')); });
    });
    const ac = new AbortController();
    const first = await fetch(`${base}/api/audits`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'example.com' }), signal: ac.signal });
    expect(first.status).toBe(200);
    expect((await post({ url: 'example.org' })).status).toBe(429);
    ac.abort();
    await new Promise((r) => setTimeout(r, 100));
    expect(aborted).toBe(true);
  });
});

describe('stored audits', () => {
  it('gets, exports and deletes an audit', async () => {
    await lines(await post({ url: 'example.com' }));
    const id = 'mabc1234-0123abcd';
    expect((await (await fetch(`${base}/api/audits/${id}`)).json()).id).toBe(id);
    const json = await fetch(`${base}/api/audits/${id}/report.json`);
    expect(json.headers.get('content-disposition')).toContain('sitelens-example.com');
    expect((await fetch(`${base}/api/audits/${id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await fetch(`${base}/api/audits/${id}`)).status).toBe(404);
    expect((await fetch(`${base}/api/audits/${id}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('rejects path traversal and unknown ids', async () => {
    for (const id of ['..%2F..%2Fetc%2Fpasswd', 'nope', 'mabc1234-0123abcd%00'])
      expect((await fetch(`${base}/api/audits/${id}`)).status).toBe(404);
  });

  it('skips corrupt files when listing', async () => {
    await writeFile(join(dir, 'mzzz9999-deadbeef.json'), '{broken');
    const orig = console.warn;
    console.warn = () => {};
    const res = await fetch(`${base}/api/audits`);
    console.warn = orig;
    expect(await res.json()).toEqual([]);
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const res = await fetch(`${base}/api/unknown`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found.' });
  });
});
