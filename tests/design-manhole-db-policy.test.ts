import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const migrationUrl = new URL(
  '../supabase/migrations/20260808000000_design_manhole_nearby_review.sql',
  import.meta.url
);
const migration = readFileSync(fileURLToPath(migrationUrl), 'utf8');

test('DB policy: 50m以内の直接INSERTをneeds_reviewへ強制する', () => {
  assert.match(migration, /BEFORE INSERT ON public\.design_manhole/);
  assert.match(
    migration,
    /extensions\.ST_DWithin\(m\.location, submitted_location, 50\)/
  );
  assert.match(migration, /NEW\.status := 'needs_review'/);
});

test('DB policy: needs_reviewを永続化でき、公開status制約に含める', () => {
  assert.match(
    migration,
    /status IN \('published', 'needs_review', 'hidden'\)/
  );
  assert.match(
    migration,
    /status IN \('published', 'needs_review'\)/
  );
  assert.match(migration, /nearby_official_manhole_confirmed_at/);
});

const confirmedMigration = readFileSync(
  fileURLToPath(
    new URL(
      '../supabase/migrations/20261201120000_publish_confirmed_nearby_design_manholes.sql',
      import.meta.url
    )
  ),
  'utf8'
);

test('DB policy: 確かめた（confirmed_at のある）50m以内の投稿は published のまま', () => {
  assert.match(
    confirmedMigration,
    /IF NEW\.status = 'published' AND NEW\.nearby_official_manhole_confirmed_at IS NULL THEN\s+NEW\.status := 'needs_review';/
  );
  assert.match(confirmedMigration, /REVOKE ALL ON FUNCTION public\.enforce_design_manhole_nearby_review\(\) FROM PUBLIC/);
  assert.match(confirmedMigration, /SET search_path = public, extensions, pg_temp/);
});
