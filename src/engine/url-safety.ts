import { BlockList, isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';

export class UnsafeUrlError extends Error {}

export const MAX_URL_LENGTH = 2048;

// Non-public address ranges (RFC 6890 special-purpose registries and friends).
// Separate lists per family: BlockList matches IPv4 addresses against IPv4-mapped IPv6 subnets.
const blocked4 = new BlockList();
const blocked6 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked4.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 96], // unspecified, loopback, IPv4-compatible
  ['::ffff:0:0', 96], // IPv4-mapped
  ['64:ff9b:1::', 48], ['100::', 64], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) blocked6.addSubnet(net, prefix, 'ipv6');

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 0) return true; // not an IP: treat as unsafe
  return v === 4 ? blocked4.check(ip, 'ipv4') : blocked6.check(ip, 'ipv6');
}

/** Parse user input into a normalized http(s) URL or throw UnsafeUrlError with a readable message. */
export function normalizeUrl(raw: string): URL {
  const input = (raw ?? '').trim();
  if (!input) throw new UnsafeUrlError('Enter a website address, for example https://example.com.');
  if (input.length > MAX_URL_LENGTH) throw new UnsafeUrlError(`URLs longer than ${MAX_URL_LENGTH} characters are not supported.`);
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(input) && !/^[^/:]+:\d+(\/|$)/.test(input);
  let url: URL;
  try {
    url = new URL(hasScheme ? input : `https://${input}`);
  } catch {
    throw new UnsafeUrlError('That does not look like a valid web address.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new UnsafeUrlError(`Only http and https addresses can be audited (got "${url.protocol}").`);
  if (url.username || url.password) throw new UnsafeUrlError('URLs containing usernames or passwords are not allowed.');
  if (!url.hostname) throw new UnsafeUrlError('The address is missing a host name.');
  url.hash = '';
  return url;
}

export type Lookup = (host: string) => Promise<string[]>;
const defaultLookup: Lookup = async (host) => (await dnsLookup(host, { all: true, verbatim: true })).map((a) => a.address);

export interface HostGuardOptions {
  allowPrivate?: boolean;
  lookup?: Lookup;
}

/**
 * Checks that a host resolves only to public addresses. Results are cached per guard instance,
 * so one audit performs at most one DNS lookup per host.
 * shortcut: DNS is resolved here and again by Chromium/fetch (TOCTOU, DNS rebinding); a pinned-resolver proxy would close that gap.
 */
export function createHostGuard({ allowPrivate = false, lookup = defaultLookup }: HostGuardOptions = {}) {
  const cache = new Map<string, Promise<void>>();

  async function check(hostname: string): Promise<void> {
    const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (allowPrivate) return;
    if (isIP(host)) {
      if (isPrivateAddress(host)) throw new UnsafeUrlError(`${host} is a private or reserved network address.`);
      return;
    }
    if (host === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host) || !host.includes('.'))
      throw new UnsafeUrlError(`${host} is a local network name and cannot be audited.`);
    let addresses: string[];
    try {
      addresses = await Promise.race([
        lookup(host),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
      ]);
    } catch {
      throw new UnsafeUrlError(`Could not resolve ${host}. Check the address and your connection.`);
    }
    if (!addresses.length) throw new UnsafeUrlError(`Could not resolve ${host}.`);
    if (addresses.some(isPrivateAddress)) throw new UnsafeUrlError(`${host} resolves to a private network address.`);
  }

  return {
    assertSafeUrl(url: string | URL): Promise<void> {
      const u = typeof url === 'string' ? new URL(url) : url;
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return Promise.reject(new UnsafeUrlError(`Unsupported scheme ${u.protocol}`));
      if (u.username || u.password) return Promise.reject(new UnsafeUrlError('Credentials in URLs are not allowed.'));
      let p = cache.get(u.hostname);
      if (!p) {
        p = check(u.hostname);
        p.catch(() => {}); // cached rejection; avoid unhandled warnings
        cache.set(u.hostname, p);
      }
      return p;
    },
  };
}

export type HostGuard = ReturnType<typeof createHostGuard>;

export interface SafeFetchResult {
  status: number;
  finalUrl: string;
  headers: Headers;
  redirects: string[];
}

const USER_AGENT = 'Mozilla/5.0 (compatible; SiteLens/0.1; local website audit)';

/** fetch() that validates every redirect hop against the host guard. Body is discarded. */
export async function safeFetch(
  url: string,
  guard: HostGuard,
  { method = 'GET', timeoutMs = 10_000, maxRedirects = 5, signal }: { method?: string; timeoutMs?: number; maxRedirects?: number; signal?: AbortSignal } = {},
): Promise<SafeFetchResult> {
  const redirects: string[] = [];
  let current = url;
  for (let hop = 0; ; hop++) {
    await guard.assertSafeUrl(current);
    const res = await fetch(current, {
      method,
      redirect: 'manual',
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
    await res.body?.cancel().catch(() => {});
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      if (hop >= maxRedirects) throw new UnsafeUrlError(`Too many redirects (more than ${maxRedirects}).`);
      const next = new URL(location, current);
      if (next.protocol !== 'http:' && next.protocol !== 'https:') throw new UnsafeUrlError(`Redirect to unsupported scheme ${next.protocol}`);
      next.hash = '';
      redirects.push(next.href);
      current = next.href;
      continue;
    }
    return { status: res.status, finalUrl: current, headers: res.headers, redirects };
  }
}
