// 本番に接続せず、一時的な PostgreSQL に公開ビューとプロフィールの最小構成を作る。
// npm install --prefix /tmp/monthly-test @electric-sql/pglite@0.6.4
// NODE_PATH=/tmp/monthly-test/node_modules node --test tests/monthly-first-visits.test.cjs
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const test = require('node:test');

test('月間初訪問の集計、同率10位、本人だけの順位、先月への再訪、累計枚数', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
  create table public.app_user(id uuid primary key,auth_uid uuid,display_name text,x_url text,instagram_url text);
  create table visits(public_user_id uuid,manhole_id integer,shot_at timestamptz,is_public boolean default true,created_at timestamptz default '2000-01-01',id uuid default gen_random_uuid());
  create table public.photo(id uuid primary key default gen_random_uuid(),visit_id uuid,is_landscape boolean not null default false,created_at timestamptz);
  create view public.public_user_visit_base as select * from visits where is_public;
  create function public.get_public_profile(uuid) returns table(display_name text,x_url text,instagram_url text) language sql as $$select display_name,x_url,instagram_url from public.app_user where id=$1$$;
  insert into app_user select md5(i::text)::uuid,md5('auth'||i)::uuid,'user'||i from generate_series(1,13) i;
  `);
  await db.exec(fs.readFileSync('supabase/migrations/20261226160000_monthly_first_visits.sql','utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/20261227100000_monthly_first_visits_all_total.sql','utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/20261227120000_monthly_first_visits_exclude_undated.sql','utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/20261228100000_monthly_first_visits_icons.sql','utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/20261229120000_monthly_first_visits_keep_onsite.sql','utf8'));
  const get = async (previous = false) => (await db.query(`
    select * from public.get_monthly_first_visits()
    where month_start = (date_trunc('month', now() at time zone 'Asia/Tokyo') - interval '${previous ? 1 : 0} month')::date
    order by place, public_user_id
  `)).rows;
  await db.exec('set role anon');
  assert.equal((await get())[0].place,null);
  assert.equal((await get(true))[0].place, null);
  await db.exec(`reset role;
  set time zone 'Asia/Tokyo';
  -- 13人、10位は2人。全件再訪しても枚数は変わらない。
  insert into visits select md5(i::text)::uuid,j,date_trunc('month',now()) from generate_series(1,13) i,generate_series(1,case when i=11 then 4 else 14-i end) j;
  insert into visits select * from visits;
  insert into visits select md5('1')::uuid,14,date_trunc('month',now())-interval '1 second',true
  union all select md5('1')::uuid,14,now(),true
  union all select md5('1')::uuid,15,now(),false
  union all select md5('1')::uuid,16,now()+interval '2 days',true
  union all select md5('1')::uuid,null,now(),true
  union all select md5('1')::uuid,1,date_trunc('month',now())-interval '1 second',false;
  set time zone 'America/New_York';
  set role anon;`);
  let rows=await get();
  assert.equal(rows.length,11);
  assert.equal(rows[0].total,13);
  // 累計は称号と同じ数え方: 公開中で蓋のある訪問を全期間（未来の撮影日時も含む）、同じ蓋は1枚。非公開は数えない。
  assert.equal(rows[0].all_total,15);
  assert.equal(rows[10].all_total,4);
  assert.equal(rows[10].place,10);
  const last = await get(true);
  assert.equal(last.length, 1);
  assert.equal(last[0].place, 1);
  assert.equal(last[0].total, 1);
  assert.equal(last[0].display_name, 'user1');
  await db.exec("reset role; select set_config('test.uid',md5('auth13'),false); set role authenticated");
  assert.equal((await get()).at(-1).is_me,true);
  assert.equal((await get()).at(-1).place,13);
  assert.equal((await get()).at(-1).all_total,1);
  assert.equal((await get(true))[0].is_me, false);
});

test('撮影日時が取れなかった記録は新規に数えず、撮ってすぐ投稿した記録は数える', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql as $$select null::uuid$$;
  create table public.app_user(id uuid primary key,auth_uid uuid,display_name text,x_url text,instagram_url text);
  create table visits(public_user_id uuid,manhole_id integer,shot_at timestamptz,is_public boolean default true,created_at timestamptz default '2000-01-01',id uuid default gen_random_uuid());
  create table public.photo(id uuid primary key default gen_random_uuid(),visit_id uuid,is_landscape boolean not null default false,created_at timestamptz);
  create view public.public_user_visit_base as select * from visits where is_public;
  create function public.get_public_profile(uuid) returns table(display_name text,x_url text,instagram_url text) language sql as $$select display_name,x_url,instagram_url from public.app_user where id=$1$$;
  insert into app_user values (md5('a')::uuid,null,'a'),(md5('b')::uuid,null,'b');
  `);
  for (const f of ['20261226160000_monthly_first_visits', '20261227100000_monthly_first_visits_all_total', '20261227120000_monthly_first_visits_exclude_undated', '20261228100000_monthly_first_visits_icons', '20261229120000_monthly_first_visits_keep_onsite']) {
    await db.exec(fs.readFileSync(`supabase/migrations/${f}.sql`, 'utf8'));
  }
  await db.exec(`
  set time zone 'Asia/Tokyo';
  -- a: ふた1〜3は撮影日時なし（送信時刻の代用でミリ秒付き。投稿の1秒前、119秒前、投稿の1秒後）。
  insert into visits values
    (md5('a')::uuid,1,date_trunc('month',now())+interval '0.123 second',true,date_trunc('month',now())+interval '1.123 seconds'),
    (md5('a')::uuid,2,date_trunc('month',now())+interval '0.123 second',true,date_trunc('month',now())+interval '119.123 seconds'),
    (md5('a')::uuid,3,date_trunc('month',now())+interval '1.123 seconds',true,date_trunc('month',now())+interval '0.123 second'),
  -- a: ふた4は差が2分ちょうどなので数える。
    (md5('a')::uuid,4,date_trunc('month',now())+interval '0.123 second',true,date_trunc('month',now())+interval '120.123 seconds'),
  -- a: ふた5は先月の初回が撮影日時なし。今月の撮影日時ありの再訪も新規に数えない。
    (md5('a')::uuid,5,date_trunc('month',now())-interval '1 day'+interval '0.123 second',true,date_trunc('month',now())-interval '1 day'+interval '1 second'),
    (md5('a')::uuid,5,date_trunc('month',now())+interval '1 day',true,'2000-01-01'),
  -- a: ふた6は現地で撮って98秒後に投稿（写真の撮影日時は秒ちょうど）。数える。
    (md5('a')::uuid,6,date_trunc('month',now())+interval '37 seconds',true,date_trunc('month',now())+interval '134.610787 seconds'),
  -- b: 撮影日時ありの2枚。
    (md5('b')::uuid,1,date_trunc('month',now()),true,'2000-01-01'),
    (md5('b')::uuid,2,date_trunc('month',now()),true,'2000-01-01');
  set role anon;`);
  const rows = (await db.query(`
    select * from public.get_monthly_first_visits()
    where month_start = date_trunc('month', now() at time zone 'Asia/Tokyo')::date
    order by place, display_name
  `)).rows;
  assert.deepEqual(rows.map((r) => [r.display_name, Number(r.place), Number(r.total), Number(r.all_total)]), [
    // 累計と称号は撮影日時の有無を問わない。
    ['a', 1, 2, 6],
    ['b', 1, 2, 2],
  ]);
  const last = (await db.query(`
    select * from public.get_monthly_first_visits()
    where month_start = (date_trunc('month', now() at time zone 'Asia/Tokyo') - interval '1 month')::date
  `)).rows;
  assert.equal(last.length, 1);
  assert.equal(last[0].place, null);
});

