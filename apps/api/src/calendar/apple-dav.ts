import { SaxesParser } from 'saxes';
import { ProviderError, type AppleCommand } from './provider.js';

export const DAV = 'DAV:';
export const CAL = 'urn:ietf:params:xml:ns:caldav';
export const ROOT = 'https://caldav.icloud.com/';
export const namespaces = `xmlns:D="${DAV}" xmlns:C="${CAL}"`;

/** iCloud can move between its main CalDAV endpoint and an account partition.
 * Never forward credentials to a provider-supplied host outside that exact set. */
export function appleUrl(value: string, base = ROOT): URL {
  if (
    !value ||
    value.length > 2048 ||
    value.startsWith('//') ||
    /[\\\s?#%\p{Cc}]/u.test(value) ||
    /(?:^|\/)\.{1,2}(?:\/|$)/.test(value)
  ) {
    throw new ProviderError('invalid');
  }
  const url = new URL(value, base);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !/^(?:p\d{1,4}-)?caldav\.icloud\.com$/.test(url.hostname) ||
    !/^\/[A-Za-z0-9._@/-]*$/.test(url.pathname)
  )
    throw new ProviderError('invalid');
  return url;
}

type Xml = { name: string; ns: string; text: string; children: Xml[] };
export function field(nodes: Xml[], name: string, ns = DAV): Xml | undefined {
  const hits = nodes.filter((n) => n.name === name && n.ns === ns);
  if (hits.length > 1) throw new ProviderError('unavailable');
  return hits[0];
}
export type DavEntry = { href: string; properties: Xml[] };
function parseDocument(body: string) {
  const parser = new SaxesParser({ xmlns: true });
  const root: Xml = { name: '', ns: '', text: '', children: [] };
  const stack = [root];
  let count = 0;
  const reject = () => {
    throw new ProviderError('unavailable');
  };
  parser.on('doctype', reject);
  parser.on('error', reject);
  parser.on('opentag', (tag) => {
    if (++count > 50_000 || stack.length > 24 || Object.keys(tag.attributes).length > 32)
      throw new ProviderError('limit');
    const node: Xml = { name: tag.local, ns: tag.uri, text: '', children: [] };
    stack.at(-1)?.children.push(node);
    stack.push(node);
  });
  const append = (text: string) => {
    const node = stack.at(-1);
    if (node) node.text += text;
  };
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', () => {
    stack.pop();
  });
  parser.write(body).close();
  return field(root.children, 'multistatus') ?? reject();
}

/** Only properties in successful DAV propstats count. Error descriptions never leave here. */
export function multistatus(body: string): DavEntry[] {
  const root = parseDocument(body);
  const responses = root.children.filter((n) => n.name === 'response' && n.ns === DAV);
  if (responses.length > 2500) throw new ProviderError('limit');
  return responses.map((response) => {
    const href = field(response.children, 'href')?.text.trim();
    if (!href) throw new ProviderError('unavailable');
    const properties: Xml[] = [];
    for (const entry of response.children) {
      if (entry.ns !== DAV || entry.name !== 'propstat') continue;
      const status = field(entry.children, 'status')?.text.trim();
      if (status && /^HTTP\/\S+ 2\d\d(?: |$)/.test(status)) {
        properties.push(...(field(entry.children, 'prop')?.children ?? []));
      }
    }
    return { href, properties };
  });
}

function responseError(status: number): never {
  if (status === 401 || status === 403) throw new ProviderError('auth');
  if (status === 404 || status === 410) throw new ProviderError('missing');
  if (status === 409 || status === 412 || status === 423) throw new ProviderError('conflict');
  if (status === 413 || status === 429 || status === 507) throw new ProviderError('limit');
  throw new ProviderError('unavailable');
}

type Method = 'PROPFIND' | 'MKCALENDAR' | 'REPORT' | 'DELETE' | 'PUT';
type Options = { body?: string; depth?: 0 | 1; etag?: string | null };

// One transport per command. No credential cache, no cookies and no automatic
// redirects or retries of mutations. A single deadline covers the full exchange.
export function appleTransport({ email, password }: AppleCommand) {
  const auth = 'Basic ' + Buffer.from(email + ':' + password, 'utf8').toString('base64');
  const signal = AbortSignal.timeout(18_000);
  let remaining = 4_000_000;
  let requests = 0;
  return async function request(target: URL, method: Method, opts: Options = {}) {
    const headers: Record<string, string> = {
      Authorization: auth,
      Accept: 'application/xml, text/xml',
    };
    if (opts.depth !== undefined) headers.Depth = String(opts.depth);
    if (opts.body)
      headers['Content-Type'] =
        method === 'PUT' ? 'text/calendar; charset=utf-8' : 'application/xml; charset=utf-8';
    if (opts.etag === null) headers['If-None-Match'] = '*';
    else if (opts.etag !== undefined) headers['If-Match'] = opts.etag;
    const read = method === 'PROPFIND' || method === 'REPORT';
    let url = appleUrl(target.href);
    for (let hop = 0; ; hop++) {
      if (++requests > 9) throw new ProviderError('limit');
      const response = await fetch(url.href, {
        method,
        headers,
        body: opts.body,
        redirect: 'manual',
        signal,
        cache: 'no-store',
        credentials: 'omit',
      });
      const stream = response.body;
      const location = response.headers.get('location');
      if (location && read && hop < 2 && [301, 302, 307, 308].includes(response.status)) {
        await stream?.cancel();
        const next = appleUrl(location, url.href);
        if (next.pathname.replace(/\/$/, '') !== url.pathname.replace(/\/$/, ''))
          throw new ProviderError('invalid');
        url = next;
        continue;
      }
      const etag = response.headers.get('etag');
      if (!response.ok || !read) {
        await stream?.cancel();
        if (!response.ok) responseError(response.status);
        if (![200, 201, 204].includes(response.status)) throw new ProviderError('unavailable');
        return { url, etag, body: '' };
      }
      if (response.status !== 207 || !stream) {
        await stream?.cancel();
        throw new ProviderError('unavailable');
      }
      const max = Math.min(remaining, method === 'REPORT' ? 3_000_000 : 500_000);
      if (Number(response.headers.get('content-length')) > max) {
        await stream.cancel();
        throw new ProviderError('limit');
      }
      const reader = stream.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let size = 0;
      let body = '';
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > max) throw new ProviderError('limit');
          body += decoder.decode(part.value, { stream: true });
        }
        remaining -= size;
        return { url, etag, body: body + decoder.decode() };
      } finally {
        await reader.cancel().catch(() => {});
      }
    }
  };
}
export type AppleTransport = ReturnType<typeof appleTransport>;
