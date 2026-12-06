import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { chromium, devices, type Browser, type BrowserContext, type BrowserContextOptions } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import type { Audit, Issue, PageResult, PerfMetrics, ProgressEvent, Severity } from '../shared/types.ts';
import { scorePage, scoreSite } from '../shared/scoring.ts';
import { analyzeMobile, analyzePerformance, analyzeSecurity, analyzeSeo, parseRobots, type MobileData, type PageData } from './analyze.ts';
import { makeIssue } from './rules.ts';
import { createHostGuard, normalizeUrl, safeFetch, UnsafeUrlError, type HostGuard, type Lookup } from './url-safety.ts';

export const MAX_PAGES = 10;
export const MAX_LINKS = 100;
const LINK_CONCURRENCY = 4;
const NAV_TIMEOUT = 30_000;
const PAGE_DELAY_MS = 500; // pause between crawled pages to keep the request rate polite
const UA_SUFFIX = ' SiteLens/0.1';

export class AuditError extends Error {}

export interface AuditOptions {
  maxPages?: number;
  allowPrivate?: boolean;
  signal?: AbortSignal;
  onProgress?: (e: ProgressEvent) => void;
  lookup?: Lookup;
}

interface Ctx {
  browser: Browser;
  guard: HostGuard;
  signal: AbortSignal;
}

const playwrightVersion = (() => {
  try { return createRequire(import.meta.url)('playwright/package.json').version as string; } catch { return 'unknown'; }
})();

/** Runs in the page before any page script: records LCP, CLS (session windows) and long tasks. */
function perfObserverScript() {
  const s = ((window as any).__sitelens = { lcp: null as number | null, cls: 0, longTasks: [] as [number, number][] });
  const observe = (type: string, cb: (e: any) => void) => {
    try { new PerformanceObserver((l) => l.getEntries().forEach(cb)).observe({ type, buffered: true }); } catch { /* unsupported */ }
  };
  observe('largest-contentful-paint', (e) => { s.lcp = e.startTime; });
  let win = 0, first = 0, last = 0;
  observe('layout-shift', (e) => {
    if (e.hadRecentInput) return;
    if (win && e.startTime - last < 1000 && e.startTime - first < 5000) { win += e.value; last = e.startTime; }
    else { win = e.value; first = last = e.startTime; }
    s.cls = Math.max(s.cls, win);
  });
  observe('longtask', (e) => { s.longTasks.push([e.startTime, e.duration]); });
}

async function guardedContext(ctx: Ctx, options: BrowserContextOptions) {
  const context = await ctx.browser.newContext({ ...options, serviceWorkers: 'block' });
  const state = { blocked: [] as string[], unsafeRedirect: null as string | null };
  // Every network request, including subresources and iframes, is checked against the host guard.
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    try {
      await ctx.guard.assertSafeUrl(url);
      await route.continue();
    } catch {
      state.blocked.push(url);
      await route.abort('blockedbyclient').catch(() => {});
    }
  });
  // Redirect hops are not routed by Playwright, so check them after the fact and discard the page if unsafe.
  context.on('request', (req) => {
    if (!req.redirectedFrom()) return;
    ctx.guard.assertSafeUrl(req.url()).catch(() => {
      state.unsafeRedirect = req.url();
      context.close().catch(() => {});
    });
  });
  return { context, state };
}

async function closeQuietly(c: BrowserContext) {
  await c.close().catch(() => {});
}

function wcagRefs(tags: string[]): string {
  const refs = tags.filter((t) => /^wcag\d{3,4}$/.test(t)).map((t) => `${t[4]}.${t[5]}.${t.slice(6)}`);
  return refs.length ? ` Related WCAG success criteria: ${refs.join(', ')}.` : '';
}

/** axe's failureSummary is "Fix any of the following:\n  check\n  check"; flatten it into one readable sentence per block. */
export function formatAxeFix(summary?: string): string {
  if (!summary) return 'Follow the linked guidance.';
  return summary.split(/\n\s*\n/).map((block) => {
    const [head, ...checks] = block.split('\n').map((l) => l.trim()).filter(Boolean);
    return checks.length ? `${head} ${checks.map((c) => c.charAt(0).toLowerCase() + c.slice(1)).join('; ')}.` : head;
  }).join(' ');
}

