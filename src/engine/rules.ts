import type { Category, Issue, Severity } from '../shared/types.ts';

// Plain-language catalog for every check SiteLens runs itself (axe-core issues carry their own text).
interface Rule {
  category: Category;
  title: string;
  why: string;
  fix: string;
}

export const RULES = {
  'title-missing': {
    category: 'seo',
    title: 'Page has no title',
    why: 'The title is the clickable headline in search results and the label on browser tabs and bookmarks. Without one, search engines invent a title and visitors cannot tell your pages apart.',
    fix: 'Add a unique <title> inside <head> that describes the page in 10–60 characters, e.g. <title>Pricing – Acme Studio</title>.',
  },
  'title-length': {
    category: 'seo',
    title: 'Page title length is outside the recommended range',
    why: 'Search engines cut off titles longer than roughly 60 characters, and very short titles rarely describe the page well enough to earn a click.',
    fix: 'Rewrite the title to 10–60 characters, with the most important words first.',
  },
  'title-multiple': {
    category: 'seo',
    title: 'Page has more than one <title> element',
    why: 'Browsers and search engines use only one title, so extra titles are ignored or cause the wrong one to be shown.',
    fix: 'Keep exactly one <title> element in the <head>.',
  },
  'meta-description-missing': {
    category: 'seo',
    title: 'Missing meta description',
    why: 'The meta description is often shown as the summary text under your link in search results. Without it, search engines pick a random snippet from the page.',
    fix: 'Add <meta name="description" content="…"> with a 50–160 character summary of what the page offers.',
  },
  'meta-description-length': {
    category: 'seo',
    title: 'Meta description length is outside the recommended range',
    why: 'Descriptions longer than about 160 characters are truncated in search results; very short ones waste the opportunity to explain the page.',
    fix: 'Rewrite the description to 50–160 characters.',
  },
  'h1-missing': {
    category: 'seo',
    title: 'Page has no main heading (h1)',
    why: 'The h1 tells visitors, screen reader users and search engines what the page is about at a glance.',
    fix: 'Add one <h1> near the top of the main content that states the page topic.',
  },
  'h1-multiple': {
    category: 'seo',
    title: 'Page has more than one h1',
    why: 'Multiple top-level headings make the main topic of the page ambiguous. It is allowed in HTML, but one h1 is clearer.',
    fix: 'Keep a single h1 and demote the others to h2 or lower.',
  },
  'heading-skip': {
    category: 'seo',
    title: 'Heading levels are skipped',
    why: 'Headings form an outline of the page. Jumping from h2 to h4 breaks that outline for screen reader users who navigate by heading, and makes the structure harder for search engines to understand.',
    fix: 'Use heading levels in order (h1 → h2 → h3). Choose the level for structure and use CSS for size.',
  },
  'heading-empty': {
    category: 'seo',
    title: 'Empty headings',
    why: 'Empty headings appear in screen reader heading lists with no text, which is confusing, and add nothing for search engines.',
    fix: 'Remove empty heading elements or give them meaningful text.',
  },
  'canonical-missing': {
    category: 'seo',
    title: 'No canonical URL',
    why: 'If the same page is reachable at several addresses (with tracking parameters, with and without www), a canonical link tells search engines which one to rank.',
    fix: 'Add <link rel="canonical" href="https://your-site.com/page"> pointing to the preferred address of this page.',
  },
  'canonical-multiple': {
    category: 'seo',
    title: 'Multiple canonical URLs',
    why: 'Conflicting canonical links are ignored by search engines, so none of them take effect.',
    fix: 'Keep exactly one <link rel="canonical"> in the head.',
  },
  'canonical-invalid': {
    category: 'seo',
    title: 'Canonical URL is invalid or points to another site',
    why: 'A canonical that is malformed or points to a different domain can tell search engines to drop this page from results in favour of another one.',
    fix: 'Point the canonical to an absolute https URL on your own domain, usually the page itself.',
  },
  'og-incomplete': {
    category: 'seo',
    title: 'Incomplete Open Graph metadata',
    why: 'Open Graph tags control the title, description and image shown when the page is shared on social networks and messaging apps. Missing tags lead to bare or unattractive link previews.',
    fix: 'Add og:title, og:description and og:image (an absolute URL, ideally 1200×630) to the head. og:url and og:type are recommended.',
  },
  'twitter-card-missing': {
    category: 'seo',
    title: 'No Twitter/X card type',
    why: 'Without twitter:card, links shared on X fall back to a small default preview.',
    fix: 'Add <meta name="twitter:card" content="summary_large_image">.',
  },
  'noindex': {
    category: 'seo',
    title: 'Page is blocked from search engines',
    why: 'A robots "noindex" directive removes this page from search results. That is correct for private pages but a serious problem if it was left on by accident.',
    fix: 'If the page should appear in search, remove "noindex" from the robots meta tag or X-Robots-Tag header.',
  },
  'charset-missing': {
    category: 'best-practices',
    title: 'No character encoding declared',
    why: 'Without a declared encoding, browsers may guess wrong and display accented characters or symbols as garbage.',
    fix: 'Add <meta charset="utf-8"> as the first element in <head>.',
  },
  'favicon-missing': {
    category: 'best-practices',
    title: 'No favicon declared',
    why: 'The favicon identifies your site in browser tabs, bookmarks and some search results.',
    fix: 'Add <link rel="icon" href="/favicon.svg"> (or .ico/.png) to the head.',
  },
  'image-alt-missing': {
    category: 'accessibility',
    title: 'Images without alt text',
    why: 'Screen readers announce images without an alt attribute by their file name, or skip them. Alt text also helps search engines understand images.',
    fix: 'Add an alt attribute to every <img>: describe what the image shows, or use alt="" for purely decorative images.',
  },
  'page-status': {
    category: 'best-practices',
    title: 'Page returned an error status',
    why: 'Visitors and search engines receive an error instead of the page. Search engines drop pages that keep returning errors.',
    fix: 'Check that the address is correct and that the server can serve this page. Redirect retired pages to a relevant replacement.',
  },
  'https-missing': {
    category: 'best-practices',
    title: 'Page is not served over HTTPS',
    why: 'Without HTTPS, anything visitors send or receive can be read or altered on the network. Browsers mark such pages "Not secure", and search engines prefer HTTPS.',
    fix: 'Install a TLS certificate (free from Let\'s Encrypt or your host) and redirect all http:// traffic to https://.',
  },
  'https-no-redirect': {
    category: 'best-practices',
    title: 'HTTP version does not redirect to HTTPS',
    why: 'Visitors who type the address without https:// or follow old links stay on an insecure connection.',
    fix: 'Configure the server to answer every http:// request with a 301 redirect to the https:// address.',
  },
  'hsts-missing': {
    category: 'best-practices',
    title: 'No Strict-Transport-Security header',
    why: 'HSTS tells browsers to always use HTTPS for your site, protecting returning visitors from downgrade attacks.',
    fix: 'Send the header Strict-Transport-Security: max-age=31536000; includeSubDomains once HTTPS works everywhere.',
  },
  'mixed-content': {
    category: 'best-practices',
    title: 'Insecure resources on a secure page',
    why: 'Loading scripts, styles or images over http:// on an https page weakens its security. Browsers block or upgrade many of these, which can break the page.',
    fix: 'Change resource URLs to https:// (or protocol-relative paths on your own domain).',
  },
  'resources-broken': {
    category: 'best-practices',
    title: 'Missing or failing page resources',
    why: 'Files the page asks for (images, styles, scripts, fonts) that return errors can break layout and features, and waste the visitor\'s bandwidth.',
    fix: 'Fix the file paths, restore the missing files, or remove the references.',
  },
  'console-errors': {
    category: 'best-practices',
    title: 'JavaScript errors in the console',
    why: 'Script errors often mean a feature on the page is broken for visitors, even if it is not visible at first glance.',
    fix: 'Open the browser developer tools on this page, reproduce the errors listed and fix their cause.',
  },
  'links-broken-internal': {
    category: 'best-practices',
    title: 'Broken internal links',
    why: 'Links to pages on your own site that return errors frustrate visitors and waste search engine crawl budget.',
    fix: 'Update or remove the links listed, or redirect the missing pages to their new location.',
  },
  'links-broken-external': {
    category: 'best-practices',
    title: 'Broken external links',
    why: 'Links to other sites that no longer work make your content look out of date.',
    fix: 'Replace the links with working sources or remove them.',
  },
  'links-unverified': {
    category: 'best-practices',
    title: 'Links that could not be verified',
    why: 'These sites refused the automated check (often bot protection), so SiteLens cannot tell whether they work.',
    fix: 'Open these links manually to confirm they work.',
  },
  'viewport-missing': {
    category: 'mobile',
    title: 'No mobile viewport configured',
    why: 'Without a viewport meta tag, phones render the page as a zoomed-out desktop page, so text is tiny and visitors must pinch to read.',
    fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the head.',
  },
  'horizontal-overflow': {
    category: 'mobile',
    title: 'Content is wider than a phone screen',
    why: 'Elements that overflow the screen width force visitors to scroll sideways on phones, which feels broken and hides content.',
    fix: 'Give the listed elements max-width: 100%, avoid fixed pixel widths, and let long text and tables wrap or scroll inside their own container.',
  },
  'mobile-check-failed': {
    category: 'mobile',
    title: 'Mobile check could not complete',
    why: 'Mobile layout results are missing for this page, so the mobile score only reflects what could be checked.',
    fix: 'Run the audit again. If it keeps failing, the page may block automated browsers.',
  },
  'perf-lcp': {
    category: 'performance',
    title: 'Slow Largest Contentful Paint',
    why: 'LCP measures when the main content (the largest image or text block) appears. Visitors leave pages that take long to show their content.',
    fix: 'Optimize and correctly size the hero image, preload it, reduce render-blocking CSS and JavaScript, and improve server response time.',
  },
  'perf-fcp': {
    category: 'performance',
    title: 'Slow First Contentful Paint',
    why: 'FCP is when the first text or image appears. Until then visitors see a blank screen.',
    fix: 'Reduce render-blocking resources, inline critical CSS, and serve assets from a CDN with compression.',
  },
  'perf-cls': {
    category: 'performance',
    title: 'Layout shifts while loading',
    why: 'Cumulative Layout Shift measures content jumping around as the page loads, which causes mis-clicks and lost reading position.',
    fix: 'Set width and height on images and embeds, reserve space for ads and banners, and avoid inserting content above existing content.',
  },
  'perf-tbt': {
    category: 'performance',
    title: 'Main thread blocked by long JavaScript tasks',
    why: 'Total Blocking Time adds up how long scripts blocked the page from responding to taps and clicks during loading.',
    fix: 'Split large JavaScript bundles, defer non-critical scripts, and remove unused third-party code.',
  },
  'perf-ttfb': {
    category: 'performance',
    title: 'Slow server response',
    why: 'Time to First Byte is how long the server takes to start answering. Everything else waits for it.',
    fix: 'Enable server-side caching, use a CDN, and check for slow database queries or cold starts.',
  },
  'perf-weight': {
    category: 'performance',
    title: 'Large page weight',
    why: 'Heavy pages load slowly on mobile networks and cost visitors on metered data plans.',
    fix: 'Compress and resize images (WebP/AVIF), remove unused JavaScript and CSS, and lazy-load below-the-fold media.',
  },
} satisfies Record<string, Rule>;

export type RuleId = keyof typeof RULES;

export function makeIssue(
  id: RuleId,
  severity: Severity,
  pageUrl: string,
  description: string,
  items?: string[],
  count?: number,
): Issue {
  const r: Rule = RULES[id];
  const capped = items?.slice(0, 25);
  return {
    id,
    category: r.category,
    severity,
    title: r.title,
    description,
    why: r.why,
    fix: r.fix,
    pageUrl,
    source: 'sitelens',
    ...(capped?.length ? { items: capped, count: count ?? items!.length } : {}),
  };
}
