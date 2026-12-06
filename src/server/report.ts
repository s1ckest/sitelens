import { chromium } from 'playwright';
import { CATEGORIES, CATEGORY_LABELS, SEVERITIES, type Audit, type PerfMetrics } from '../shared/types.ts';
import { grade, PENALTY, WEIGHTS } from '../shared/scoring.ts';
import { formatMetric, rate } from '../shared/metrics.ts';

// Audit content comes from third-party pages, so everything is escaped before it reaches HTML.
const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const COLORS = { good: '#1a7f4b', fair: '#a15c00', poor: '#c4302b' };
const SEV_COLORS = { critical: '#c4302b', warning: '#a15c00', info: '#3260b8' };

const METRICS: [keyof PerfMetrics & ('lcp' | 'fcp' | 'cls' | 'tbt' | 'ttfb' | 'transferBytes'), string][] = [
  ['lcp', 'LCP'], ['fcp', 'FCP'], ['cls', 'CLS'], ['tbt', 'TBT'], ['ttfb', 'TTFB'], ['transferBytes', 'Weight'],
];

export function renderReportHtml(a: Audit): string {
  const score = (s: number) => `<span class="score" style="color:${COLORS[grade(s)]}">${s}</span>`;
  const metricCell = (m: PerfMetrics, k: (typeof METRICS)[number][0]) => {
    const v = m[k];
    if (v == null) return '<td class="muted">n/a</td>';
    const r = rate(k, v);
    return `<td style="color:${r === 'good' ? COLORS.good : r === 'poor' ? COLORS.poor : COLORS.fair}">${esc(formatMetric(k, v))}</td>`;
  };
  const issues = [...a.issues].sort((x, y) => SEVERITIES.indexOf(x.severity) - SEVERITIES.indexOf(y.severity));
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, a.issues.filter((i) => i.severity === s).length]));

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SiteLens report</title><style>
  @page { margin: 16mm 14mm; }
  body { font: 10.5pt/1.5 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #18181b; margin: 0; }
  h1 { font-size: 18pt; margin: 0 0 2pt; letter-spacing: -0.01em; } h2 { font-size: 12.5pt; margin: 18pt 0 6pt; border-bottom: 1px solid #e4e4e7; padding-bottom: 3pt; }
  h3 { font-size: 10.5pt; margin: 0 0 2pt; } .muted { color: #71717a; } .small { font-size: 8.5pt; }
  table { border-collapse: collapse; width: 100%; } th, td { text-align: left; padding: 4pt 6pt; border-bottom: 1px solid #f0f0f2; vertical-align: top; }
  th { font-weight: 600; color: #52525b; font-size: 9pt; } .score { font-weight: 700; font-variant-numeric: tabular-nums; }
  .overall { display: flex; gap: 18pt; align-items: baseline; margin-top: 10pt; } .overall .score { font-size: 32pt; }
  .issue { border: 1px solid #e4e4e7; border-radius: 6pt; padding: 8pt 10pt; margin: 0 0 6pt; break-inside: avoid; }
  .sev { font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
  .label { font-weight: 600; } ul { margin: 2pt 0 0; padding-left: 14pt; } li { word-break: break-all; font-size: 8.5pt; color: #3f3f46; }
  a { color: #3b3bc4; }
  </style></head><body>
  <h1>SiteLens audit report</h1>
  <div class="muted">${esc(a.url)}</div>
  <div class="small muted">Audited ${esc(new Date(a.startedAt).toUTCString())} · ${a.pages.length} page${a.pages.length > 1 ? 's' : ''} · ${a.linksChecked} links checked · ${(a.durationMs / 1000).toFixed(1)} s</div>
  <div class="overall">${score(a.scores.overall)}<div><div class="label">Overall health score</div>
  <div class="small muted">${counts.critical} critical · ${counts.warning} warnings · ${counts.info} informational</div></div></div>

  <h2>Category scores</h2>
  <table><tr>${CATEGORIES.map((c) => `<th>${esc(CATEGORY_LABELS[c])} <span class="muted">(${WEIGHTS[c]}%)</span></th>`).join('')}</tr>
  <tr>${CATEGORIES.map((c) => `<td>${score(a.scores.categories[c])}</td>`).join('')}</tr></table>

  <h2>Performance measurements</h2>
  <table><tr><th>Page</th>${METRICS.map(([, l]) => `<th>${l}</th>`).join('')}<th>Requests</th></tr>
  ${a.pages.map((p) => `<tr><td class="small">${esc(p.url)}</td>${METRICS.map(([k]) => metricCell(p.metrics, k)).join('')}<td>${p.metrics.requests}</td></tr>`).join('')}</table>
  <p class="small muted">Lab measurements from one cold load in headless Chromium. LCP = Largest Contentful Paint, FCP = First Contentful Paint, CLS = Cumulative Layout Shift, TBT = Total Blocking Time, TTFB = Time to First Byte.</p>

  ${a.pages.length > 1 ? `<h2>Pages</h2><table><tr><th>Page</th><th>Status</th><th>Score</th><th>Issues</th></tr>
  ${a.pages.map((p) => `<tr><td class="small">${esc(p.url)}</td><td>${p.status ?? '–'}</td><td>${score(p.overall)}</td><td>${a.issues.filter((i) => i.pageUrl === p.url).length}</td></tr>`).join('')}</table>` : ''}

  <h2>Findings (${a.issues.length})</h2>
  ${issues.length ? issues.map((i) => `<div class="issue">
    <div class="sev" style="color:${SEV_COLORS[i.severity]}">${i.severity} · ${esc(CATEGORY_LABELS[i.category])}${i.source === 'axe' ? ' · axe-core' : ''}</div>
    <h3>${esc(i.title)}</h3>
    ${a.pages.length > 1 ? `<div class="small muted">${esc(i.pageUrl)}</div>` : ''}
    <div>${esc(i.description)}</div>
    <div><span class="label">Why it matters:</span> ${esc(i.why)}</div>
    <div><span class="label">How to fix:</span> ${esc(i.fix)}</div>
    ${i.items?.length ? `<ul>${i.items.slice(0, 10).map((x) => `<li>${esc(x)}</li>`).join('')}${(i.count ?? 0) > 10 ? `<li>…and ${(i.count ?? 0) - 10} more</li>` : ''}</ul>` : ''}
    ${i.helpUrl ? `<div class="small"><a href="${esc(i.helpUrl)}">${esc(i.helpUrl)}</a></div>` : ''}
  </div>`).join('') : '<p>No issues were found.</p>'}

  <h2>Notes and method</h2>
  <ul style="padding-left:14pt">${a.notes.map((n) => `<li style="word-break:normal;font-size:9pt">${esc(n)}</li>`).join('')}
  <li style="word-break:normal;font-size:9pt">Scoring: each category starts at 100. Every finding deducts ${PENALTY.critical} points (critical), ${PENALTY.warning} (warning) or ${PENALTY.info} (informational), with a minimum of 0. The overall score is the weighted average of the categories; multi-page audits average the page scores.</li></ul>
  <p class="small muted">Generated by SiteLens · Playwright ${esc(a.engine.playwright)} · axe-core ${esc(a.engine.axe)}</p>
  </body></html>`;
}

export async function renderPdf(a: Audit): Promise<Buffer> {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route('**/*', (r) => r.abort()); // the report is self-contained; never fetch anything
    const page = await context.newPage();
    await page.setContent(renderReportHtml(a), { waitUntil: 'load' });
    return await page.pdf({ format: 'A4', printBackground: true });
  } finally {
    await browser.close();
  }
}
