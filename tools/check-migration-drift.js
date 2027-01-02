#!/usr/bin/env node
/**
 * `supabase/migrations/` と本番の `supabase_migrations` のズレを検出する。
 *
 * このリポジトリでは Amplify がコードだけ自動デプロイし、DBは手動 push なので、
 * **コードとスキーマは「ズレる方向にしか事故らない」**。しかも API 層は PostgREST の
 * エラーを「時間をおいて再度お試しください」に丸めるため、壊れても本番画面からは
 * 原因が分からない。
 *
 * 実際に 2026-08-09、PR #198 がコードだけ本番に出て
 * `20260808000000_design_manhole_nearby_review.sql` が未適用のまま放置され、
 * `design_manhole` への INSERT が存在しない列を指して PGRST204 で全失敗していた。
 * **投稿ゼロ件が2日続くまで誰も気づかなかった。** 目視に頼らないための検査。
 *
 * ## 読み方
 *
 * Management API の「適用履歴の一覧」を1回読むだけ。CLI の `migration list --linked` は
 * 一時的なログインロールを作るので、**見るだけの検査なのに DB を変更できる鍵が要る**。
 * こちらなら SUPABASE_ACCESS_TOKEN は対象プロジェクトの `Migrations: Read only` だけで足りる。
 *
 * 宛先はここに書いた project ref に固定し、実行のたびに表示する。
 * ref は `NEXT_PUBLIC_SUPABASE_URL` としてクライアントに配信される公開値で、秘密ではない。
 *
 * 照合するのは版の番号だけ。履歴に残らない変更（SQL Editor での直接の DDL）は見つけられない。
 *
 * 本番に接続するため type-check には入れない。`npm run db:drift` で明示的に叩く。
 */

const fs = require('fs');
const path = require('path');

const PROJECT_REF = 'kbwzwgsjqvflgfauzcpn';
const MIGRATIONS_DIR = path.join(__dirname, '..', 'supabase', 'migrations');
const ATTEMPTS = 3;

/** 検査そのものができなかった。「ズレなし」と誤報するくらいなら止める。 */
function giveUp(message) {
  console.error(`check-migration-drift: ${message}`);
  process.exit(2);
}

function localVersions() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .map((name) => /^(\d+)_.*\.sql$/.exec(name)?.[1])
    .filter(Boolean);
}

/** 一過性の失敗だけ回数を限ってやり直す。ログは公開されるので、応答の本文は出さない。 */
async function remoteVersions(token) {
  let reason = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    if (attempt > 1) {
      console.warn(`check-migration-drift: ${reason}。やり直す (${attempt}/${ATTEMPTS})`);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    let res;
    let body;
    try {
      res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/migrations`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
      });
      body = await res.json().catch(() => null);
    } catch (error) {
      reason = `本番に接続できない (${error.name})`;
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      reason = `本番の応答が HTTP ${res.status}`;
      continue;
    }
    if (res.status === 401) {
      giveUp('SUPABASE_ACCESS_TOKEN が無効（期限切れの可能性が高い）。作り直して登録すること。');
    }
    if (res.status === 403) {
      giveUp('SUPABASE_ACCESS_TOKEN の権限が足りない。対象プロジェクトの Migrations: Read only が要る。');
    }
    if (!res.ok) giveUp(`本番の応答が HTTP ${res.status}`);
    // 空や形の違う応答を「適用済みの一覧」として扱わない
    if (!Array.isArray(body) || body.length === 0 || !body.every((m) => /^\d+$/.test(m?.version))) {
      giveUp('適用履歴の応答が想定の形ではない');
    }
    return body.map((m) => m.version);
  }
  return giveUp(reason);
}

async function main() {
  const token = process.env.SUPABASE_ACCESS_TOKEN?.trim();
  if (!token) giveUp('SUPABASE_ACCESS_TOKEN が無い');
  console.log(`check-migration-drift: 宛先 ${PROJECT_REF}`);

  const files = localVersions();
  if (files.length === 0) giveUp('supabase/migrations/ にファイルが無い');
  const local = new Set(files);
  // 照合は番号だけなので、同じ番号が2つあると片方の未適用を見逃す
  const repeated = files.filter((v, i) => files.indexOf(v) !== i);
  if (repeated.length > 0) giveUp(`同じ番号のマイグレーションがある: ${repeated.join(', ')}`);
  const remote = new Set(await remoteVersions(token));

  const unapplied = [...local].filter((v) => !remote.has(v)).sort();
  // ファイルが無いのに本番に版がある = ダッシュボード直打ちか、ファイルの取り違え。
  const untracked = [...remote].filter((v) => !local.has(v)).sort();

  console.log(`check-migration-drift: ${new Set([...local, ...remote]).size} 版を照合`);

  if (unapplied.length === 0 && untracked.length === 0) {
    console.log('check-migration-drift: ズレなし');
    return;
  }

  if (unapplied.length > 0) {
    console.error('\n🔴 本番に未適用のマイグレーションがある:');
    for (const v of unapplied) console.error(`  - ${v}`);
    console.error(
      '\n  このままコードが本番に出ると、スキーマを前提にした処理が必ず失敗する。'
    );
    console.error(
      `  \`supabase projects list\` でリンク先が ${PROJECT_REF} なのを確かめてから、` +
        '`supabase db push --linked` で適用すること。'
    );
  }

  if (untracked.length > 0) {
    console.error('\n⚠️ 本番にあるがローカルにファイルが無い版:');
    for (const v of untracked) console.error(`  - ${v}`);
    console.error(
      '\n  別のブランチから適用したか、ファイルを消した・改名した可能性がある。本番の履歴に合わせてファイルを戻すこと。'
    );
  }

  console.error('');
  process.exit(1);
}

main().catch((error) => giveUp(`想定外の失敗 (${error.name})`));
