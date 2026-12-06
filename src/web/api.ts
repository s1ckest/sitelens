import type { Audit, AuditSummary, ProgressEvent, StreamMessage } from '../shared/types.ts';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `Request failed (${res.status}).`);
  }
  return res.json();
}

export const api = {
  health: () => fetch('/api/health').then((r) => json<{ allowPrivate: boolean; maxPages: number }>(r)),
  list: () => fetch('/api/audits').then((r) => json<AuditSummary[]>(r)),
  get: (id: string) => fetch(`/api/audits/${encodeURIComponent(id)}`).then((r) => json<Audit>(r)),
  remove: async (id: string) => {
    const r = await fetch(`/api/audits/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!r.ok && r.status !== 404) throw new Error('Could not delete the audit.');
  },

  /** Starts an audit and streams progress. Resolves with the finished audit. */
  async run(url: string, maxPages: number, onProgress: (e: ProgressEvent) => void, signal: AbortSignal): Promise<Audit> {
    const res = await fetch('/api/audits', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, maxPages }),
      signal,
    });
    if (!res.ok || !res.body) await json(res);
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const msg = JSON.parse(buffer.slice(0, nl)) as StreamMessage;
        buffer = buffer.slice(nl + 1);
        if (msg.type === 'progress') onProgress(msg.event);
        else if (msg.type === 'done') return msg.audit;
        else throw new Error(msg.message);
      }
    }
    throw new Error('The connection to the server closed before the audit finished.');
  },

  /** Downloads a report file, surfacing server errors instead of saving an error page. */
  async download(id: string, format: 'pdf' | 'json') {
    const res = await fetch(`/api/audits/${encodeURIComponent(id)}/report.${format}`);
    if (!res.ok) await json(res);
    const name = /filename="?([^";]+)"?/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `sitelens-report.${format}`;
    const href = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  },
};
