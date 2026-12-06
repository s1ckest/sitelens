# SiteLens

SiteLens is a local website auditing tool for designers, developers, marketers and small business owners. You enter a URL, and SiteLens loads it in a real headless Chromium browser. It measures loading performance, runs automated accessibility checks with axe-core, inspects SEO and social metadata, checks the mobile layout, links and HTTPS. Each finding explains what is wrong, why it matters and how to fix it, in plain language.

It runs entirely on your computer. It needs no account, API key or paid service, and audit results are saved as JSON files on your disk.

![SiteLens report, light mode](docs/images/report-light.png)

| Issue details | Comparing two audits |
| --- | --- |
| ![Expanded issue](docs/images/issue-detail.png) | ![Comparison view](docs/images/compare.png) |

Dark mode: [docs/images/report-dark.png](docs/images/report-dark.png)

## Features

- **Real browser performance metrics**: Largest Contentful Paint, First Contentful Paint, Cumulative Layout Shift, Total Blocking Time, Time to First Byte, page weight and request count. They are collected with `PerformanceObserver` and the Navigation Timing API during an actual page load, rated against Core Web Vitals thresholds. Nothing is estimated or simulated, and a metric that could not be measured shows as "—".
- **Accessibility**: axe-core WCAG 2.0/2.1/2.2 A and AA rules plus best-practice rules, along with SiteLens' own missing-alt-text check. The report states clearly that automated checks are not a compliance certification.
- **SEO & metadata**: title, meta description, robots `noindex` (meta tag and header), heading hierarchy (missing, multiple, skipped or empty headings), canonical URLs (missing, duplicate, invalid, cross-domain), Open Graph and Twitter card tags, charset and favicon.
- **Best practices**: HTTPS, the http→https redirect, HSTS, mixed content, broken internal and external links, failing page resources (404/500/network errors on images, CSS, JS and fonts), JavaScript console errors and pages that return error statuses.
- **Mobile**: emulates a Pixel 7. Checks the viewport meta tag and finds elements wider than the screen.
- **Severity levels** (critical / warning / info) with a **transparent health score**. See [docs/SCORING.md](docs/SCORING.md).
- **Optional crawl** of up to 10 same-site pages. It respects `robots.txt`, pauses between pages and skips non-HTML and error pages.
- **Live progress** streamed from the server while the audit runs, with cancellation (Esc).
- **History** saved locally, with **comparison** of any two audits: score changes, metric changes, and resolved / new / still-open issues.
- **Export** to PDF (rendered by Chromium) and JSON.
- **Interface**: light and dark mode, keyboard shortcuts (`⌘K` / `Ctrl K` or `/` to focus the URL field, `Esc` to cancel), accessible tooltips, expandable issue details, filters and search, and a responsive layout.

## Safety

SiteLens can make a headless browser fetch URLs, so it is locked down against being used to reach private networks (SSRF):

- Only `http:` and `https:` URLs are accepted. URLs containing credentials are rejected.
- Hostnames are resolved, and the audit is refused if **any** address is loopback, private (RFC 1918), link-local (including cloud metadata at `169.254.169.254`), CGNAT, multicast, reserved, or an IPv6 unique-local, link-local or IPv4-mapped address. `localhost`, `*.local`, `*.internal` and single-label names are refused.
- The starting URL's redirect chain is followed hop by hop, and every hop is validated.
- **Every request the browser makes** (subresources, iframes, navigations) passes through a Playwright route that applies the same check. Redirects inside the browser are checked as well, and the audit is discarded if one reaches a blocked address.
- Link checking uses the same validated, redirect-checking fetch.
- Timeouts apply everywhere: 30 s per navigation, 8 s per link, and an overall audit limit of 60 s plus 45 s per page. Link checks run at most 4 at a time and stop after 100 links. Crawled pages are fetched one after another with a 500 ms pause. At most 2 audits run at once.
- The server listens on `127.0.0.1` only, unless you set `HOST`.
- SiteLens performs no intrusive testing: no form submission, no fuzzing, no port scanning. It only loads pages the way a browser does.

To audit sites on your own machine or network (for example the bundled test site), start the server with `--allow-private` (`npm run dev:local` or `npm run start:local`).

## Requirements

