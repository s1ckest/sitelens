import { describe, expect, it } from 'vitest';
import { analyzeMobile, analyzePerformance, analyzeSecurity, analyzeSeo, parseRobots, type PageData } from '../src/engine/analyze.ts';
import { formatAxeFix } from '../src/engine/audit.ts';
import type { PerfMetrics } from '../src/shared/types.ts';

const URL_ = 'https://example.com/page';
const good: PageData = {
  titles: ['Example Studio – Pricing'],
  metaDescription: 'Simple, transparent pricing for teams of every size. Start free and upgrade when you need more.',
  robots: null,
  canonicals: ['https://example.com/page'],
  og: { 'og:title': 'Pricing', 'og:description': 'Plans', 'og:image': 'https://example.com/og.png', 'og:url': 'https://example.com/page', 'og:type': 'website' },
  twitterCard: 'summary_large_image',
  charset: true,
  favicon: true,
  viewport: 'width=device-width, initial-scale=1',
  headings: [{ level: 1, text: 'Pricing' }, { level: 2, text: 'Plans' }, { level: 3, text: 'Team' }, { level: 2, text: 'FAQ' }],
  imagesMissingAlt: [],
  links: [],
};
const ids = (issues: { id: string }[]) => issues.map((i) => i.id).sort();

describe('analyzeSeo', () => {
  it('finds nothing on a well-formed page', () => {
    expect(analyzeSeo(good, URL_)).toEqual([]);
  });

  it('flags missing title, description and h1', () => {
    const issues = analyzeSeo({ ...good, titles: [], metaDescription: null, headings: [] }, URL_);
    expect(ids(issues)).toEqual(['h1-missing', 'meta-description-missing', 'title-missing']);
    expect(issues.find((i) => i.id === 'title-missing')!.severity).toBe('critical');
  });

  it('checks title and description length', () => {
    const issues = analyzeSeo({ ...good, titles: ['x'.repeat(70)], metaDescription: 'Too short' }, URL_);
    expect(ids(issues)).toEqual(['meta-description-length', 'title-length']);
  });

  it('detects skipped, empty and duplicate headings', () => {
    const issues = analyzeSeo({ ...good, headings: [{ level: 1, text: 'A' }, { level: 3, text: 'B' }, { level: 1, text: '' }, { level: 4, text: 'C' }] }, URL_);
    expect(ids(issues)).toEqual(['h1-multiple', 'heading-empty', 'heading-skip']);
    expect(issues.find((i) => i.id === 'heading-skip')!.items).toEqual(['h1 → h3: "B"', 'h1 → h4: "C"']);
  });

  it('validates canonical URLs', () => {
    expect(ids(analyzeSeo({ ...good, canonicals: [] }, URL_))).toEqual(['canonical-missing']);
    expect(ids(analyzeSeo({ ...good, canonicals: ['/a', '/b'] }, URL_))).toEqual(['canonical-multiple']);
    expect(ids(analyzeSeo({ ...good, canonicals: ['https://other.com/page'] }, URL_))).toEqual(['canonical-invalid']);
    expect(ids(analyzeSeo({ ...good, canonicals: ['javascript:void(0)'] }, URL_))).toEqual(['canonical-invalid']);
    expect(analyzeSeo({ ...good, canonicals: ['/page'] }, URL_)).toEqual([]); // relative resolves to same host
    expect(analyzeSeo({ ...good, canonicals: ['https://www.example.com/page'] }, URL_)).toEqual([]); // www is the same site
  });

  it('grades Open Graph completeness', () => {
    const missingRequired = analyzeSeo({ ...good, og: { 'og:title': 'x' } }, URL_).find((i) => i.id === 'og-incomplete')!;
    expect(missingRequired.severity).toBe('warning');
    expect(missingRequired.description).toContain('og:description, og:image');
    const missingRecommended = analyzeSeo({ ...good, og: { 'og:title': 'x', 'og:description': 'y', 'og:image': 'z' } }, URL_).find((i) => i.id === 'og-incomplete')!;
    expect(missingRecommended.severity).toBe('info');
  });

  it('flags noindex, missing charset, favicon, twitter card and alt text', () => {
    const issues = analyzeSeo({ ...good, robots: 'noindex, nofollow', charset: false, favicon: false, twitterCard: null, imagesMissingAlt: ['/a.png', '/b.png'] }, URL_);
    expect(ids(issues)).toEqual(['charset-missing', 'favicon-missing', 'image-alt-missing', 'noindex', 'twitter-card-missing']);
    expect(issues.find((i) => i.id === 'image-alt-missing')).toMatchObject({ category: 'accessibility', severity: 'critical', count: 2 });
  });
});

