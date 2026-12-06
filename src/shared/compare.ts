import { CATEGORIES, type Audit, type Category, type Issue, type PerfMetrics } from './types.ts';

export type MetricKey = 'lcp' | 'fcp' | 'cls' | 'tbt' | 'ttfb' | 'transferBytes' | 'requests';
export const COMPARED_METRICS: MetricKey[] = ['lcp', 'fcp', 'cls', 'tbt', 'ttfb', 'transferBytes', 'requests'];

export interface Comparison {
  overall: { before: number; after: number; delta: number };
  categories: Record<Category, { before: number; after: number; delta: number }>;
  /** Entry page metrics. Lower is better for all of them. */
  metrics: Record<MetricKey, { before: number | null; after: number | null; delta: number | null }>;
  fixed: Issue[];
  added: Issue[];
  remaining: Issue[];
}

/** Issues match when the same rule fires on the same path (so a site audited at two times lines up). */
const key = (i: Issue) => {
  const u = new URL(i.pageUrl);
  return `${i.id}|${u.pathname}${u.search}`;
};

export function compareAudits(before: Audit, after: Audit): Comparison {
  const d = (b: number, a: number) => ({ before: b, after: a, delta: a - b });
  const bm: Partial<PerfMetrics> = before.pages[0]?.metrics ?? {};
  const am: Partial<PerfMetrics> = after.pages[0]?.metrics ?? {};
  const beforeKeys = new Set(before.issues.map(key));
  const afterKeys = new Set(after.issues.map(key));
  return {
    overall: d(before.scores.overall, after.scores.overall),
    categories: Object.fromEntries(CATEGORIES.map((c) => [c, d(before.scores.categories[c], after.scores.categories[c])])) as Comparison['categories'],
    metrics: Object.fromEntries(COMPARED_METRICS.map((k) => {
      const b = bm[k] ?? null, a = am[k] ?? null;
      return [k, { before: b, after: a, delta: a != null && b != null ? a - b : null }];
    })) as Comparison['metrics'],
    fixed: before.issues.filter((i) => !afterKeys.has(key(i))),
    added: after.issues.filter((i) => !beforeKeys.has(key(i))),
    remaining: after.issues.filter((i) => beforeKeys.has(key(i))),
  };
}
