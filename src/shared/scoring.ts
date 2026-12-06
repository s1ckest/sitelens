// Health score logic. Documented in docs/SCORING.md and shown in the UI; keep them in sync.
import { CATEGORIES, type Category, type CategoryScores, type Issue, type PageResult, type Severity } from './types.ts';

/** Points deducted from a category's 100 per issue (one issue = one rule on one page, not per element). */
export const PENALTY: Record<Severity, number> = { critical: 20, warning: 8, info: 0 };

/** Weights for the overall score. Sum = 100. */
export const WEIGHTS: Record<Category, number> = {
  performance: 25,
  accessibility: 25,
  seo: 20,
  'best-practices': 15,
  mobile: 15,
};

export function scorePage(issues: Issue[]): { scores: CategoryScores; overall: number } {
  const scores = Object.fromEntries(CATEGORIES.map((c) => [c, 100])) as CategoryScores;
  for (const i of issues) scores[i.category] = Math.max(0, scores[i.category] - PENALTY[i.severity]);
  return { scores, overall: weighted(scores) };
}

export function weighted(scores: CategoryScores): number {
  let total = 0;
  for (const c of CATEGORIES) total += scores[c] * WEIGHTS[c];
  return Math.round(total / 100);
}

/** Site scores are the average of the page scores. */
export function scoreSite(pages: Pick<PageResult, 'scores'>[]): { overall: number; categories: CategoryScores } {
  const categories = Object.fromEntries(
    CATEGORIES.map((c) => [c, pages.length ? Math.round(pages.reduce((s, p) => s + p.scores[c], 0) / pages.length) : 0]),
  ) as CategoryScores;
  return { overall: weighted(categories), categories };
}

export type Grade = 'good' | 'fair' | 'poor';
export const grade = (score: number): Grade => (score >= 90 ? 'good' : score >= 50 ? 'fair' : 'poor');