const AXE_SEVERITY: Record<string, Severity> = { critical: 'critical', serious: 'warning', moderate: 'warning', minor: 'info' };

async function auditPage(ctx: Ctx, url: string, checkHttpRedirect: boolean) {
  const issues: Issue[] = [];
  const { context, state } = await guardedContext(ctx, {
    viewport: { width: 1350, height: 940 },
    userAgent: devices['Desktop Chrome'].userAgent + UA_SUFFIX,
  });
  let result: { page: PageResult; links: { href: string; text: string }[]; axeVersion: string };
  try {
    await context.addInitScript(perfObserverScript);
    const page = await context.newPage();
    const brokenResources: string[] = [];
    let brokenCritical = false;
    const consoleErrors: string[] = [];
    const insecure: string[] = [];
    const sizes: Promise<void>[] = [];
    let bytes = 0;
    let requests = 0;

    page.on('request', (r) => {
      requests++;
      if (r.url().startsWith('http:') && page.url().startsWith('https:')) insecure.push(r.url());
    });
    page.on('requestfinished', (r) => {
      sizes.push(r.sizes().then((s) => { bytes += s.responseBodySize + s.responseHeadersSize; }, () => {}));
    });
    page.on('response', (r) => {
      const req = r.request();
      if (r.status() < 400 || (req.isNavigationRequest() && r.frame() === page.mainFrame())) return;
      brokenResources.push(`${r.status()} ${req.resourceType()} — ${r.url()}`);
      if (['script', 'stylesheet'].includes(req.resourceType())) brokenCritical = true;
    });
    page.on('requestfailed', (r) => {
      const err = r.failure()?.errorText ?? '';
      if (state.blocked.includes(r.url()) || err.includes('ERR_ABORTED')) return;
      brokenResources.push(`${err || 'failed'} ${r.resourceType()} — ${r.url()}`);
      if (['script', 'stylesheet'].includes(r.resourceType())) brokenCritical = true;
    });
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) consoleErrors.push(m.text().slice(0, 300));
    });
    page.on('pageerror', (e) => consoleErrors.push(`Uncaught ${e.name}: ${e.message}`.slice(0, 300)));

    let response;
    try {
      response = await page.goto(url, { waitUntil: 'load', timeout: NAV_TIMEOUT });
    } catch (e) {
      if (state.unsafeRedirect) throw new UnsafeUrlError(`The page redirected to a blocked address (${state.unsafeRedirect}).`);
      if (ctx.signal.aborted) throw e;
      throw new AuditError(`Could not load ${url}: ${(e as Error).message.split('\n')[0]}`);
    }
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    if (state.unsafeRedirect) throw new UnsafeUrlError(`The page redirected to a blocked address (${state.unsafeRedirect}).`);
    const finalUrl = page.url();
    const status = response?.status() ?? null;
    const headers = response ? await response.allHeaders() : {};

    const perf = await page.evaluate(() => {
      const s = (window as any).__sitelens ?? { lcp: null, cls: null, longTasks: [] };
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
      let tbt: number | null = null;
      if (fcp != null) {
        tbt = 0;
        for (const [start, dur] of s.longTasks as [number, number][]) {
          const blocking = start + dur - Math.max(start, fcp) - 50;
          if (blocking > 0) tbt += blocking;
        }
      }
      const pos = (v: number | undefined) => (v && v > 0 ? v : null);
      return {
        ttfb: pos(nav?.responseStart),
        fcp,
        lcp: s.lcp as number | null,
        cls: s.cls as number | null,
        tbt,
        domContentLoaded: pos(nav?.domContentLoadedEventEnd),
        load: pos(nav?.loadEventEnd),
      };
    });
    await Promise.all(sizes);
    const metrics: PerfMetrics = { ...perf, requests, transferBytes: bytes };

    const data: PageData = await page.evaluate(() => {
      const attr = (sel: string, a: string) => document.querySelector(sel)?.getAttribute(a) ?? null;
      const og: Record<string, string> = {};
      document.querySelectorAll('meta[property^="og:"]').forEach((m) => { og[m.getAttribute('property')!] = m.getAttribute('content') ?? ''; });
      return {
        titles: [...document.querySelectorAll('title')].filter((t) => !t.closest('svg')).map((t) => t.textContent ?? ''),
        metaDescription: attr('meta[name="description" i]', 'content'),
        robots: attr('meta[name="robots" i]', 'content'),
        canonicals: [...document.querySelectorAll('link[rel~="canonical" i]')].map((l) => l.getAttribute('href') ?? ''),
        og,
        twitterCard: attr('meta[name="twitter:card" i]', 'content'),
        charset: !!document.querySelector('meta[charset]') || /charset=/i.test(attr('meta[http-equiv="content-type" i]', 'content') ?? ''),
        favicon: !!document.querySelector('link[rel~="icon" i]'),
        viewport: attr('meta[name="viewport" i]', 'content'),
        headings: [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => ({ level: Number(h.tagName[1]), text: (h.textContent ?? '').trim().slice(0, 120) })),
        imagesMissingAlt: [...document.querySelectorAll('img:not([alt])')]
          .filter((i) => !['presentation', 'none'].includes(i.getAttribute('role') ?? '') && i.getAttribute('aria-hidden') !== 'true')
          .map((i) => (i as HTMLImageElement).currentSrc || i.getAttribute('src') || '<img> without src')
          .map((s) => s.slice(0, 200)),
        links: [...document.querySelectorAll('a[href]')]
          .map((a) => ({ href: (a as HTMLAnchorElement).href, text: (a.textContent ?? '').trim().slice(0, 80) }))
          .filter((l) => /^https?:/.test(l.href)),
      };
    });

    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .disableRules(['image-alt', 'heading-order', 'empty-heading', 'page-has-heading-one']) // covered by SiteLens' own checks
      .analyze();
    for (const v of axe.violations) {
      issues.push({
        id: `axe:${v.id}`,
        category: 'accessibility',
        severity: AXE_SEVERITY[v.impact ?? 'minor'] ?? 'info',
        title: v.help,
        description: `${v.description.replace(/([^.])$/, '$1.')} Found on ${v.nodes.length} element${v.nodes.length > 1 ? 's' : ''} (axe-core impact: ${v.impact ?? 'unknown'}).`,
        why: `This can make the page difficult or impossible to use for people relying on screen readers, keyboards, magnification or high contrast.${wcagRefs(v.tags)}`,
        fix: formatAxeFix(v.nodes[0]?.failureSummary),
        pageUrl: url,
        source: 'axe',
        items: v.nodes.slice(0, 25).map((n) => `${n.target.join(' ')}  ${n.html.slice(0, 160)}`),
        count: v.nodes.length,
        helpUrl: v.helpUrl,
      });
    }

    if (status != null && status >= 400) issues.push(makeIssue('page-status', 'critical', url, `The server responded with HTTP ${status}.`));
    issues.push(...analyzeSeo(data, url), ...analyzePerformance(metrics, url));
    if (brokenResources.length)
      issues.push(makeIssue('resources-broken', brokenCritical ? 'critical' : 'warning', url,
        `${brokenResources.length} resource request${brokenResources.length > 1 ? 's' : ''} failed${brokenCritical ? ', including scripts or stylesheets' : ''}.`, brokenResources));
    if (consoleErrors.length)
      issues.push(makeIssue('console-errors', 'warning', url, `${consoleErrors.length} error${consoleErrors.length > 1 ? 's were' : ' was'} logged while loading.`, consoleErrors));

    let httpRedirectsToHttps: boolean | null = null;
    if (checkHttpRedirect && finalUrl.startsWith('https:')) {
      const httpUrl = new URL(finalUrl);
      httpUrl.protocol = 'http:';
      httpUrl.pathname = '/';
      httpUrl.search = '';
      try {
        const r = await safeFetch(httpUrl.href, ctx.guard, { timeoutMs: 8000, signal: ctx.signal });
        httpRedirectsToHttps = r.finalUrl.startsWith('https:');
      } catch { /* http not reachable at all: nothing to redirect, not a finding */ }
    }
    issues.push(...analyzeSecurity({ finalUrl, httpRedirectsToHttps, hsts: 'strict-transport-security' in headers, insecureRequests: insecure }, url));
    if (headers['x-robots-tag']?.includes('noindex') && !issues.some((i) => i.id === 'noindex'))
      issues.push(makeIssue('noindex', 'warning', url, `X-Robots-Tag header: "${headers['x-robots-tag']}".`));

    result = {
      page: {
        url, finalUrl, status, title: data.titles[0]?.trim() || null, metrics,
        scores: scorePage([]).scores, overall: 0,
        accessibility: { violations: axe.violations.length, passes: axe.passes.length, incomplete: axe.incomplete.length },
      },
      links: data.links,
      axeVersion: axe.testEngine.version,
    };
  } finally {
    await closeQuietly(context);
  }

  // Mobile pass: separate context emulating a phone.
  const mobile = await guardedContext(ctx, { ...devices['Pixel 7'], userAgent: devices['Pixel 7'].userAgent + UA_SUFFIX });
  try {
    const page = await mobile.context.newPage();
    await page.goto(url, { waitUntil: 'load', timeout: NAV_TIMEOUT });
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    if (mobile.state.unsafeRedirect) throw new UnsafeUrlError(`The page redirected to a blocked address (${mobile.state.unsafeRedirect}).`);
    // Mobile Chromium widens the layout viewport to fit overflowing content, so compare against the device width.
    const m: MobileData = await page.evaluate((vw) => {
      const describe = (el: Element) => {
        const r = el.getBoundingClientRect();
        const cls = [...el.classList].slice(0, 2).map((c) => `.${c}`).join('');
        return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls} — ${Math.round(r.width)}px wide, right edge at ${Math.round(r.right)}px`;
      };
      const overflows = (el: Element) => el.getBoundingClientRect().right > vw + 1 && el.getBoundingClientRect().width > 0;
      const clipped = (el: Element) => {
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          const ox = getComputedStyle(p).overflowX;
          if (ox !== 'visible' && !overflows(p)) return true;
        }
        return false;
      };
      const offenders = [...document.body.querySelectorAll('*')]
        .filter((el) => overflows(el) && !(el.parentElement && overflows(el.parentElement) && el.parentElement !== document.body) && !clipped(el))
        .slice(0, 10)
        .map(describe);
      return {
        viewport: document.querySelector('meta[name="viewport" i]')?.getAttribute('content') ?? null,
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: vw,
        overflowing: offenders,
      };
    }, page.viewportSize()!.width);
    issues.push(...analyzeMobile(m, url));
  } catch (e) {
    if (e instanceof UnsafeUrlError || ctx.signal.aborted) throw e;
    // Desktop results are still valid; report that the mobile pass could not run.
    issues.push(makeIssue('mobile-check-failed', 'info', url, `The mobile emulation pass failed: ${(e as Error).message.split('\n')[0]}`));
  } finally {
    await closeQuietly(mobile.context);
  }

  return { ...result, issues };
}

const NON_HTML = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|zip|gz|mp4|mp3|webm|mov|docx?|xlsx?|pptx?|css|js|json|xml|txt)$/i;

async function checkLinks(ctx: Ctx, links: Map<string, string>, startHost: string, onTick: (done: number, total: number) => void) {
  const all = [...links.keys()];
  const toCheck = all.slice(0, MAX_LINKS);
  const broken: { url: string; page: string; reason: string; internal: boolean }[] = [];
  const unverified: { url: string; page: string; reason: string }[] = [];
  let skipped = 0;
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < toCheck.length) {
      ctx.signal.throwIfAborted();
      const url = toCheck[next++];
      const page = links.get(url)!;
      const internal = new URL(url).hostname === startHost;
      try {
        let r = await safeFetch(url, ctx.guard, { method: 'HEAD', timeoutMs: 8000, signal: ctx.signal });
        if ([403, 405, 501].includes(r.status) || r.status >= 500) r = await safeFetch(url, ctx.guard, { timeoutMs: 8000, signal: ctx.signal });
        if ([401, 403, 429, 999].includes(r.status)) unverified.push({ url, page, reason: `HTTP ${r.status}` });
        else if (r.status >= 400) broken.push({ url, page, reason: `HTTP ${r.status}`, internal });
      } catch (e) {
        if (ctx.signal.aborted) throw e;
        if (e instanceof UnsafeUrlError) skipped++;
        else broken.push({ url, page, reason: (e as Error).name === 'TimeoutError' ? 'timed out' : 'unreachable', internal });
      }
      onTick(++done, toCheck.length);
    }
  }
  await Promise.all(Array.from({ length: LINK_CONCURRENCY }, worker));

  const issues: Issue[] = [];
  const byPage = <T extends { page: string }>(list: T[]) => Map.groupBy(list, (x) => x.page);
  for (const [page, list] of byPage(broken.filter((b) => b.internal)))
    issues.push(makeIssue('links-broken-internal', 'critical', page, `${list.length} link${list.length > 1 ? 's' : ''} to this site returned errors.`, list.map((b) => `${b.reason} — ${b.url}`)));
  for (const [page, list] of byPage(broken.filter((b) => !b.internal)))
    issues.push(makeIssue('links-broken-external', 'warning', page, `${list.length} link${list.length > 1 ? 's' : ''} to other sites failed.`, list.map((b) => `${b.reason} — ${b.url}`)));
  for (const [page, list] of byPage(unverified))
    issues.push(makeIssue('links-unverified', 'info', page, `${list.length} link${list.length > 1 ? 's' : ''} refused the automated check.`, list.map((b) => `${b.reason} — ${b.url}`)));
  return { issues, checked: toCheck.length, total: all.length, skipped };
}

export async function runAudit(input: string, opts: AuditOptions = {}): Promise<Audit> {
  const started = Date.now();
  const maxPages = Math.min(MAX_PAGES, Math.max(1, Math.floor(opts.maxPages ?? 1)));
  const progress = (stage: ProgressEvent['stage'], message: string, percent: number) =>
    opts.onProgress?.({ stage, message, percent: Math.round(percent) });
  const signal = AbortSignal.any([
    ...(opts.signal ? [opts.signal] : []),
    AbortSignal.timeout(60_000 + 45_000 * maxPages),
  ]);
  const guard = createHostGuard({ allowPrivate: opts.allowPrivate, lookup: opts.lookup });
  const notes: string[] = [];

  progress('validate', 'Checking the address', 2);
  const startUrl = normalizeUrl(input);
  let resolved;
  try {
    try {
      resolved = await safeFetch(startUrl.href, guard, { timeoutMs: 15_000, signal });
    } catch (e) {
      // No scheme typed and https is unreachable: try plain http before giving up.
      if (e instanceof UnsafeUrlError || signal.aborted || /^https?:\/\//i.test(input.trim())) throw e;
      startUrl.protocol = 'http:';
      resolved = await safeFetch(startUrl.href, guard, { timeoutMs: 15_000, signal });
    }
  } catch (e) {
    if (e instanceof UnsafeUrlError) throw e;
    if (signal.aborted) throw new AuditError('The audit was cancelled or timed out.');
    throw new AuditError(`Could not reach ${startUrl.host}. Check the address and that the site is online.`);
  }
  const entryUrl = resolved.finalUrl;
  if (resolved.redirects.length) notes.push(`${startUrl.href} redirected to ${entryUrl}.`);

  progress('browser', 'Starting headless Chromium', 6);
  let browser: Browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (e) {
    throw new AuditError(`Could not start Chromium. Run "npm run setup:browser" to install it. (${(e as Error).message.split('\n')[0]})`);
  }
  const abortClose = () => browser.close().catch(() => {});
  signal.addEventListener('abort', abortClose, { once: true });
  const ctx: Ctx = { browser, guard, signal };

  try {
    const origin = new URL(entryUrl).origin;
    let robotsAllows = (_: string) => true;
    if (maxPages > 1) {
      try {
        const r = await fetch(`${origin}/robots.txt`, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]), redirect: 'manual' });
        if (r.ok) robotsAllows = parseRobots(await r.text());
        else await r.body?.cancel();
      } catch { /* no robots.txt: everything allowed */ }
    }

    const queue = [entryUrl];
    const seen = new Set([entryUrl]);
    const pages: PageResult[] = [];
    const issues: Issue[] = [];
    const links = new Map<string, string>();
    let robotsSkipped = 0;
    let axeVersion = 'unknown';

    while (queue.length && pages.length < maxPages) {
      signal.throwIfAborted();
      const url = queue.shift()!;
      const i = pages.length;
      const span = 72 / maxPages;
      progress('page', `Auditing page ${i + 1}${maxPages > 1 ? ` of up to ${maxPages}` : ''}: ${url}`, 8 + span * i);
      let res;
      try {
        if (i > 0) {
          await new Promise((r) => setTimeout(r, PAGE_DELAY_MS));
          // Only crawl pages that answer with HTML; error pages stay in the link check instead.
          const head = await safeFetch(url, guard, { method: 'HEAD', timeoutMs: 8000, signal });
          if (head.status >= 400 || !/html/i.test(head.headers.get('content-type') ?? 'text/html')) continue;
          if (pages.some((p) => p.finalUrl === head.finalUrl)) continue; // redirects to a page already audited
        }
        res = await auditPage(ctx, url, i === 0);
      } catch (e) {
        if (i === 0 || e instanceof UnsafeUrlError || signal.aborted) throw e;
        notes.push(`Skipped ${url}: ${(e as Error).message}`);
        continue;
      }
      axeVersion = res.axeVersion;
      pages.push(res.page);
      issues.push(...res.issues);
      for (const l of res.links) {
        const u = new URL(l.href);
        u.hash = '';
        if (!links.has(u.href)) links.set(u.href, url);
        if (maxPages > 1 && u.origin === origin && !seen.has(u.href) && !NON_HTML.test(u.pathname)) {
          seen.add(u.href);
          if (robotsAllows(u.pathname + u.search)) queue.push(u.href);
          else robotsSkipped++;
        }
      }
    }
    if (robotsSkipped) notes.push(`${robotsSkipped} same-site page${robotsSkipped > 1 ? 's were' : ' was'} not crawled because robots.txt disallows ${robotsSkipped > 1 ? 'them' : 'it'}.`);

    const auditedUrls = new Set(pages.flatMap((p) => [p.url, p.finalUrl]));
    for (const u of auditedUrls) links.delete(u); // already loaded in the browser
    progress('links', `Checking ${Math.min(links.size, MAX_LINKS)} links`, 82);
    const linkResult = await checkLinks(ctx, links, new URL(entryUrl).hostname, (done, total) =>
      progress('links', `Checking links (${done}/${total})`, 82 + (done / Math.max(total, 1)) * 14));
    issues.push(...linkResult.issues);
    if (linkResult.total > linkResult.checked) notes.push(`Checked the first ${linkResult.checked} of ${linkResult.total} unique links.`);
    if (linkResult.skipped) notes.push(`${linkResult.skipped} link${linkResult.skipped > 1 ? 's point' : ' points'} to private or local addresses and ${linkResult.skipped > 1 ? 'were' : 'was'} not checked.`);

    progress('score', 'Calculating scores', 98);
    for (const p of pages) Object.assign(p, scorePage(issues.filter((i) => i.pageUrl === p.url)));
    notes.push(
      'Performance metrics are lab measurements from a single cold page load in headless Chromium on this computer, with request filtering active. Real visitors on other devices and networks will see different numbers.',
      'Automated accessibility checks find only some accessibility problems. A page without findings is not necessarily accessible or WCAG-compliant; manual testing with a keyboard and screen reader is still required.',
    );
    const finished = Date.now();
    return {
      id: `${finished.toString(36)}-${randomBytes(4).toString('hex')}`,
      url: entryUrl,
      startedAt: new Date(started).toISOString(),
      finishedAt: new Date(finished).toISOString(),
      durationMs: finished - started,
      options: { maxPages },
      pages,
      issues,
      scores: scoreSite(pages),
      linksChecked: linkResult.checked,
      engine: { playwright: playwrightVersion, axe: axeVersion, userAgent: devices['Desktop Chrome'].userAgent + UA_SUFFIX },
      notes,
    };
  } catch (e) {
    if (signal.aborted) throw new AuditError(opts.signal?.aborted ? 'The audit was cancelled.' : 'The audit took too long and was stopped.');
    throw e;
  } finally {
    signal.removeEventListener('abort', abortClose);
    await browser.close().catch(() => {});
  }
}
