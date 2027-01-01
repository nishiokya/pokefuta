#!/usr/bin/env node
/**
 * storage_key の権限・一意性・形の検査をローカル Supabase で実行確認する。
 *
 * 前提: `supabase start` でローカルスタックが動き、migration が適用済みであること。
 * SQL はトランザクション内に fixture を作り、最後にすべてロールバックする。
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const SQL_FILE = path.join(__dirname, 'verify-storage-key-integrity.sql');
const config = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'config.toml'), 'utf8');
const projectId = config.match(/^project_id\s*=\s*"([A-Za-z0-9_-]+)"/m)?.[1];
if (!projectId) {
  console.error('verify-storage-key-integrity: supabase/config.toml の project_id を取得できません');
  process.exit(1);
}
const CHECKS = [
  '通常の投稿・削除は利用者の権限で通る',
  'photo は利用者の権限で更新できない',
  '使用済みの storage_key は、削除・差し替えの後でも利用者は登録できない（拡張子違いも）',
  'サーバーの採番と違う形の storage_key は入らない',
  'photo_context_image は注釈を更新でき、別の系統の画像は指せない',
  '運用側は差し替え・取り消し・デザイン投稿からの移動ができる',
  'used_storage_key は利用者から読めず、消せない',
];

try {
  execFileSync(
    'docker',
    [
      'exec', '-i', `supabase_db_${projectId}`,
      'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1',
    ],
    {
      input: fs.readFileSync(SQL_FILE),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  );
} catch (error) {
  const detail = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim();
  console.error('verify-storage-key-integrity: 失敗\n');
  console.error(detail || error.message);
  console.error(
    '\nローカルスタックが動いていない場合は `supabase start` を先に実行すること。' +
      '\nmigration 未適用なら `supabase db reset` で作り直す。'
  );
  process.exit(1);
}

console.log('verify-storage-key-integrity: 全項目合格');
for (const check of CHECKS) console.log(`  ✓ ${check}`);
