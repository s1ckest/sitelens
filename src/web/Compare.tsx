import { useEffect, useState } from 'react';
import { CATEGORIES, CATEGORY_LABELS, type Audit, type AuditSummary, type Issue } from '../shared/types.ts';
import { compareAudits, COMPARED_METRICS, type MetricKey } from '../shared/compare.ts';
import { grade } from '../shared/scoring.ts';
import { formatMetric, METRIC_INFO } from '../shared/metrics.ts';
import { api } from './api.ts';
import { Delta, formatDate, hostOf, Icon, pathOf, ScoreRing, SeverityBadge } from './ui.tsx';

const fmt = (k: MetricKey, v: number) => (k === 'requests' ? String(Math.round(v)) : formatMetric(k, v));
const label = (k: MetricKey) => (k === 'requests' ? 'Requests' : METRIC_INFO[k].label);
const optionLabel = (s: AuditSummary) => `${hostOf(s.url)} · ${formatDate(s.startedAt)} · ${s.overall}`;

export function Compare({ history, before, after, onSelect }: {
  history: AuditSummary[];
  before?: string;
  after?: string;
  onSelect: (before: string, after: string) => void;
}) {
  const [audits, setAudits] = useState<[Audit, Audit] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'fixed' | 'added' | 'remaining'>('fixed');

  useEffect(() => {
    if (!before || !after) return;
    let live = true;
    setAudits(null);
    setError(null);
    Promise.all([api.get(before), api.get(after)])
      .then((pair) => live && setAudits(pair))
      .catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [before, after]);

  if (history.length < 2)
    return (
      <div className="welcome">
        <h1>Compare audits</h1>
        <p className="muted">Run at least two audits to compare them. Audit a site, make changes, then audit it again to see what improved.</p>
      </div>
    );

  const cmp = audits && compareAudits(audits[0], audits[1]);
  const lists: Record<typeof tab, Issue[]> = cmp ? { fixed: cmp.fixed, added: cmp.added, remaining: cmp.remaining } : { fixed: [], added: [], remaining: [] };

  return (
    <div className="stack">
      <header>
        <h1 className="report-title">Compare audits</h1>
        <p className="report-url" style={{ margin: 0 }}>See how scores, measurements and issues changed between two audits.</p>
      </header>
      <div className="panel panel-body compare-pick">
        <label>Before
          <select className="select" value={before ?? ''} onChange={(e) => onSelect(e.target.value, after ?? '')}>
            <option value="" disabled>Choose an audit</option>
            {history.map((s) => <option key={s.id} value={s.id}>{optionLabel(s)}</option>)}
          </select>
        </label>
        <button className="btn btn-ghost btn-icon" aria-label="Swap before and after" title="Swap" disabled={!before || !after}
          onClick={() => before && after && onSelect(after, before)} style={{ marginBottom: 6 }}>
          <Icon name="compare" />
        </button>
        <label>After
          <select className="select" value={after ?? ''} onChange={(e) => onSelect(before ?? '', e.target.value)}>
            <option value="" disabled>Choose an audit</option>
            {history.map((s) => <option key={s.id} value={s.id}>{optionLabel(s)}</option>)}
          </select>
        </label>
      </div>

      {error && <div className="alert alert-error" role="alert"><Icon name="critical" />{error}</div>}
      {before && after && !cmp && !error && <div className="muted" role="status"><Icon name="spinner" className="spin" /> Loading audits…</div>}
      {before === after && before && <div className="alert alert-note"><Icon name="info" />You selected the same audit twice.</div>}
      {audits && hostOf(audits[0].url) !== hostOf(audits[1].url) && (
        <div className="alert alert-note"><Icon name="info" />These audits are for different sites ({hostOf(audits[0].url)} and {hostOf(audits[1].url)}). Issues are matched by page path.</div>
      )}

      {cmp && audits && (
        <>
          <section className="panel overview" aria-label="Score changes">
            <div className="overview-score">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <ScoreRing score={cmp.overall.before} size={72} />
                <Icon name="chevron" />
                <ScoreRing score={cmp.overall.after} size={96} />
              </div>
              <div className="ring-label">Health score <Delta value={cmp.overall.delta} /></div>
            </div>
            <div className="overview-cats">
              <div className="legend"><span><i className="bar-before" />Before</span><span><i style={{ background: 'var(--accent)' }} />After</span></div>
              {CATEGORIES.map((c) => {
                const d = cmp.categories[c];
                return (
                  <div className="cmp-row" key={c}>
                    <span>{CATEGORY_LABELS[c]}</span>
                    <div className="pair" aria-label={`${CATEGORY_LABELS[c]}: ${d.before} before, ${d.after} after`}>
                      <div className="bar"><div className="bar-before" style={{ width: `${d.before}%` }} /></div>
                      <div className="bar"><div className={`bg-${grade(d.after)}`} style={{ width: `${d.after}%` }} /></div>
                    </div>
                    <span className="num" style={{ textAlign: 'right' }}>{d.before} → {d.after} <Delta value={d.delta} /></span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="panel" aria-labelledby="cmp-metrics">
            <div className="panel-head"><h2 className="panel-title" id="cmp-metrics">Performance (entry page)</h2>
              <span className="subtle" style={{ fontSize: 12 }}>Single lab runs vary; treat small changes with caution</span></div>
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Metric</th><th className="r">Before</th><th className="r">After</th><th className="r">Change</th></tr></thead>
              <tbody>
                {COMPARED_METRICS.map((k) => {
                  const m = cmp.metrics[k];
                  return (
                    <tr key={k}>
                      <td>{label(k)}</td>
                      <td className="r num">{m.before == null ? '—' : fmt(k, m.before)}</td>
                      <td className="r num">{m.after == null ? '—' : fmt(k, m.after)}</td>
                      <td className="r"><Delta value={m.delta} higherIsBetter={false} format={(v) => fmt(k, v)} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          </section>

          <section className="panel" aria-labelledby="cmp-issues">
            <div className="panel-head">
              <h2 className="panel-title" id="cmp-issues">Issues</h2>
              <div className="segmented" role="group" aria-label="Issue changes">
                <button aria-pressed={tab === 'fixed'} onClick={() => setTab('fixed')}>Resolved <span className="subtle num">{cmp.fixed.length}</span></button>
                <button aria-pressed={tab === 'added'} onClick={() => setTab('added')}>New <span className="subtle num">{cmp.added.length}</span></button>
                <button aria-pressed={tab === 'remaining'} onClick={() => setTab('remaining')}>Still open <span className="subtle num">{cmp.remaining.length}</span></button>
              </div>
            </div>
            {lists[tab].length === 0 ? (
              <div className="empty">{{ fixed: 'No issues were resolved between these audits.', added: 'No new issues appeared.', remaining: 'No issues carried over.' }[tab]}</div>
            ) : (
              <ul className="issues">
                {lists[tab].map((i) => (
                  <li className="issue" key={`${i.id}|${i.pageUrl}`}>
                    <div className="issue-row" style={{ cursor: 'default' }}>
                      <SeverityBadge severity={i.severity} />
                      <span className="title">{i.title}<small>{i.description}</small></span>
                      {(audits[0].pages.length > 1 || audits[1].pages.length > 1) && <span className="tag">{pathOf(i.pageUrl)}</span>}
                      <span className="tag">{CATEGORY_LABELS[i.category]}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
