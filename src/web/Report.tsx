import { useMemo, useRef, useState } from 'react';
import { CATEGORIES, CATEGORY_LABELS, SEVERITIES, type Audit, type Category, type Issue, type Severity } from '../shared/types.ts';
import { grade, PENALTY, WEIGHTS } from '../shared/scoring.ts';
import { formatMetric, METRIC_INFO, PERF_THRESHOLDS, rate } from '../shared/metrics.ts';
import { api } from './api.ts';
import { formatDate, GRADE_LABEL, hostOf, Icon, pathOf, ScorePill, ScoreRing, SEVERITY_LABEL, SeverityBadge, Tooltip } from './ui.tsx';

const CATEGORY_HELP: Record<Category, string> = {
  performance: 'Based on real browser measurements of loading speed, layout stability and page weight.',
  accessibility: 'Automated axe-core checks plus image alt text. Automated tests cannot confirm full accessibility.',
  seo: 'Titles, descriptions, headings, canonical URLs and social sharing metadata.',
  'best-practices': 'HTTPS, broken links, failing resources, script errors and basic metadata.',
  mobile: 'Phone viewport configuration and content wider than the screen.',
};
const RATING_LABEL = { good: 'Good', 'needs-improvement': 'Needs improvement', poor: 'Poor' } as const;
const RATING_COLOR = { good: 'var(--good)', 'needs-improvement': 'var(--fair)', poor: 'var(--poor)' } as const;
const issueKey = (i: Issue) => `${i.id}|${i.pageUrl}`;

