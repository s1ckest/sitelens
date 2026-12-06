// Pure analysis functions: extracted page data in, issues out. No browser or network here,
// so every rule is unit-testable.
import type { Issue, PerfMetrics } from '../shared/types.ts';
import { makeIssue } from './rules.ts';
import { formatMetric, PERF_THRESHOLDS, rate } from '../shared/metrics.ts';

export interface PageData {
  titles: string[];
  metaDescription: string | null;
  robots: string | null;
  canonicals: string[];
  og: Record<string, string>;
  twitterCard: string | null;
  charset: boolean;
  favicon: boolean;
  viewport: string | null;
  headings: { level: number; text: string }[];
  imagesMissingAlt: string[];
  links: { href: string; text: string }[];
}

export function analyzeSeo(d: PageData, pageUrl: string): Issue[] {
  const out: Issue[] = [];
  const title = d.titles[0]?.trim() ?? '';
  if (!title) out.push(makeIssue('title-missing', 'critical', pageUrl, 'The page has no <title>, or it is empty.'));
  else if (title.length < 10 || title.length > 60)
    out.push(makeIssue('title-length', 'warning', pageUrl, `The title is ${title.length} characters long (recommended 10–60).`, [title]));
  if (d.titles.length > 1) out.push(makeIssue('title-multiple', 'warning', pageUrl, `Found ${d.titles.length} <title> elements.`, d.titles));

  const desc = d.metaDescription?.trim() ?? '';
  if (!desc) out.push(makeIssue('meta-description-missing', 'warning', pageUrl, 'No meta description was found.'));
  else if (desc.length < 50 || desc.length > 160)
    out.push(makeIssue('meta-description-length', 'info', pageUrl, `The meta description is ${desc.length} characters long (recommended 50–160).`, [desc]));

  if (d.robots && /noindex/i.test(d.robots))
    out.push(makeIssue('noindex', 'warning', pageUrl, `Robots directive: "${d.robots}".`));

  const h1s = d.headings.filter((h) => h.level === 1);
  if (!h1s.length) out.push(makeIssue('h1-missing', 'warning', pageUrl, 'No <h1> element was found.'));
  else if (h1s.length > 1) out.push(makeIssue('h1-multiple', 'info', pageUrl, `Found ${h1s.length} h1 elements.`, h1s.map((h) => h.text || '(empty)')));

  const skips: string[] = [];
  let prev = 0;
  for (const h of d.headings) {
    if (prev && h.level > prev + 1) skips.push(`h${prev} → h${h.level}: "${h.text || '(empty)'}"`);
    prev = h.level;
  }
  if (skips.length) out.push(makeIssue('heading-skip', 'warning', pageUrl, `${skips.length} heading level jump${skips.length > 1 ? 's' : ''} found.`, skips));
  const empty = d.headings.filter((h) => !h.text.trim());
  if (empty.length) out.push(makeIssue('heading-empty', 'warning', pageUrl, `${empty.length} heading${empty.length > 1 ? 's are' : ' is'} empty.`, empty.map((h) => `<h${h.level}>`)));

  if (!d.canonicals.length) out.push(makeIssue('canonical-missing', 'info', pageUrl, 'No <link rel="canonical"> was found.'));
  else if (d.canonicals.length > 1) out.push(makeIssue('canonical-multiple', 'warning', pageUrl, `Found ${d.canonicals.length} canonical links.`, d.canonicals));
  else {
    const c = d.canonicals[0];
    let parsed: URL | null = null;
    try { parsed = new URL(c, pageUrl); } catch { /* invalid */ }
    if (!parsed || !/^https?:$/.test(parsed.protocol))
      out.push(makeIssue('canonical-invalid', 'warning', pageUrl, 'The canonical URL is not a valid http(s) address.', [c]));
    else if (parsed.hostname.replace(/^www\./, '') !== new URL(pageUrl).hostname.replace(/^www\./, ''))
      out.push(makeIssue('canonical-invalid', 'warning', pageUrl, `The canonical URL points to a different host (${parsed.hostname}).`, [c]));
  }

  const required = ['og:title', 'og:description', 'og:image'].filter((k) => !d.og[k]?.trim());
  const recommended = ['og:url', 'og:type'].filter((k) => !d.og[k]?.trim());
  if (required.length || recommended.length)
    out.push(makeIssue('og-incomplete', required.length ? 'warning' : 'info', pageUrl,
      required.length ? `Missing required Open Graph tags: ${required.join(', ')}.` : `Missing recommended Open Graph tags: ${recommended.join(', ')}.`,
      [...required, ...recommended].map((k) => `${k} (${required.includes(k) ? 'required' : 'recommended'})`)));
  if (!d.twitterCard) out.push(makeIssue('twitter-card-missing', 'info', pageUrl, 'No twitter:card meta tag was found.'));

  if (!d.charset) out.push(makeIssue('charset-missing', 'info', pageUrl, 'No <meta charset> declaration was found.'));
  if (!d.favicon) out.push(makeIssue('favicon-missing', 'info', pageUrl, 'No <link rel="icon"> was found.'));

  if (d.imagesMissingAlt.length)
    out.push(makeIssue('image-alt-missing', 'critical', pageUrl, `${d.imagesMissingAlt.length} image${d.imagesMissingAlt.length > 1 ? 's have' : ' has'} no alt attribute.`, d.imagesMissingAlt));
  return out;
}

