import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.UNBREKT_SKIP_BOOTSTRAP = '1';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/unbrekt_test_unused';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_unbrekt_security_suite_2026_!@#';
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.APP_URL = 'http://localhost:7509';
process.env.API_URL = 'http://localhost:4730';

const { parseSentryDsn } = await import('../src/lib/telemetry.js');
const { runBoundedPool } = await import('../src/scheduler.js');

describe('Unbrekt Wave 1 Hardening & Scheduler Tests', () => {
  it('parses standard and self-hosted Sentry DSNs cleanly and rejects malformed DSNs', () => {
    const cloud = parseSentryDsn('https://abc123def@o12345.ingest.sentry.io/67890');
    assert.deepEqual(cloud, {
      endpointUrl: 'https://o12345.ingest.sentry.io/api/67890/store/',
      publicKey: 'abc123def',
      projectId: '67890'
    });

    const selfHosted = parseSentryDsn('https://key999@sentry.internal.example/subpath/42');
    assert.deepEqual(selfHosted, {
      endpointUrl: 'https://sentry.internal.example/subpath/api/42/store/',
      publicKey: 'key999',
      projectId: '42'
    });

    assert.equal(parseSentryDsn(''), null);
    assert.equal(parseSentryDsn('https://missing-key.example.com/123'), null);
    assert.equal(parseSentryDsn('https://key@example.com/notanumber'), null);
    assert.equal(parseSentryDsn('ftp://key@example.com/123'), null);
  });

  it('processes all items concurrently via runBoundedPool up to max concurrency', async () => {
    const items = Array.from({ length: 12 }, (_, idx) => idx);
    let active = 0;
    let peakActive = 0;
    const processedIds: number[] = [];

    const summary = await runBoundedPool(items, 4, async (item) => {
      active += 1;
      peakActive = Math.max(peakActive, active);
      await new Promise((r) => setTimeout(r, 8));
      processedIds.push(item);
      active -= 1;
    });

    assert.equal(summary.processed, 12);
    assert.equal(summary.deferred, 0);
    assert.equal(processedIds.length, 12);
    assert.ok(peakActive >= 2 && peakActive <= 4, `Expected peak concurrency 2..4, got ${peakActive}`);
  });

  it('stops queueing additional items once runBoundedPool passes safety deadline', async () => {
    const items = Array.from({ length: 20 }, (_, idx) => idx);
    const deadlineMs = Date.now() + 25;

    const summary = await runBoundedPool(
      items,
      2,
      async () => {
        await new Promise((r) => setTimeout(r, 15));
      },
      deadlineMs
    );

    assert.ok(summary.processed > 0, 'Expected at least 1 batch to complete before deadline');
    assert.ok(summary.deferred > 0, 'Expected remaining batches to defer past deadline');
    assert.equal(summary.processed + summary.deferred, 20);
  });
});