export function Report({ audit, toast }: { audit: Audit; toast: (msg: string) => void }) {
  const [pageIdx, setPageIdx] = useState(0);
  const [severity, setSeverity] = useState<Severity | 'all'>('all');
  const [category, setCategory] = useState<Category | 'all'>('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState<'pdf' | 'json' | null>(null);
  const scoringDialog = useRef<HTMLDialogElement>(null);
  const issuesRef = useRef<HTMLDivElement>(null);
  const multi = audit.pages.length > 1;
  const page = audit.pages[Math.min(pageIdx, audit.pages.length - 1)];

  const sorted = useMemo(
    () => [...audit.issues].sort((a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category)),
    [audit],
  );
  const q = query.trim().toLowerCase();
  const filtered = sorted.filter((i) =>
    (severity === 'all' || i.severity === severity) &&
    (category === 'all' || i.category === category) &&
    (!q || `${i.title} ${i.description} ${i.pageUrl}`.toLowerCase().includes(q)));
  const inCategory = sorted.filter((i) => category === 'all' || i.category === category);
  const count = (list: Issue[], s?: Severity, c?: Category) => list.filter((i) => (!s || i.severity === s) && (!c || i.category === c)).length;
  const a11y = audit.pages.reduce((s, p) => ({ passes: s.passes + p.accessibility.passes, incomplete: s.incomplete + p.accessibility.incomplete }), { passes: 0, incomplete: 0 });

  const focusIssues = (s: Severity | 'all', c: Category | 'all') => {
    setSeverity(s);
    setCategory(c);
    setQuery('');
    issuesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const toggle = (k: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(k)) next.delete(k); else next.add(k);
    return next;
  });
  const exportReport = async (format: 'pdf' | 'json') => {
    setExporting(format);
    try {
      await api.download(audit.id, format);
      toast(`${format.toUpperCase()} report downloaded`);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="stack">
      <header className="report-head">
        <div style={{ minWidth: 0 }}>
          <h1 className="report-title">{hostOf(audit.url)}</h1>
          <div className="report-url">{audit.url}</div>
          <div className="report-meta num">
            {formatDate(audit.startedAt)} · {audit.pages.length} page{multi ? 's' : ''} · {audit.linksChecked} links checked · {(audit.durationMs / 1000).toFixed(1)} s
          </div>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => exportReport('json')} disabled={!!exporting}>
            <Icon name={exporting === 'json' ? 'spinner' : 'download'} className={exporting === 'json' ? 'spin' : ''} /> JSON
          </button>
          <button className="btn" onClick={() => exportReport('pdf')} disabled={!!exporting}>
            <Icon name={exporting === 'pdf' ? 'spinner' : 'doc'} className={exporting === 'pdf' ? 'spin' : ''} />
            {exporting === 'pdf' ? 'Generating…' : 'PDF report'}
          </button>
        </div>
      </header>

      <section className="panel overview" aria-label="Scores">
        <div className="overview-score">
          <ScoreRing score={audit.scores.overall} />
          <div>
            <div className="ring-label">Health score · <span className={`g-${grade(audit.scores.overall)}`}>{GRADE_LABEL[grade(audit.scores.overall)]}</span></div>
            <button className="btn btn-ghost" style={{ height: 26, marginTop: 4 }} onClick={() => scoringDialog.current?.showModal()}>How scores work</button>
          </div>
        </div>
        <div className="overview-cats">
          {CATEGORIES.map((c) => {
            const s = audit.scores.categories[c];
            return (
              <div className="cat-row" key={c}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {CATEGORY_LABELS[c]}
                  <Tooltip text={`${CATEGORY_HELP[c]} Weight in overall score: ${WEIGHTS[c]}%.`} label={`About ${CATEGORY_LABELS[c]}`} />
                </span>
                <div className="bar" role="presentation"><div className={`bg-${grade(s)}`} style={{ width: `${s}%` }} /></div>
                <span className={`cat-score num g-${grade(s)}`}>{s}</span>
              </div>
            );
          })}
          <p className="subtle" style={{ fontSize: 12, margin: 0 }}>
            Accessibility reflects automated checks only: {a11y.passes} rules passed, {a11y.incomplete} need manual review. It does not certify WCAG compliance.
          </p>
        </div>
      </section>

      <section className="panel" aria-labelledby="perf-title">
        <div className="panel-head">
          <h2 className="panel-title" id="perf-title">
            Performance
            <Tooltip text="Measured in headless Chromium on this computer during one cold load. Real visitors will see different numbers depending on device and network." />
          </h2>
          {multi && (
            <select className="select select-sm" aria-label="Page for performance metrics" value={pageIdx} onChange={(e) => setPageIdx(Number(e.target.value))}>
              {audit.pages.map((p, i) => <option key={p.url} value={i}>{pathOf(p.url)}</option>)}
            </select>
          )}
        </div>
        <div className="metrics">
          {(Object.keys(PERF_THRESHOLDS) as (keyof typeof PERF_THRESHOLDS)[]).map((k) => {
            const v = page.metrics[k];
            const r = v == null ? null : rate(k, v);
            return (
              <div className="metric" key={k}>
                <div className="metric-label">{METRIC_INFO[k].label} <Tooltip text={METRIC_INFO[k].help} label={`About ${METRIC_INFO[k].label}`} /></div>
                <div className="metric-value num">{v == null ? '—' : formatMetric(k, v)}</div>
                <div className="metric-foot">
                  {r ? <><span className="dot" style={{ background: RATING_COLOR[r] }} />{RATING_LABEL[r]} · good ≤ {formatMetric(k, PERF_THRESHOLDS[k][0])}</> : 'Not measured on this page'}
                </div>
              </div>
            );
          })}
        </div>
        <div className="panel-head" style={{ borderTop: '1px solid var(--border)', borderBottom: 0 }}>
          <span className="subtle num" style={{ fontSize: 12 }}>
            {page.metrics.requests} requests · DOM ready {page.metrics.domContentLoaded == null ? '—' : formatMetric('ttfb', page.metrics.domContentLoaded)} · load {page.metrics.load == null ? '—' : formatMetric('ttfb', page.metrics.load)}
          </span>
        </div>
      </section>

      <section className="panel" aria-labelledby="breakdown-title">
        <div className="panel-head"><h2 className="panel-title" id="breakdown-title">Issue breakdown</h2>
          <span className="subtle" style={{ fontSize: 12 }}>Select a number to filter the list</span></div>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Category</th>{SEVERITIES.map((s) => <th key={s} className="r">{SEVERITY_LABEL[s]}</th>)}<th className="r">Score</th></tr></thead>
          <tbody>
            {CATEGORIES.map((c) => (
              <tr key={c}>
                <td>{CATEGORY_LABELS[c]}</td>
                {SEVERITIES.map((s) => {
                  const n = count(sorted, s, c);
                  return (
                    <td key={s} className="r">
                      <button className={`count-btn ${n ? `sev-${s}` : ''}`} disabled={!n} onClick={() => focusIssues(s, c)}
                        aria-label={`${n} ${SEVERITY_LABEL[s]} issues in ${CATEGORY_LABELS[c]}`}>{n}</button>
                    </td>
                  );
                })}
                <td className="r"><ScorePill score={audit.scores.categories[c]} /></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>

      {multi && (
        <section className="panel" aria-labelledby="pages-title">
          <div className="panel-head"><h2 className="panel-title" id="pages-title">Pages audited</h2></div>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Page</th><th>Status</th><th className="r">Issues</th><th className="r">Score</th></tr></thead>
            <tbody>
              {audit.pages.map((p) => (
                <tr key={p.url}>
                  <td className="url-cell" title={p.url}>{pathOf(p.url)}<div className="subtle" style={{ fontSize: 12 }}>{p.title ?? 'No title'}</div></td>
                  <td className="num">{p.status ?? '—'}</td>
                  <td className="r num">{audit.issues.filter((i) => i.pageUrl === p.url).length}</td>
                  <td className="r"><ScorePill score={p.overall} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      )}

      <section className="panel" aria-labelledby="issues-title" ref={issuesRef} style={{ scrollMarginTop: 16 }}>
        <div className="panel-head" style={{ flexWrap: 'wrap' }}>
          <h2 className="panel-title" id="issues-title">Recommendations <span className="subtle num">{filtered.length}</span></h2>
          <div className="toolbar" style={{ flex: 1, justifyContent: 'flex-end' }}>
            <div className="segmented" role="group" aria-label="Filter by severity">
              <button aria-pressed={severity === 'all'} onClick={() => setSeverity('all')}>All <span className="subtle num">{inCategory.length}</span></button>
              {SEVERITIES.map((s) => (
                <button key={s} aria-pressed={severity === s} onClick={() => setSeverity(s)}>
                  <span className={`sev sev-${s}`}><Icon name={s} size={13} /></span>{SEVERITY_LABEL[s]} <span className="subtle num">{count(inCategory, s)}</span>
                </button>
              ))}
            </div>
            <select className="select select-sm" aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value as Category | 'all')}>
              <option value="all">All categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
            <div className="search">
              <Icon name="search" size={14} />
              <input className="input" type="search" placeholder="Search issues" aria-label="Search issues" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
          </div>
        </div>
        {filtered.length === 0 ? (
          <div className="empty">
            {audit.issues.length === 0 ? <><Icon name="check" size={20} /><p>No issues found. Automated checks passed for everything SiteLens tests.</p></>
              : <p>No issues match these filters. <button className="btn btn-ghost" onClick={() => focusIssues('all', 'all')}>Clear filters</button></p>}
          </div>
        ) : (
          <ul className="issues">
            {filtered.map((i) => {
              const k = issueKey(i);
              const expanded = open.has(k);
              const detailId = `issue-${k.replace(/[^a-z0-9]/gi, '-')}`;
              return (
                <li className="issue" key={k}>
                  <button className="issue-row" aria-expanded={expanded} aria-controls={detailId} onClick={() => toggle(k)}>
                    <SeverityBadge severity={i.severity} />
                    <span className="title">{i.title}<small>{i.description}</small></span>
                    {multi && <span className="tag" title={i.pageUrl}>{pathOf(i.pageUrl)}</span>}
                    <span className="tag">{CATEGORY_LABELS[i.category]}</span>
                    <Icon name="chevron" className="chev" />
                  </button>
                  {expanded && (
                    <div className="issue-detail" id={detailId}>
                      <div><h4>What we found</h4><p>{i.description}</p></div>
                      <div><h4>Why it matters</h4><p>{i.why}</p></div>
                      <div><h4>How to fix it</h4><p>{i.fix}</p></div>
                      {i.items?.length ? (
                        <div>
                          <h4>Affected {i.count && i.count > i.items.length ? `(showing ${i.items.length} of ${i.count})` : `(${i.items.length})`}</h4>
                          <ul className="affected">{i.items.map((x, n) => <li key={n}>{x}</li>)}</ul>
                        </div>
                      ) : null}
                      <div className="issue-foot">
                        <span>{i.source === 'axe' ? 'Automated check by axe-core' : 'SiteLens check'} · {SEVERITY_LABEL[i.severity]} · {i.pageUrl}</span>
                        {i.helpUrl && <a href={i.helpUrl} target="_blank" rel="noreferrer noopener">Learn more <Icon name="external" size={12} /></a>}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {audit.notes.length > 0 && (
        <section aria-label="Notes" className="alert alert-note">
          <Icon name="info" />
          <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 4 }}>{audit.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </section>
      )}

      <dialog ref={scoringDialog} aria-labelledby="scoring-title" onClick={(e) => e.target === e.currentTarget && scoringDialog.current?.close()}>
        <div className="panel-head">
          <h2 className="panel-title" id="scoring-title">How scores work</h2>
          <button className="btn btn-ghost btn-icon" aria-label="Close" onClick={() => scoringDialog.current?.close()}><Icon name="x" /></button>
        </div>
        <div className="panel-body">
          <p style={{ marginTop: 0 }}>Every category starts at 100. Each finding (one rule on one page, regardless of how many elements it affects) deducts points by severity. Scores never go below 0.</p>
          <table><tbody>
            {SEVERITIES.map((s) => <tr key={s}><td>{SEVERITY_LABEL[s]}</td><td className="num">−{PENALTY[s]} points</td></tr>)}
          </tbody></table>
          <p>The health score is the weighted average of the category scores:</p>
          <table><tbody>
            {CATEGORIES.map((c) => <tr key={c}><td>{CATEGORY_LABELS[c]}</td><td className="num">{WEIGHTS[c]}%</td></tr>)}
          </tbody></table>
          <p>For multi-page audits each page is scored separately and the site score is the average. 90–100 is good, 50–89 needs work, below 50 is poor. Performance findings come from Core Web Vitals thresholds: above “good” is a warning, above “poor” is critical.</p>
          <p className="muted" style={{ marginBottom: 0 }}>Automated accessibility checks catch only part of real accessibility barriers, so a high score is not proof of WCAG compliance.</p>
        </div>
      </dialog>
    </div>
  );
}
