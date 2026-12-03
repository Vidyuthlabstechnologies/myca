import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApi } from '../src/api.mjs';
import { createCaptureSender } from '../src/auth.mjs';
import { SECRET, BOOKS_KEY } from './helpers.mjs';

// The rollout smoke step (.github/workflows/cloud-run-rollout.yml) calls these routes
// with no credentials and fails the deploy if they stop answering this way. They must
// stay unauthenticated, read-only and independent of the database.
const noDatabase = { query: async () => { throw new Error('the smoke routes must not touch the database'); }, tx: async () => { throw new Error('no database'); } };

async function get(path) {
  const handler = createApi({ db: noDatabase, secret: SECRET, otpSender: createCaptureSender(), booksKey: BOOKS_KEY, log: () => {}, version: 'myca-api-00042-abc' });
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: res.status, body: await res.json() };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('/v1/countries answers without a sign-in and lists the country this stack hosts', async () => {
  const res = await get('/v1/countries');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.ok(res.body.countries.length > 0);
  assert.ok(res.body.hosted.includes('IN'));
});

test('/v1/auth/methods answers without a sign-in', async () => {
  const res = await get('/v1/auth/methods');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
});

test('/v1/health/live reports the revision it runs as, which the rollout compares with the one it deployed', async () => {
  const res = await get('/v1/health/live');
  assert.equal(res.status, 200);
  assert.equal(res.body.version, 'myca-api-00042-abc');
});
