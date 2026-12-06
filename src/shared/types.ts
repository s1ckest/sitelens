// Types shared by the audit engine, the server and the web UI.

export type Severity = 'critical' | 'warning' | 'info';
export type Category = 'performance' | 'accessibility' | 'seo' | 'best-practices' | 'mobile';

export const CATEGORIES: Category[] = ['performance', 'accessibility', 'seo', 'best-practices', 'mobile'];
export const SEVERITIES: Severity[] = ['critical', 'warning', 'info'];

export const CATEGORY_LABELS: Record<Category, string> = {
  performance: 'Performance',
  accessibility: 'Accessibility',
  seo: 'SEO & Metadata',
  'best-practices': 'Best Practices',
  mobile: 'Mobile',
};

export interface Issue {
  /** Stable rule id, e.g. "meta-description-missing" or "axe:color-contrast". */
  id: string;
  category: Category;
  severity: Severity;
  title: string;
  /** What was found, in plain language. */
  description: string;
  /** Why it matters. */
  why: string;
  /** How to fix it. */
  fix: string;
  pageUrl: string;
  source: 'sitelens' | 'axe';
  /** Affected elements, URLs or values (capped). */
  items?: string[];
  /** Total number of affected items (may exceed items.length). */
  count?: number;
  helpUrl?: string;
}

/** Lab measurements from one page load in headless Chromium. null = not measured. */
export interface PerfMetrics {
  ttfb: number | null;
  fcp: number | null;
  lcp: number | null;
  cls: number | null;
  tbt: number | null;
  domContentLoaded: number | null;
  load: number | null;
  requests: number;
  transferBytes: number;
}

export type CategoryScores = Record<Category, number>;

export interface AccessibilitySummary {
  violations: number;
  passes: number;
  incomplete: number;
}

export interface PageResult {
  url: string;
  finalUrl: string;
  status: number | null;
  title: string | null;
  metrics: PerfMetrics;
  scores: CategoryScores;
  overall: number;
  accessibility: AccessibilitySummary;
}

export interface Audit {
  id: string;
  url: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  options: { maxPages: number };
  pages: PageResult[];
  issues: Issue[];
  scores: { overall: number; categories: CategoryScores };
  linksChecked: number;
  engine: { playwright: string; axe: string; userAgent: string };
  notes: string[];
}

export interface AuditSummary {
  id: string;
  url: string;
  startedAt: string;
  pages: number;
  overall: number;
  categories: CategoryScores;
  counts: Record<Severity, number>;
}

export interface ProgressEvent {
  stage: 'validate' | 'browser' | 'page' | 'links' | 'score';
  message: string;
  /** 0–100 */
  percent: number;
}

export type StreamMessage =
  | { type: 'progress'; event: ProgressEvent }
  | { type: 'done'; audit: Audit }
  | { type: 'error'; message: string };

export function summarize(a: Audit): AuditSummary {
  const counts: Record<Severity, number> = { critical: 0, warning: 0, info: 0 };
  for (const i of a.issues) counts[i.severity]++;
  return {
    id: a.id,
    url: a.url,
    startedAt: a.startedAt,
    pages: a.pages.length,
    overall: a.scores.overall,
    categories: a.scores.categories,
    counts,
  };
}
