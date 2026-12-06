# SiteLens: portfolio case study

## Problem

Small teams and freelancers need to know whether a website is fast, findable, accessible and working on phones. The usual tools cover one aspect each: Lighthouse for performance, browser extensions for SEO tags, separate link checkers. Their output is written for engineers, so nontechnical site owners struggle to act on it. Many SaaS audit tools also need an account, send the URL to a third party, or put results behind a paywall.

## Solution

SiteLens is a local web app. It loads a page (or up to 10 same-site pages) in headless Chromium and combines five audits into one report:

- Real loading measurements (LCP, FCP, CLS, TBT, TTFB, page weight)
- axe-core accessibility rules
- SEO and social metadata
- Mobile viewport and overflow
- HTTPS, links and failing resources

Every finding has a severity and a plain-language explanation of what is wrong, why it matters and how to fix it. Scores follow a documented formula. Audits are stored locally, can be compared to show progress, and export to PDF or JSON.

## Design decisions

- **Explanations over jargon.** Each SiteLens rule has hand-written "why it matters" and "how to fix" text aimed at a site owner, not a developer. axe-core findings keep axe's own descriptions and link to Deque's guidance.
- **Transparent scoring.** Fixed penalties per severity (20/8/0) and fixed category weights. The formula is shown in the app, printed in every PDF and documented in `docs/SCORING.md`. Each rule counts once per page, so a single widespread problem cannot zero out a category.
- **Honest numbers.** Metrics come from real browser APIs during an actual load. Anything that was not measured shows as "—" instead of a guess. The report says the metrics are single lab runs and that automated accessibility checks do not certify WCAG compliance.
- **Calm, dense interface.** System font, a 4 px spacing scale, a single accent colour, semantic severity colours, and tabular figures for every number. Light and dark themes are built on CSS custom properties. There are no gradients, emojis or decorative cards. Panels exist only where they group data.
- **Keyboard-first.** `⌘K` / `/` focuses the URL field and `Esc` cancels an audit. Issue rows are real buttons with `aria-expanded`. Tooltips open on focus and are linked with `aria-describedby`. A skip link and a visible focus ring are included, and reduced-motion preferences are respected.

## Technical implementation

- **Stack:** React 19 + TypeScript (Vite), Node.js with Express 5, Playwright (Chromium), axe-core. The server's TypeScript runs directly on Node's native type stripping, so no server build step is needed.
- **Engine.** For each page, a desktop context records network events, console errors and performance observers (registered by an init script before any page code runs), then extracts metadata and runs axe-core. A second context emulates a Pixel 7 for the mobile checks. Data extraction (`audit.ts`) is kept separate from the rules (`analyze.ts`), which are pure functions and fully unit-tested.
- **SSRF protection.** URL normalization; DNS resolution with a block list of private, reserved, link-local and IPv4-mapped ranges; redirect chains validated hop by hop; a Playwright route that checks *every* browser request; detection of unsafe in-browser redirects; a localhost-only bind. Timeouts, a concurrency cap and polite crawl pacing that respects robots.txt.
- **Streaming progress.** One POST request returns newline-delimited JSON progress events and then the result. If the client disconnects, an `AbortController` stops the audit and closes the browser.
- **Exports.** The PDF is rendered by Chromium from an escaped HTML template, with JavaScript and network access disabled. JSON is the stored audit itself.
- **Storage.** One JSON file per audit with atomic writes (temp file + rename). IDs are validated against a strict pattern to prevent path traversal.

## Verified results

The following was run and checked during development, on macOS with Node 26:

- `npm test`: **94 tests pass** in 5 suites, including an end-to-end audit in real Chromium against the bundled fixture site.
- The fixture audit (3 pages crawled from a 5-page limit) finds every planted issue. The well-formed control page reports only "not HTTPS", which is expected on a local http server. The crawl skipped the 404 page and the redirect to an already-audited page, and reported them as link results instead.
- A single-page audit of `https://example.com` finished in about 2.3 s with real metrics. It correctly reported that the site's http version does not redirect to https and that it has no HSTS header.
- Private targets (`127.0.0.1`, `169.254.169.254`, `localhost`, hostnames resolving to private IPs) are refused in tests and against the running production server.
- The production build (`npm run build && npm start`) serves the app with an 80 KB gzipped JS bundle. A manual browser check covered light and dark mode, a 375 px mobile viewport (no horizontal overflow), PDF/JSON export, comparison, history persistence across server restarts, and keyboard shortcuts.
- The unit tests caught a real security bug during development. Node's `net.BlockList` matches IPv4 addresses against an IPv4-mapped IPv6 subnet, so a single combined list would have blocked every public site. The fix uses separate lists per address family.

Not verified: the GitHub Actions workflow (it has not been run on GitHub), Windows and Linux hosts, and the container distribution route described in the README.

## Suggested resume bullets

- Built SiteLens, a local website auditing tool (React, TypeScript, Node.js, Playwright, axe-core). It measures real Core Web Vitals in headless Chromium and checks accessibility, SEO metadata, mobile layout, broken links and HTTPS, explaining each finding in plain language.
- Designed SSRF defenses for a URL-fetching service: DNS-based private-range blocking for IPv4 and IPv6, hop-by-hop redirect validation, and interception of every browser request. Unit tests found and fixed a Node `BlockList` address-family bug that would have blocked all public sites.
- Implemented a documented, deterministic scoring model and audit comparison (resolved, new and remaining issues, metric deltas), with PDF and JSON export rendered server-side through Chromium.
- Streamed live audit progress over a single NDJSON HTTP response, with cancellation that tears down the browser when the client disconnects. Added a concurrency cap, timeouts and robots.txt-aware crawling of up to 10 pages.
- Wrote 94 automated tests (Vitest), including end-to-end audits of a purpose-built fixture site with planted defects, plus API tests for validation, path traversal and error handling.
- Built an accessible, keyboard-driven React dashboard with a token-based design system, light and dark themes, and a responsive layout verified at 375 px.
