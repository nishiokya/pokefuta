#!/usr/bin/env node
/**
 * 公開画像の台帳（public_image_copy）をローカル Supabase で実行確認する。
 *
 * 前提: `supabase start` でローカルスタックが動き、migration が適用済みであること。
 * SQL はトランザクション内に fixture を作り、最後にすべてロールバックする。
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const SQL_FILE = path.join(__dirname, 'verify-public-image-copy.sql');
const config = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'config.toml'), 'utf8');
const projectId = config.match(/^project_id\s*=\s*"([A-Za-z0-9_-]+)"/m)?.[1];
if (!projectId) {
  console.error('verify-public-image-copy: supabase/config.toml の project_id を取得できません');
  process.exit(1);
}
const CHECKS = [
  '利用者は台帳を読めず、関数も呼べない',
  '公開の物だけが選ばれ、二重には選ばれない',
  '非公開・削除・連鎖削除・回転・非表示で撤去待ちになる',
  '複写中に非公開にした物は確定されない',
  '再公開しても前のキーは生き返らない',
  '途中で止まった複写と、トリガーをすり抜けた物を点検が拾う',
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
  console.error('verify-public-image-copy: 失敗\n');
  console.error(detail || error.message);
  console.error(
    '\nローカルスタックが動いていない場合は `supabase start` を先に実行すること。' +
      '\nmigration 未適用なら `supabase db reset` で作り直す。'
  );
  process.exit(1);
}

console.log('verify-public-image-copy: 全項目合格');
for (const check of CHECKS) console.log(`  ✓ ${check}`);
