import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createHostGuard, isPrivateAddress, normalizeUrl, safeFetch, UnsafeUrlError, type HostGuard } from '../src/engine/url-safety.ts';

describe('isPrivateAddress', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1',
    '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1',
    'not-an-ip',
  ])('blocks %s', (ip) => expect(isPrivateAddress(ip)).toBe(true));

  it.each(['93.184.215.14', '8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111'])('allows %s', (ip) =>
    expect(isPrivateAddress(ip)).toBe(false));
});

describe('normalizeUrl', () => {
  it('adds https:// when no scheme is given', () => {
    expect(normalizeUrl('example.com').href).toBe('https://example.com/');
    expect(normalizeUrl('  example.com/path?q=1#frag ').href).toBe('https://example.com/path?q=1');
    expect(normalizeUrl('localhost:3000').href).toBe('https://localhost:3000/');
  });
  it('keeps http and https', () => {
    expect(normalizeUrl('http://example.com').protocol).toBe('http:');
  });
  it.each([
    ['', /Enter a website/],
    ['javascript:alert(1)', /Only http and https/],
    ['file:///etc/passwd', /Only http and https/],
    ['ftp://example.com', /Only http and https/],
    ['data:text/html,hi', /Only http and https/],
    ['https://user:pass@example.com', /usernames or passwords/],
    ['http://', /valid web address/],
    [`https://example.com/${'a'.repeat(2100)}`, /longer than/],
  ])('rejects %j', (input, msg) => {
    expect(() => normalizeUrl(input)).toThrow(UnsafeUrlError);
    expect(() => normalizeUrl(input)).toThrow(msg);
  });
});

describe('createHostGuard', () => {
  const lookup = async (host: string) => ({ 'public.test': ['93.184.215.14'], 'rebind.test': ['93.184.215.14', '10.0.0.5'], 'meta.test': ['169.254.169.254'] })[host] ?? [];

  it('allows hosts that resolve to public addresses', async () => {
    await expect(createHostGuard({ lookup }).assertSafeUrl('https://public.test/')).resolves.toBeUndefined();
  });
  it.each([
    'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data', 'http://localhost/', 'http://app.localhost/',
    'http://printer.local/', 'http://intranet/', 'http://meta.test/', 'http://rebind.test/', 'http://unknown.test/',
  ])('blocks %s', async (url) => {
    await expect(createHostGuard({ lookup }).assertSafeUrl(url)).rejects.toThrow(UnsafeUrlError);
  });
  it('allows private hosts only when explicitly enabled', async () => {
    await expect(createHostGuard({ allowPrivate: true }).assertSafeUrl('http://127.0.0.1:4100/')).resolves.toBeUndefined();
  });
  it('caches lookups per host', async () => {
    let calls = 0;
    const guard = createHostGuard({ lookup: async () => { calls++; return ['93.184.215.14']; } });
    await guard.assertSafeUrl('https://a.test/1');
    await guard.assertSafeUrl('https://a.test/2');
    expect(calls).toBe(1);
  });
});

describe('safeFetch', () => {
  it('validates every redirect hop', async () => {
    const server = createServer((req, res) => {
      const port = (server.address() as { port: number }).port;
      if (req.url === '/to-blocked') res.writeHead(302, { location: `http://localhost:${port}/` }).end();
      else if (req.url === '/to-ok') res.writeHead(301, { location: '/final' }).end();
      else if (req.url === '/to-file') res.writeHead(302, { location: 'file:///etc/passwd' }).end();
      else if (req.url === '/loop') res.writeHead(302, { location: '/loop' }).end();
      else res.writeHead(200).end('ok');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    // Guard that trusts 127.0.0.1 but treats "localhost" as a private target.
    const guard: HostGuard = {
      assertSafeUrl: async (u) => { if (new URL(u).hostname === 'localhost') throw new UnsafeUrlError('blocked'); },
    };
    try {
      const ok = await safeFetch(`${base}/to-ok`, guard);
      expect(ok.status).toBe(200);
      expect(ok.finalUrl).toBe(`${base}/final`);
      expect(ok.redirects).toEqual([`${base}/final`]);
      await expect(safeFetch(`${base}/to-blocked`, guard)).rejects.toThrow('blocked');
      await expect(safeFetch(`${base}/to-file`, guard)).rejects.toThrow(/unsupported scheme/);
      await expect(safeFetch(`${base}/loop`, guard)).rejects.toThrow(/Too many redirects/);
    } finally {
      server.close();
    }
  });
});