export function analyzePerformance(m: PerfMetrics, pageUrl: string): Issue[] {
  const out: Issue[] = [];
  const checks = [
    ['lcp', 'perf-lcp', 'Largest Contentful Paint'],
    ['fcp', 'perf-fcp', 'First Contentful Paint'],
    ['cls', 'perf-cls', 'Cumulative Layout Shift'],
    ['tbt', 'perf-tbt', 'Total Blocking Time'],
    ['ttfb', 'perf-ttfb', 'Time to First Byte'],
    ['transferBytes', 'perf-weight', 'Transferred page weight'],
  ] as const;
  for (const [key, rule, label] of checks) {
    const v = m[key];
    if (v == null) continue;
    const r = rate(key, v);
    if (r === 'good') continue;
    const [good] = PERF_THRESHOLDS[key];
    out.push(makeIssue(rule, r === 'poor' ? 'critical' : 'warning', pageUrl,
      `${label} was ${formatMetric(key, v)} (good is ${formatMetric(key, good)} or less).`));
  }
  return out;
}

export interface MobileData {
  viewport: string | null;
  scrollWidth: number;
  viewportWidth: number;
  overflowing: string[];
}

export function analyzeMobile(d: MobileData, pageUrl: string): Issue[] {
  const out: Issue[] = [];
  if (!d.viewport || !/width\s*=\s*device-width/i.test(d.viewport)) {
    // Without a responsive viewport the page always renders at desktop width, so overflow is not measured separately.
    out.push(makeIssue('viewport-missing', 'critical', pageUrl,
      d.viewport ? `The viewport tag does not set width=device-width ("${d.viewport}").` : 'No <meta name="viewport"> tag was found.'));
    return out;
  }
  if (d.scrollWidth > d.viewportWidth + 1)
    out.push(makeIssue('horizontal-overflow', 'critical', pageUrl,
      `On a ${d.viewportWidth}px wide phone screen the page is ${d.scrollWidth}px wide.`, d.overflowing));
  return out;
}

export interface SecurityData {
  finalUrl: string;
  httpRedirectsToHttps: boolean | null; // null = not checked
  hsts: boolean;
  insecureRequests: string[];
}

export function analyzeSecurity(d: SecurityData, pageUrl: string): Issue[] {
  const out: Issue[] = [];
  if (new URL(d.finalUrl).protocol !== 'https:') {
    out.push(makeIssue('https-missing', 'critical', pageUrl, `The page was served from ${d.finalUrl}.`));
    return out;
  }
  if (d.httpRedirectsToHttps === false)
    out.push(makeIssue('https-no-redirect', 'warning', pageUrl, 'Requesting the http:// address did not redirect to https://.'));
  if (!d.hsts) out.push(makeIssue('hsts-missing', 'info', pageUrl, 'The response has no Strict-Transport-Security header.'));
  if (d.insecureRequests.length)
    out.push(makeIssue('mixed-content', 'warning', pageUrl, `${d.insecureRequests.length} resource${d.insecureRequests.length > 1 ? 's were' : ' was'} requested over http://.`, d.insecureRequests));
  return out;
}

/** Minimal robots.txt support: the "User-agent: *" group, longest matching Allow/Disallow wins.
 * shortcut: ignores * and $ wildcards and named user-agent groups; use a full parser if crawling grows beyond 10 pages. */
export function parseRobots(txt: string): (path: string) => boolean {
  const rules: { allow: boolean; path: string }[] = [];
  let inStar = false;
  let groupHasRules = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const [, key, value] = m;
    const k = key.toLowerCase();
    if (k === 'user-agent') {
      if (groupHasRules) { inStar = false; groupHasRules = false; }
      if (value.trim() === '*') inStar = true;
    } else if (k === 'allow' || k === 'disallow') {
      groupHasRules = true;
      if (inStar && value) rules.push({ allow: k === 'allow', path: value });
    }
  }
  return (path) => {
    let best: { allow: boolean; path: string } | null = null;
    for (const r of rules) if (path.startsWith(r.path) && (!best || r.path.length > best.path.length)) best = r;
    return best ? best.allow : true;
  };
}
