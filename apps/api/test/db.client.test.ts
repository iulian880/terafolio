import { afterEach, expect, it, vi } from 'vitest';
import { createDb } from '../src/db/client.js';

afterEach(() => vi.restoreAllMocks());

it('an idle connection error on the pool is logged instead of crashing the process', async () => {
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const { pool } = createDb('postgres://user:secret@127.0.0.1:1/none');
  const error = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
  expect(() => pool.emit('error', error)).not.toThrow();
  const line = write.mock.calls.map((c) => String(c[0])).find((l) => l.includes('db_pool_error'));
  expect(line).toBeDefined();
  expect(line).toContain('ECONNRESET');
  expect(line).not.toContain('secret');
  await pool.end();
});
