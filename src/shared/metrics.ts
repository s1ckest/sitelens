// Performance thresholds (Core Web Vitals "good" / "poor" boundaries) and formatting, shared by engine and UI.

/** Web Vitals thresholds: [good, poor]. Values at or below "good" pass; above "poor" are critical. */
export const PERF_THRESHOLDS = {
  lcp: [2500, 4000],
  fcp: [1800, 3000],
  cls: [0.1, 0.25],
  tbt: [200, 600],
  ttfb: [800, 1800],
  transferBytes: [3_000_000, 6_000_000],
} as const;

export type Rating = 'good' | 'needs-improvement' | 'poor';
export function rate(metric: keyof typeof PERF_THRESHOLDS, value: number): Rating {
  const [good, poor] = PERF_THRESHOLDS[metric];
  return value <= good ? 'good' : value <= poor ? 'needs-improvement' : 'poor';
}

const fmtMs = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
export const formatMetric = (metric: keyof typeof PERF_THRESHOLDS, v: number) =>
  metric === 'cls' ? v.toFixed(3) : metric === 'transferBytes' ? fmtBytes(v) : fmtMs(v);
const fmtBytes = (v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(2)} MB` : `${(v / 1000).toFixed(v < 10_000 ? 1 : 0)} KB`);

export const METRIC_INFO: Record<keyof typeof PERF_THRESHOLDS, { label: string; short: string; help: string }> = {
  lcp: { label: 'Largest Contentful Paint', short: 'LCP', help: 'When the largest image or text block finished rendering. The best single measure of perceived load speed.' },
  fcp: { label: 'First Contentful Paint', short: 'FCP', help: 'When the first text or image appeared on screen.' },
  cls: { label: 'Cumulative Layout Shift', short: 'CLS', help: 'How much visible content moved around unexpectedly while loading. Unitless; lower is better.' },
  tbt: { label: 'Total Blocking Time', short: 'TBT', help: 'Total time after first paint when long JavaScript tasks blocked the page from responding to input.' },
  ttfb: { label: 'Time to First Byte', short: 'TTFB', help: 'How long the server took to start sending the page, including redirects, DNS and connection setup.' },
  transferBytes: { label: 'Page weight', short: 'Weight', help: 'Total bytes transferred over the network for this page load, including headers.' },
};
