# How SiteLens scores a site

The scoring rules are in [`src/shared/scoring.ts`](../src/shared/scoring.ts). The app's "How scores work" dialog and the PDF report generate their numbers from the same constants. This document explains the rules.

## Findings

Each check produces at most **one finding per rule per page**, however many elements it affects. For example, 12 images without alt text on one page is one finding with 12 affected items. This keeps one widespread problem from wiping out a category.

Every finding has a severity:

| Severity | Meaning | Points deducted |
| --- | --- | --- |
| Critical | Breaks functionality, accessibility or indexing for real visitors | 20 |
| Warning | A real problem that degrades the experience or visibility | 8 |
| Info | A recommendation or an item to verify manually | 0 |

## Category scores

There are five categories. Each one starts at 100 and loses points for its findings, down to a minimum of 0.

## Health score

The health score is the weighted average of the category scores, rounded:

| Category | Weight |
| --- | --- |
| Performance | 25% |
| Accessibility | 25% |
| SEO & Metadata | 20% |
| Best Practices | 15% |
| Mobile | 15% |

For **multi-page audits**, each page is scored on its own. Each site category score is the average of that category across pages, and the health score is computed from those averages.

Grades: **90–100** good, **50–89** needs work, **below 50** poor.

## Where severities come from

| Source | Mapping |
| --- | --- |
| Performance metrics | [Core Web Vitals](https://web.dev/articles/vitals) thresholds. A value above "good" is a warning; above "poor" is critical. |
| axe-core | impact `critical` → critical; `serious` and `moderate` → warning; `minor` → info |
| SiteLens checks | Fixed per rule in [`src/engine/rules.ts`](../src/engine/rules.ts) and [`analyze.ts`](../src/engine/analyze.ts) |

Performance thresholds (good / poor):

| Metric | Good ≤ | Poor > |
| --- | --- | --- |
| Largest Contentful Paint | 2.5 s | 4.0 s |
| First Contentful Paint | 1.8 s | 3.0 s |
| Cumulative Layout Shift | 0.10 | 0.25 |
| Total Blocking Time | 200 ms | 600 ms |
| Time to First Byte | 800 ms | 1.8 s |
| Transferred page weight | 3 MB | 6 MB |

## What the score does not mean

- **Accessibility:** automated checks find only part of real accessibility barriers. A score of 100 is not proof of WCAG conformance. Keyboard and screen reader testing by a person is still required.
- **Performance:** the metrics come from one cold load in headless Chromium on the machine running SiteLens. Request interception, which enforces the safety checks, adds a little overhead to each request. Real visitors on other devices and networks will see different numbers. Use comparisons between audits from the same machine to track trends.
- **TBT** is measured from First Contentful Paint until the page settles, about 5 seconds of network idle at most, rather than until Time to Interactive as Lighthouse does.
