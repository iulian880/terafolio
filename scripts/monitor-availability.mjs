#!/usr/bin/env node
// Read-only availability check for an operator-supplied Terafolio origin. No accounts,
// request bodies, redirects, notifications or persistence.
const paths = ['/api/healthz', '/bun-venit'];
const MAX_BYTES = 1024 * 1024;
const TIMEOUT = 10000;

function originOf(raw) {
  const url = new URL(raw);
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  if (
    !(url.protocol === 'https:' || (local && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error('invalid_origin');
  return url.origin;
}

async function probe(origin, path) {
  const started = performance.now();
  const signal = AbortSignal.timeout(TIMEOUT);
  let status = null;
  let result = 'network';
  try {
    const response = await fetch(origin + path, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': 'TerafolioMonitor/1.0',
        DNT: '1',
        'Sec-GPC': '1',
        'Cache-Control': 'no-cache',
      },
    });
    status = response.status;
    if (status !== 200) {
      result = 'http';
      await response.body?.cancel();
    } else {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > MAX_BYTES) break;
        chunks.push(chunk);
      }
      result = 'unexpected_content';
      if (bytes <= MAX_BYTES) {
        const body = Buffer.concat(chunks).toString('utf8');
        const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
        if (path === '/api/healthz') {
          if (type === 'application/json' && JSON.parse(body)?.ok === true) result = 'ok';
        } else if (type === 'text/html' && body.includes('id="root"') && /terafolio/i.test(body)) {
          result = 'ok';
        }
      }
    }
  } catch {
    if (signal.aborted) result = 'timeout';
  }
  return { path, status, result, ms: Math.round(performance.now() - started) };
}

export async function checkAvailability(raw) {
  const origin = originOf(raw);
  const checks = await Promise.all(paths.map((path) => probe(origin, path)));
  return {
    checkedAt: new Date().toISOString(),
    ok: checks.every((row) => row.result === 'ok'),
    checks,
  };
}

if (import.meta.main) {
  try {
    const watch = process.argv[3] === '--watch';
    for (;;) {
      const report = await checkAvailability(process.argv[2]);
      console.log(JSON.stringify(report));
      if (!watch) {
        process.exitCode = report.ok ? 0 : 1;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 300000));
    }
  } catch {
    console.error(
      'Introdu originea HTTPS a aplicației sau adresa HTTP locală, fără cale ori parametri.',
    );
    process.exitCode = 2;
  }
}