- Node.js **22.18 or newer**. SiteLens runs its TypeScript server directly with Node's built-in type stripping, so it has no separate server build step. It was developed and verified on Node 26.
- About 300 MB of disk space for the Chromium build that Playwright downloads.
- macOS, Linux or Windows (anywhere Playwright's Chromium runs).

## Installation

```bash
git clone <your-fork-url> sitelens
cd sitelens
npm install
npm run setup:browser
```

`npm run setup:browser` runs `playwright install chromium`. On a fresh Linux machine you may also need `npx playwright install-deps chromium` for system libraries.

## Usage

### Development (hot reload)

```bash
npm run dev
```

Open http://127.0.0.1:5170, enter a URL such as `https://example.com` and press **Run audit**. If you type no scheme, SiteLens tries https first and falls back to http.

### Try it on the test site with intentional issues

In one terminal:

```bash
npm run fixture
```

In another:

```bash
npm run dev:local
```

Then audit `http://127.0.0.1:4100` with **Up to 5 pages**. The site in [`fixtures/site`](fixtures/site) contains a too-long title, a missing description, viewport, canonical and charset, partial Open Graph tags, skipped and empty headings, an image without alt text, a missing stylesheet and image, low-contrast text, an unlabeled input, an empty button, a JavaScript error, broken internal links (404 and 500), a redirect, a page with horizontal overflow, and a clean control page.

### Production

```bash
npm run build
npm start
```

`npm run build` typechecks the project and builds the React app into `dist/web`. `npm start` serves it together with the API on port 5170.

### Configuration

| Variable / flag | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5170` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address. Avoid exposing SiteLens on a network: it fetches URLs on request. |
| `SITELENS_DATA_DIR` | `./data/audits` | Where audit JSON files are stored |
| `--allow-private` | off | Allow auditing local and private network addresses |

### API

The UI uses a small JSON API, which you can also script against:

```bash
# Run an audit (streams newline-delimited JSON progress, then the result)
curl -N -X POST localhost:5170/api/audits -H 'content-type: application/json' -d '{"url":"https://example.com","maxPages":1}'

curl localhost:5170/api/audits                         # list saved audits (summaries)
curl localhost:5170/api/audits/<id>                    # full audit
curl -OJ localhost:5170/api/audits/<id>/report.pdf     # PDF report
curl -OJ localhost:5170/api/audits/<id>/report.json    # JSON report
curl -X DELETE localhost:5170/api/audits/<id>          # delete
```

## Testing

```bash
npm test
```

There are 94 tests in five files:

| File | Covers |
| --- | --- |
| `tests/url-safety.test.ts` | Private and reserved IP detection (IPv4/IPv6/mapped), URL normalization and rejection, the DNS-based host guard, per-hop redirect validation |
| `tests/analyze.test.ts` | Every SEO, performance, mobile and security rule, the robots.txt parser, axe text formatting |
| `tests/scoring-compare.test.ts` | Penalties, weights, floors, multi-page averaging, grade boundaries, audit comparison |
| `tests/api.test.ts` | Streaming protocol, input validation, malformed JSON, error handling, concurrency limit, cancellation on client disconnect, export, delete, path traversal, corrupt files |
| `tests/engine.test.ts` | **End to end in real Chromium** against the fixture site: crawl behaviour, detection of every intentional issue, real metrics, private-address refusal, cancellation, unreachable hosts |

`npm run typecheck` runs the TypeScript compiler in strict mode.

## Architecture

```
src/
  shared/         Types, scoring, metric thresholds, comparison. Pure code used by server and UI.
  engine/
    url-safety.ts URL normalization, private-address blocking, redirect-validating fetch
    audit.ts      Playwright orchestration: crawl, desktop + mobile passes, axe, link checks
    analyze.ts    Pure rule functions: extracted page data in, issues out
    rules.ts      Plain-language catalog: title, why it matters, how to fix
  server/
    app.ts        Express API (NDJSON progress stream, history, exports)
    store.ts      One JSON file per audit, atomic writes
    report.ts     Escaped HTML report → PDF via Chromium (JavaScript and network disabled)
    index.ts      Entry point; Vite middleware in dev, static files in production
  web/            React UI (App, Report, Compare, small UI kit, CSS design tokens)
fixtures/         Local test site with intentional issues + tiny static server
tests/            Vitest suites
```

Design choices:

- **Browser work and rules are separate.** `audit.ts` only collects data. `analyze.ts` turns data into findings with pure functions, so every rule is unit-tested without a browser.
- **The progress stream is a single POST** answered with newline-delimited JSON. It needs no job registry or WebSocket, and closing the request cancels the audit.
- **No database.** Audits are small JSON files you can inspect, back up or delete.
- **No server build step.** Node runs the TypeScript sources directly, and only the UI is bundled.
- **No UI framework or icon library.** The design system is CSS custom properties, and the icons are hand-written 16 px SVG paths.

## Building and releasing

1. Make sure `npm test` and `npm run build` pass.
2. Update `version` in `package.json` and commit.
3. Tag and push: `git tag v0.1.0 && git push --tags`.
4. Create a GitHub release from the tag and attach the source archive. Users install from source as described above.

The included GitHub Actions workflow (`.github/workflows/ci.yml`) runs typechecking, the build and the full test suite on every push and pull request.

## Distributing

SiteLens is a local web app with a Node server and a bundled browser, so the practical ways to distribute it are:

- **From source (recommended):** users clone the repository and run `npm install && npm run setup:browser && npm run build && npm start`.
- **npm tarball:** `npm pack` produces `sitelens-0.1.0.tgz`, which can be attached to a GitHub release. Remove `"private": true` from `package.json` first if you want to publish it to the npm registry, and add a `files` list so that only `src`, `dist`, `fixtures` and the docs are included.
- **Container:** the official `mcr.microsoft.com/playwright` image already contains Chromium and its system libraries. Use it as the base, copy the project, run `npm ci && npm run build`, and start with `HOST=0.0.0.0`. Only publish the port to trusted networks. This route was not tested for this release.

In every case, tell users that SiteLens loads the sites they enter from their own machine, and keep the server bound to localhost.

## Limitations

- Performance numbers are single lab runs on the auditing machine, not field data (CrUX). Expect some run-to-run variation. TBT stops measuring when the network goes idle rather than at Time to Interactive.
- Automated accessibility testing catches only part of real barriers. Manual testing is still required.
- DNS is resolved by SiteLens and again by Chromium and `fetch`. A hostile DNS server could in theory return different answers between the two lookups (DNS rebinding). Closing that gap fully would need a pinned-resolver proxy.
- The robots.txt support covers the `User-agent: *` group with prefix rules. Wildcards (`*`, `$`) are not interpreted.
- Pages that block headless browsers or require login cannot be audited. Links refused with 401/403/429 are listed as "could not verify" rather than broken.
- Link checks stop after the first 100 unique links. The report says when that happens.
- History listing reads every audit file. That is fine for hundreds of audits; an index would be needed beyond that.

## License

MIT. See [LICENSE](LICENSE). Third-party licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