describe('analyzePerformance', () => {
  const base: PerfMetrics = { ttfb: 100, fcp: 900, lcp: 1500, cls: 0.01, tbt: 50, domContentLoaded: 800, load: 1200, requests: 20, transferBytes: 500_000 };
  it('passes fast pages and ignores unmeasured metrics', () => {
    expect(analyzePerformance(base, URL_)).toEqual([]);
    expect(analyzePerformance({ ...base, lcp: null, cls: null }, URL_)).toEqual([]);
  });
  it('maps thresholds to severities', () => {
    const issues = analyzePerformance({ ...base, lcp: 3000, cls: 0.3, tbt: 601, ttfb: 800, transferBytes: 7_000_000 }, URL_);
    expect(Object.fromEntries(issues.map((i) => [i.id, i.severity]))).toEqual({
      'perf-lcp': 'warning', 'perf-cls': 'critical', 'perf-tbt': 'critical', 'perf-weight': 'critical',
    }); // ttfb exactly at the "good" boundary passes
    expect(issues[0].description).toBe('Largest Contentful Paint was 3.00 s (good is 2.50 s or less).');
  });
});

describe('analyzeMobile', () => {
  it('flags a missing viewport without double-reporting overflow', () => {
    expect(ids(analyzeMobile({ viewport: null, scrollWidth: 980, viewportWidth: 412, overflowing: [] }, URL_))).toEqual(['viewport-missing']);
    expect(ids(analyzeMobile({ viewport: 'initial-scale=1', scrollWidth: 412, viewportWidth: 412, overflowing: [] }, URL_))).toEqual(['viewport-missing']);
  });
  it('flags horizontal overflow', () => {
    const [i] = analyzeMobile({ viewport: 'width=device-width', scrollWidth: 1200, viewportWidth: 412, overflowing: ['div.wide'] }, URL_);
    expect(i).toMatchObject({ id: 'horizontal-overflow', items: ['div.wide'] });
    expect(analyzeMobile({ viewport: 'width=device-width', scrollWidth: 413, viewportWidth: 412, overflowing: [] }, URL_)).toEqual([]);
  });
});

describe('analyzeSecurity', () => {
  it('reports plain http as critical and stops there', () => {
    expect(ids(analyzeSecurity({ finalUrl: 'http://example.com/', httpRedirectsToHttps: null, hsts: false, insecureRequests: [] }, URL_))).toEqual(['https-missing']);
  });
  it('checks redirect, HSTS and mixed content on https pages', () => {
    expect(analyzeSecurity({ finalUrl: URL_, httpRedirectsToHttps: true, hsts: true, insecureRequests: [] }, URL_)).toEqual([]);
    expect(ids(analyzeSecurity({ finalUrl: URL_, httpRedirectsToHttps: false, hsts: false, insecureRequests: ['http://cdn/x.js'] }, URL_)))
      .toEqual(['hsts-missing', 'https-no-redirect', 'mixed-content']);
  });
});

describe('parseRobots', () => {
  const allows = parseRobots(`
    User-agent: Googlebot
    Disallow: /

    User-agent: *
    Disallow: /admin
    Disallow: /private/
    Allow: /private/public
    # comment
  `);
  it('applies the * group with longest-match precedence', () => {
    expect(allows('/')).toBe(true);
    expect(allows('/admin/settings')).toBe(false);
    expect(allows('/private/x')).toBe(false);
    expect(allows('/private/public/page')).toBe(true);
  });
  it('allows everything for empty files', () => {
    expect(parseRobots('')('/anything')).toBe(true);
  });
});

describe('formatAxeFix', () => {
  it('flattens axe failure summaries', () => {
    expect(formatAxeFix('Fix any of the following:\n  Element has no text\n  aria-label attribute does not exist'))
      .toBe('Fix any of the following: element has no text; aria-label attribute does not exist.');
    expect(formatAxeFix(undefined)).toBe('Follow the linked guidance.');
  });
});
