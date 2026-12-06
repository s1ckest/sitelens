# SiteLens demo script (about 3 minutes)

**Setup before recording.** Run `npm run fixture` in one terminal and `npm run dev:local` in another. Open http://127.0.0.1:5170 in a 1280×800 window. Delete old history items so the sidebar is empty.

1. **Problem (15 s).** "Checking a website for SEO, accessibility, speed and mobile problems usually means juggling Lighthouse, an SEO extension and a link checker, and the output is written for developers. SiteLens does it in one local tool and explains every finding in plain language."

2. **Start an audit (30 s).** Press `⌘K` to show the keyboard shortcut. Type `127.0.0.1:4100` and choose **Up to 5 pages**. Press Enter. Point at the live progress: these are real stages streamed from the server (address validation, browser start, each page, link checks). "This is a local test site I built with intentional problems."

3. **Overview (30 s).** Point to the health score ring and the five category bars, and hover a category's help icon to show its tooltip. Open **How scores work** to show that the scoring is fully documented: fixed penalties per severity and fixed category weights. Point to the line under the bars: accessibility is labelled as automated checks only, not WCAG compliance.

4. **Performance (20 s).** "These are real measurements from Chromium: LCP, CLS, blocking time, server response, page weight. Each one is rated against Core Web Vitals thresholds." Switch the page selector to `/overflow.html`.

5. **Findings (45 s).** In the breakdown table, click the red **Mobile** count. The list filters, and you can expand **Content is wider than a phone screen** to show the offending `div.wide` and its measured width. Clear the filters, then expand **Missing or failing page resources** (the missing stylesheet and image) and an axe-core finding such as **Buttons must have discernible text**, showing the "Learn more" link. Type "link" in search to show **Broken internal links**, which lists the 404 and the 500.

6. **Export (20 s).** Click **PDF report** and open the downloaded file: scores, metrics and every finding with its fix. Mention that the JSON export holds the same data, for scripts.

7. **Compare (30 s).** Fix something live: in `fixtures/site/index.html`, add `<meta name="viewport" content="width=device-width, initial-scale=1">` and a `<meta name="description" ...>`. Run the audit again, then open **Compare audits**. Show the score change, the per-category before/after bars, and the **Resolved** tab listing the fixed issues. The **New** tab will now show horizontal overflow on the home page. With a responsive viewport in place, the 1200px banner becomes measurable, which is a good talking point. Afterwards, run `git checkout fixtures/site/index.html` to undo the edit.

8. **Safety (15 s).** Restart with `npm run dev` (without `--allow-private`) and try `http://169.254.169.254`. SiteLens refuses it, because it blocks private networks, unsafe schemes and redirects into private address space.

9. **Close (10 s).** "React, TypeScript, Node, Playwright and axe-core. It runs locally, uses no paid APIs, and has 94 automated tests, including an end-to-end run in real Chromium against the test site."
