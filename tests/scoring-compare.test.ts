import { describe, expect, it } from 'vitest';
import { grade, PENALTY, scorePage, scoreSite, WEIGHTS } from '../src/shared/scoring.ts';
import { compareAudits } from '../src/shared/compare.ts';
import type { Audit, Issue, PerfMetrics } from '../src/shared/types.ts';

const issue = (id: string, category: Issue['category'], severity: Issue['severity'], pageUrl = 'https://a.test/'): Issue =>
  ({ id, category, severity, title: id, description: '', why: '', fix: '', pageUrl, source: 'sitelens' });

describe('scoring', () => {
  it('weights sum to 100', () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it('scores a clean page 100', () => {
    expect(scorePage([]).overall).toBe(100);
  });
  it('deducts per issue and floors at zero', () => {
    const { scores, overall } = scorePage([
      issue('a', 'seo', 'critical'), issue('b', 'seo', 'warning'), issue('c', 'seo', 'info'),
      ...Array.from({ length: 8 }, (_, i) => issue(`m${i}`, 'mobile', 'critical')),
    ]);
    expect(scores.seo).toBe(100 - PENALTY.critical - PENALTY.warning - PENALTY.info);
    expect(scores.mobile).toBe(0);
    expect(overall).toBe(Math.round((100 * 25 + 100 * 25 + scores.seo * 20 + 100 * 15 + 0) / 100));
  });
  it('averages pages for the site score', () => {
    const a = scorePage([]).scores;
    const b = { ...a, performance: 50 };
    expect(scoreSite([{ scores: a }, { scores: b }]).categories.performance).toBe(75);
  });
  it('grades at documented boundaries', () => {
    expect([grade(90), grade(89), grade(50), grade(49)]).toEqual(['good', 'fair', 'fair', 'poor']);
  });
});

const metrics = (lcp: number): PerfMetrics => ({ ttfb: 100, fcp: 500, lcp, cls: 0, tbt: 0, domContentLoaded: 600, load: 800, requests: 10, transferBytes: 1000 });
function audit(issues: Issue[], overall: number, lcp: number, host = 'a.test'): Audit {
  const categories = { performance: overall, accessibility: overall, seo: overall, 'best-practices': overall, mobile: overall };
  return {
    id: 'x', url: `https://${host}/`, startedAt: '', finishedAt: '', durationMs: 0, options: { maxPages: 1 },
    pages: [{ url: `https://${host}/`, finalUrl: `https://${host}/`, status: 200, title: null, metrics: metrics(lcp), scores: categories, overall, accessibility: { violations: 0, passes: 0, incomplete: 0 } }],
    issues, scores: { overall, categories }, linksChecked: 0, engine: { playwright: '', axe: '', userAgent: '' }, notes: [],
  };
}

describe('compareAudits', () => {
  it('reports score deltas, metric deltas and issue changes', () => {
    const before = audit([issue('title-missing', 'seo', 'critical'), issue('perf-lcp', 'performance', 'warning')], 60, 3000);
    const after = audit([issue('perf-lcp', 'performance', 'warning'), issue('hsts-missing', 'best-practices', 'info')], 80, 2000);
    const c = compareAudits(before, after);
    expect(c.overall).toEqual({ before: 60, after: 80, delta: 20 });
    expect(c.categories.seo.delta).toBe(20);
    expect(c.metrics.lcp).toEqual({ before: 3000, after: 2000, delta: -1000 });
    expect(c.fixed.map((i) => i.id)).toEqual(['title-missing']);
    expect(c.added.map((i) => i.id)).toEqual(['hsts-missing']);
    expect(c.remaining.map((i) => i.id)).toEqual(['perf-lcp']);
  });
  it('matches issues by path across hosts', () => {
    const c = compareAudits(audit([issue('x', 'seo', 'info', 'https://a.test/p')], 50, 1), audit([issue('x', 'seo', 'info', 'https://b.test/p')], 50, 1, 'b.test'));
    expect(c.remaining).toHaveLength(1);
  });
});
