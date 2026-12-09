import {test} from 'node:test';
import assert from 'node:assert/strict';
import {configure} from '../scripts/cloudflare-config.mjs';

test('Cloudflare UI config requires a real database ID', () => {
  for (const id of [undefined, '', 'not-an-id', '00000000-0000-0000-0000-000000000000']) {
    assert.throws(() => configure({}, id), /CLOUDFLARE_D1_DATABASE_ID/);
  }
});

test('Cloudflare UI config changes only the deploy database ID', () => {
  const source = {name: 'yosohyo-simple', assets: {directory: './static'},
    d1_databases: [{binding: 'DB', database_id: 'placeholder', database_name: 'yosohyo-simple'}]};
  const id = '11111111-2222-3333-4444-555555555555';
  const result = configure(source, id);
  assert.equal(result.d1_databases[0].database_id, id);
  assert.equal(source.d1_databases[0].database_id, 'placeholder');
  assert.equal(result.name, source.name);
  assert.deepEqual(result.assets, source.assets);
  assert.equal(result.d1_databases[0].binding, 'DB');
});