test('アイコンの代わりの写真と SNS', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql as $$select null::uuid$$;
  create table public.app_user(id uuid primary key,auth_uid uuid,display_name text,x_url text,instagram_url text);
  create table visits(public_user_id uuid,manhole_id integer,shot_at timestamptz,is_public boolean default true,created_at timestamptz default '2000-01-01',id uuid default gen_random_uuid());
  create table public.photo(id uuid primary key default gen_random_uuid(),visit_id uuid,is_landscape boolean not null default false,created_at timestamptz);
  create view public.public_user_visit_base as select * from visits where is_public;
  create function public.get_public_profile(uuid) returns table(display_name text,x_url text,instagram_url text) language sql as $$select display_name,x_url,instagram_url from public.app_user where id=$1$$;
  insert into app_user values (md5('a')::uuid,null,'a','https://x.com/a',null),(md5('b')::uuid,null,'b',null,'https://instagram.com/b');
  `);
  for (const f of ['20261226160000_monthly_first_visits', '20261227100000_monthly_first_visits_all_total', '20261227120000_monthly_first_visits_exclude_undated', '20261228100000_monthly_first_visits_icons', '20261229120000_monthly_first_visits_keep_onsite']) {
    await db.exec(fs.readFileSync(`supabase/migrations/${f}.sql`, 'utf8'));
  }
  await db.exec(`
  set time zone 'Asia/Tokyo';
  insert into visits values
    (md5('a')::uuid,1,date_trunc('month',now()),true,'2000-01-01','00000000-0000-0000-0000-0000000000a1'),
    (md5('a')::uuid,2,date_trunc('month',now())+interval '1 hour',true,'2000-01-01','00000000-0000-0000-0000-0000000000a2'),
    -- 先月の訪問と非公開の訪問の写真は使わない
    (md5('a')::uuid,3,date_trunc('month',now())-interval '1 day',true,'2000-01-01','00000000-0000-0000-0000-0000000000a3'),
    (md5('a')::uuid,4,date_trunc('month',now())+interval '2 hours',false,'2000-01-01','00000000-0000-0000-0000-0000000000a4'),
    (md5('b')::uuid,1,date_trunc('month',now()),true,'2000-01-01','00000000-0000-0000-0000-0000000000b1');
  insert into public.photo values
    ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1',false,now()),
    -- 一番新しい訪問だが風景だけ。蓋の写真を優先する
    ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2',true,now()),
    ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a3',false,now()),
    ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-0000000000a4',false,now());
  set role anon;`);
  const rows = (await db.query(`
    select * from public.get_monthly_first_visits()
    where month_start = date_trunc('month', now() at time zone 'Asia/Tokyo')::date
    order by place, display_name
  `)).rows;
  assert.deepEqual(rows.map((r) => [r.display_name, r.x_url, r.instagram_url, r.photo_id]), [
    ['a', 'https://x.com/a', null, '00000000-0000-0000-0000-000000000001'],
    // 写真の無い人は null
    ['b', null, 'https://instagram.com/b', null],
  ]);
});
