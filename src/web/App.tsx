import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Audit, AuditSummary, ProgressEvent } from '../shared/types.ts';
import { api } from './api.ts';
import { Compare } from './Compare.tsx';
import { Report } from './Report.tsx';
import { formatDate, hostOf, Icon, ScorePill } from './ui.tsx';

type Route = { view: 'new' } | { view: 'audit'; id: string } | { view: 'compare'; before?: string; after?: string };

function parseRoute(hash: string): Route {
  const [, view, a, b] = hash.replace(/^#\/?/, '#/').split('/');
  if (view === 'audit' && a) return { view: 'audit', id: decodeURIComponent(a) };
  if (view === 'compare') return { view: 'compare', before: a && decodeURIComponent(a), after: b && decodeURIComponent(b) };
  return { view: 'new' };
}
const go = (hash: string) => { window.location.hash = hash; };

const STEPS: { stage: ProgressEvent['stage']; label: string }[] = [
  { stage: 'validate', label: 'Validate address and redirects' },
  { stage: 'browser', label: 'Start headless browser' },
  { stage: 'page', label: 'Load pages, measure performance, run accessibility and mobile checks' },
  { stage: 'links', label: 'Check links' },
  { stage: 'score', label: 'Score results' },
];

const PAGE_OPTIONS = [1, 5, 10];
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  const [history, setHistory] = useState<AuditSummary[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [url, setUrl] = useState('');
  const [maxPages, setMaxPages] = useState(1);
  const [formError, setFormError] = useState<string | null>(null);
  const [progress, setProgress] = useState<(ProgressEvent & { startedAt: number }) | null>(null);
  const [, setTick] = useState(0);
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? 'light');
  const controller = useRef<AbortController | null>(null);
  const urlInput = useRef<HTMLInputElement>(null);

  const toast = useCallback((msg: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);

  const refreshHistory = useCallback(() =>
    api.list().then((h) => { setHistory(h); setHistoryError(null); }, (e) => setHistoryError(e.message)), []);

  useEffect(() => {
    const onHash = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onHash);
    refreshHistory();
    api.health().then((h) => setAllowPrivate(h.allowPrivate), () => {});
    return () => window.removeEventListener('hashchange', onHash);
  }, [refreshHistory]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('sitelens-theme', theme); } catch { /* storage unavailable */ }
  }, [theme]);

  // Load the audit for the current route.
  const routeId = route.view === 'audit' ? route.id : null;
  useEffect(() => {
    if (!routeId) return;
    if (audit?.id === routeId) return;
    let live = true;
    setAuditError(null);
    api.get(routeId).then((a) => live && setAudit(a), (e) => live && setAuditError(e.message));
    return () => { live = false; };
  }, [routeId, audit?.id]);

  // Elapsed-time ticker while an audit runs.
  useEffect(() => {
    if (!progress) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [!!progress]);

  // Keyboard: ⌘K / Ctrl+K or "/" focuses the address field; Escape cancels a running audit.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault();
        if (route.view === 'compare') go('#/');
        setTimeout(() => { urlInput.current?.focus(); urlInput.current?.select(); });
      } else if (e.key === 'Escape' && controller.current && !document.querySelector('dialog[open]')) {
        controller.current.abort();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [route.view]);

  async function startAudit(e: FormEvent) {
    e.preventDefault();
    const value = url.trim();
    if (!value) return setFormError('Enter a website address, for example https://example.com.');
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:/i.test(value) && !/^[^/:]+:\d+/.test(value))
      return setFormError('Only http:// and https:// addresses can be audited.');
    setFormError(null);
    const ac = new AbortController();
    controller.current = ac;
    setProgress({ stage: 'validate', message: 'Starting…', percent: 0, startedAt: Date.now() });
    try {
      const result = await api.run(value, maxPages, (ev) => setProgress((p) => ({ ...ev, startedAt: p?.startedAt ?? Date.now() })), ac.signal);
      setAudit(result);
      refreshHistory();
      go(`#/audit/${result.id}`);
      toast(`Audit complete · score ${result.scores.overall}`);
    } catch (err) {
      setFormError(ac.signal.aborted ? 'Audit cancelled.' : (err as Error).message);
    } finally {
      controller.current = null;
      setProgress(null);
    }
  }

  async function deleteAudit(s: AuditSummary) {
    if (!window.confirm(`Delete the audit of ${hostOf(s.url)} from ${formatDate(s.startedAt)}? This cannot be undone.`)) return;
    try {
      await api.remove(s.id);
      await refreshHistory();
      if (route.view === 'audit' && route.id === s.id) { setAudit(null); go('#/'); }
      toast('Audit deleted');
    } catch (e) {
      toast((e as Error).message);
    }
  }

  function openCompare() {
    if (!history || history.length < 2) return go('#/compare');
    const after = (route.view === 'audit' && route.id) || history[0].id;
    const afterSummary = history.find((h) => h.id === after) ?? history[0];
    const before = history.find((h) => h.id !== after && hostOf(h.url) === hostOf(afterSummary.url) && h.startedAt < afterSummary.startedAt)
      ?? history.find((h) => h.id !== after)!;
    go(`#/compare/${before.id}/${after}`);
  }

  const running = !!progress;
  const stageIndex = progress ? STEPS.findIndex((s) => s.stage === progress.stage) : -1;
  const shownAudit = route.view === 'audit' && audit?.id === route.id ? audit : null;

  return (
    <div className="app">
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <aside className="sidebar" aria-label="Navigation and audit history">
        <div className="brand">
          <span className="brand-name"><span className="brand-mark"><Icon name="search" size={13} /></span>SiteLens</span>
          <button className="btn btn-ghost btn-icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
        </div>
        <nav className="nav">
          <a className="nav-item" href="#/" aria-current={route.view === 'new' ? 'page' : undefined}
            onClick={() => setTimeout(() => urlInput.current?.focus())}>
            <Icon name="plus" /> New audit <kbd>{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          </a>
          <button className="nav-item" onClick={openCompare} aria-current={route.view === 'compare' ? 'page' : undefined}>
            <Icon name="compare" /> Compare audits
          </button>
        </nav>
        <div className="section-label" id="history-label">History</div>
        <div className="history" role="list" aria-labelledby="history-label">
          {historyError && <div className="history-empty" role="alert">{historyError}</div>}
          {!history && !historyError && <div className="history-empty">Loading…</div>}
          {history?.length === 0 && <div className="history-empty">No audits yet. Results are saved on this computer.</div>}
          {history?.map((h) => (
            <div role="listitem" key={h.id} className="history-item" aria-current={route.view === 'audit' && route.id === h.id ? 'page' : undefined}>
              <a href={`#/audit/${h.id}`} style={{ color: 'inherit', textDecoration: 'none', minWidth: 0, display: 'grid' }}
                aria-label={`${hostOf(h.url)}, ${formatDate(h.startedAt)}, score ${h.overall}`}>
                <span className="host">{hostOf(h.url)}</span>
                <span className="date num">{formatDate(h.startedAt)}{h.pages > 1 ? ` · ${h.pages} pages` : ''}</span>
              </a>
              <ScorePill score={h.overall} />
              <button className="btn btn-ghost btn-icon delete" aria-label={`Delete audit of ${hostOf(h.url)} from ${formatDate(h.startedAt)}`}
                title="Delete audit" onClick={() => deleteAudit(h)}>
                <Icon name="trash" size={14} />
              </button>
            </div>
          ))}
        </div>
        <div className="sidebar-foot">Runs locally. No data leaves this computer except requests to the sites you audit.</div>
      </aside>

      <main className="main" id="main" tabIndex={-1}>
        <div className="main-inner">
          {route.view !== 'compare' && (
            <section aria-label="Start an audit" style={{ marginBottom: 24 }}>
              <form className="audit-form" onSubmit={startAudit} noValidate>
                <div className="url-field">
                  <span className="lead"><Icon name="globe" /></span>
                  <label htmlFor="url" className="sr-only">Website address</label>
                  <input id="url" ref={urlInput} className="input" type="url" inputMode="url" autoComplete="url" spellCheck={false}
                    placeholder="https://example.com" value={url} disabled={running}
                    onChange={(e) => { setUrl(e.target.value); setFormError(null); }}
                    aria-invalid={!!formError} aria-describedby={formError ? 'form-error' : 'form-hint'} />
                  <kbd aria-hidden="true">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
                </div>
                <label htmlFor="pages" className="sr-only">Pages to audit</label>
                <select id="pages" className="select" value={maxPages} disabled={running} onChange={(e) => setMaxPages(Number(e.target.value))}
                  title="Pages to audit. More than one follows links on the same site.">
                  {PAGE_OPTIONS.map((n) => <option key={n} value={n}>{n === 1 ? 'Single page' : `Up to ${n} pages`}</option>)}
                </select>
                {running
                  ? <button type="button" className="btn btn-lg" onClick={() => controller.current?.abort()}>Cancel <kbd>Esc</kbd></button>
                  : <button type="submit" className="btn btn-primary btn-lg">Run audit</button>}
              </form>
              {formError
                ? <div id="form-error" className="alert alert-error" role="alert" style={{ marginTop: 8 }}><Icon name="critical" />{formError}</div>
                : <div id="form-hint" className="field-hint">
                    Public http(s) sites only{allowPrivate ? ' (local addresses allowed: server started with --allow-private)' : '; local and private network addresses are blocked'}.
                    Multi-page audits follow same-site links, respect robots.txt and pause between pages.
                  </div>}
            </section>
          )}

          {running && progress && (
            <section className="panel panel-body" aria-live="polite" aria-busy="true" style={{ marginBottom: 24 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
                <strong style={{ fontSize: 14, fontWeight: 600 }}>Auditing {hostOf(url.includes('://') ? url : `https://${url}`)}</strong>
                <span className="subtle num" style={{ fontSize: 12 }}>{progress.percent}% · {Math.round((Date.now() - progress.startedAt) / 1000)} s</span>
              </div>
              <div className="progress-bar" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Audit progress">
                <div style={{ width: `${Math.max(progress.percent, 2)}%` }} />
              </div>
              <ol className="steps">
                {STEPS.map((s, i) => {
                  const state = i < stageIndex ? 'done' : i === stageIndex ? 'active' : 'pending';
                  return (
                    <li key={s.stage} data-state={state}>
                      <Icon name={state === 'done' ? 'check' : state === 'active' ? 'spinner' : 'circle'} className={state === 'active' ? 'spin' : ''} />
                      {s.label}
                    </li>
                  );
                })}
              </ol>
              <div className="progress-message">{progress.message}</div>
            </section>
          )}

          {route.view === 'new' && !running && (
            <section className="welcome">
              <h1>Audit a website</h1>
              <p className="muted" style={{ maxWidth: 620, margin: 0 }}>
                Enter an address to load it in a real browser and check it. Each finding explains what is wrong, why it matters and how to fix it. Audits are saved here so you can compare them after making changes.
              </p>
              <ul className="checks">
                <li><strong>Performance</strong>Real browser timings: LCP, FCP, CLS, blocking time, server response and page weight.</li>
                <li><strong>Accessibility</strong>Automated axe-core checks for contrast, labels, names, landmarks and image alt text.</li>
                <li><strong>SEO & metadata</strong>Titles, descriptions, heading structure, canonical URLs and Open Graph tags.</li>
                <li><strong>Best practices</strong>HTTPS, broken links, missing resources and JavaScript errors.</li>
                <li><strong>Mobile</strong>Viewport configuration and content wider than a phone screen.</li>
              </ul>
              {allowPrivate && (
                <div className="alert alert-note" style={{ marginTop: 24 }}>
                  <Icon name="info" />
                  <span>Local addresses are enabled. Start the test site with <code>npm run fixture</code> and audit <code>http://127.0.0.1:4100</code> to see every check fire.</span>
                </div>
              )}
            </section>
          )}

          {route.view === 'audit' && (
            auditError ? (
              <div className="alert alert-error" role="alert"><Icon name="critical" />
                <span>{auditError} <a href="#/">Start a new audit</a></span></div>
            ) : shownAudit ? (
              <Report key={shownAudit.id} audit={shownAudit} toast={toast} />
            ) : (
              <div className="muted" role="status"><Icon name="spinner" className="spin" /> Loading audit…</div>
            )
          )}

          {route.view === 'compare' && history && (
            <Compare history={history} before={route.before} after={route.after}
              onSelect={(b, a) => go(`#/compare/${encodeURIComponent(b)}/${encodeURIComponent(a)}`)} />
          )}
        </div>
      </main>

      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className="toast">{t.msg}</div>)}
      </div>
    </div>
  );
}
