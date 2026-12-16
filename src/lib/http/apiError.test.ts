import { describe, expect, it } from 'vitest';
import { extractErrorMessage, readApiError } from './apiError';

describe('apiError helpers', () => {
  it('extracts message, error, or fallback cleanly', () => {
    expect(extractErrorMessage(new Error('Invalid Iqama'))).toBe('Invalid Iqama');
    expect(extractErrorMessage({ error: 'Duplicate plate number' })).toBe('Duplicate plate number');
    expect(extractErrorMessage({ message: 'Month already finalized' })).toBe('Month already finalized');
    expect(extractErrorMessage(null, 'Fallback error')).toBe('Fallback error');
  });

  it('reads both { message } and { error } payloads from fetch Response', async () => {
    const r1 = new Response(JSON.stringify({ message: 'Username already taken' }), { status: 400 });
    expect(await readApiError(r1, 'Request failed')).toBe('Username already taken');

    const r2 = new Response(JSON.stringify({ error: 'Vehicle not found' }), { status: 404 });
    expect(await readApiError(r2, 'Request failed')).toBe('Vehicle not found');

    const r3 = new Response('not-json', { status: 500 });
    expect(await readApiError(r3, 'Server error')).toBe('Server error');
  });
});
