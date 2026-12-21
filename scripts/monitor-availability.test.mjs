import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { checkAvailability } from './monitor-availability.mjs';

test('only reads public liveness and Terafolio HTML without credentials, redirects or telemetry', async (t) => {
  let fail = false;
  const requests = [];
  const server = createServer((req, res) => {
    requests.push(req);
    if (req.url === '/api/healthz') {
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(fail ? '{"ok":false}' : '{"ok":true}');
    } else if (fail) {
      res.writeHead(302, { Location: '/unwanted' }).end();
    } else {
      res
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end('<title>Terafolio</title><div id="root"></div>');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await checkAvailability(origin)).ok, true);
  fail = true;
  const report = await checkAvailability(origin);
  assert.equal(report.ok, false);
  assert.deepEqual(
    report.checks.map((item) => item.result),
    ['unexpected_content', 'http'],
  );
  assert.equal(requests.length, 4);
  for (const request of requests) {
    assert.equal(request.method, 'GET');
    assert.equal(request.headers.cookie, undefined);
    assert.equal(request.headers.dnt, '1');
    assert.equal(request.headers['sec-gpc'], '1');
  }
});

test('refuses nonlocal plain HTTP, credentials, query parameters and private paths before a request', async () => {
  for (const target of [
    'http://example.test',
    'https://user:pass@example.test',
    'https://example.test/?k=1',
    'https://example.test/biblioteca',
  ]) {
    await assert.rejects(checkAvailability(target), /invalid_origin/);
  }
});
