import test from 'node:test';
import assert from 'node:assert/strict';
import { createBookingApiClient } from '../client/src/modules/booking/services/bookingApiClient.js';

test('identical in-flight GET requests share one network call and stay role-scoped', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), role: options.headers?.['x-dev-auth-role'] || '' });
    await new Promise((resolve) => setTimeout(resolve, 40));
    return {
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true, data: { url: String(url), role: options.headers?.['x-dev-auth-role'] || '' } }),
    };
  };

  try {
    const adminClient = createBookingApiClient({
      apiBaseUrl: 'http://booking.test/api',
      getHeaders: () => ({ 'x-dev-auth-role': 'super_admin' }),
    });
    const branchClient = createBookingApiClient({
      apiBaseUrl: 'http://booking.test/api',
      getHeaders: () => ({ 'x-dev-auth-role': 'branch_admin_1' }),
    });

    const [first, second, otherRole] = await Promise.all([
      adminClient.getPublicConfig(),
      adminClient.getPublicConfig(),
      branchClient.getPublicConfig(),
    ]);

    assert.equal(calls.length, 2);
    assert.equal(first.role, 'super_admin');
    assert.equal(second.role, 'super_admin');
    assert.equal(otherRole.role, 'branch_admin_1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
