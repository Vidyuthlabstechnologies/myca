import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentVault } from '../src/document-vault.mjs';
import { createMemoryBucket } from './fake-bucket.mjs';

test('purge removes uploaded objects that never got an index row, and nobody else\'s', async () => {
  const bucket = createMemoryBucket();
  const vault = createDocumentVault({ bucket: 'b', fetchImpl: bucket.fetchImpl });
  const mine = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  const rows = [{ sha256: 'aa', location: 'gcs' }];
  bucket.objects.set(`businesses/${mine}/aa`, 'indexed');
  bucket.objects.set(`businesses/${mine}/bb`, 'orphan from a crashed upload');
  bucket.objects.set(`businesses/${other}/cc`, 'someone else');
  const q = async (sql) => (sql.startsWith('select') ? { rows, rowCount: rows.length } : { rows: [], rowCount: rows.length });
  const out = await vault.purge(q, mine);
  assert.equal(out.objects, 2);
  assert.deepEqual([...bucket.objects.keys()], [`businesses/${other}/cc`]);
});
