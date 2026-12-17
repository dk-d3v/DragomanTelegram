import { expect, test } from 'vitest';
import type { HostResponse } from '../shared/protocol.ts';
import { UsageLimit } from '../extension/src/usage-limit.ts';

const limited = { id: '1', type: 'error', code: 'USAGE_LIMIT', message: 'resets 6pm' } as HostResponse;
const result = { id: '2', type: 'result', items: [{ key: '1', text: 'x' }] } as HostResponse;
const other = { id: '3', type: 'error', code: 'TIMEOUT', message: '' } as HostResponse;

test('the limit is told once, and its end once, from any translation', () => {
  const told: (string | null)[] = [];
  const limit = new UsageLimit((detail) => told.push(detail));
  limit.see(limited); limit.see(limited);
  limit.see(other); // Another error says nothing about the limit.
  limit.see(result); limit.see(result);
  expect(told).toEqual(['resets 6pm', null]);
});
