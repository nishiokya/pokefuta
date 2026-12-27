-- 月間新規訪問ランキングに、アイコンと SNS を出すための列を足す。
-- x_url / instagram_url は get_public_profile() と同じ公開プロフィールの値（公開ページにも出ている）。
-- photo_id は、アイコンを選んでいない人の代わりに出す写真。その月に新規に数えたふた（公開訪問）の写真から選ぶ。
-- 返り値の列が変わるので作り直す。集計（順位・枚数・撮影日時なしの除外）は 20261227120000 と同じ。
drop function if exists public.get_monthly_first_visits();
create function public.get_monthly_first_visits()
returns table (
  month_start date, public_user_id uuid,
  display_name text, place bigint, total bigint, all_total bigint, is_me boolean,
  x_url text, instagram_url text, photo_id uuid
) language sql stable security definer set search_path = '' as $$
  with context as (
    select date_trunc('month', now() at time zone 'Asia/Tokyo')::date as start_day,
           (select id from public.app_user where auth_uid = auth.uid()) as me
  ), months as (
    select start_day, me from context
    union all
    select (start_day - interval '1 month')::date, me from context
  ), first_visits as (
    -- 月で絞る前に、公開中の全期間から初回の訪問を決める。
    select distinct on (v.public_user_id, v.manhole_id)
           v.public_user_id, v.manhole_id, v.id as visit_id, v.shot_at as first_at,
           abs(extract(epoch from (v.created_at - v.shot_at))) < 120 as undated
    from public.public_user_visit_base v
    where v.manhole_id is not null and v.shot_at <= now()
    order by v.public_user_id, v.manhole_id, v.shot_at, v.created_at
  ), month_firsts as (
    -- その月に新規に数えた訪問。
    select m.start_day, f.public_user_id, f.visit_id, f.first_at
    from first_visits f join months m
      on date_trunc('month', f.first_at at time zone 'Asia/Tokyo')::date = m.start_day
    where not f.undated
  ), ranked as (
    select mf.start_day, mf.public_user_id, count(*) as total,
           rank() over (partition by mf.start_day order by count(*) desc) as place
    from month_firsts mf
    group by mf.start_day, mf.public_user_id
  ), shown as (
    select m.start_day, m.me, r.public_user_id, r.place, r.total
    from months m
    left join ranked r on r.start_day = m.start_day and (r.place <= 10 or r.public_user_id = m.me)
  ), all_totals as (
    -- 表に出る人だけ数える。
    select v.public_user_id, count(distinct v.manhole_id) as all_total
    from public.public_user_visit_base v
    where v.manhole_id is not null
      and v.public_user_id in (select s.public_user_id from shown s)
    group by v.public_user_id
  )
  select s.start_day, s.public_user_id, p.display_name, s.place, s.total, a.all_total,
         coalesce(s.public_user_id = s.me, false), p.x_url, p.instagram_url, ph.id
  from shown s
  left join all_totals a on a.public_user_id = s.public_user_id
  left join lateral public.get_public_profile(s.public_user_id) p on true
  -- アイコンを選んでいない人の代わりの写真。その月に新規に数えたふたの写真から、蓋の写真を優先して一番新しい1枚。
  left join lateral (
    select ph.id
    from month_firsts mf
    join public.photo ph on ph.visit_id = mf.visit_id
    where mf.start_day = s.start_day and mf.public_user_id = s.public_user_id
    order by ph.is_landscape asc, mf.first_at desc, ph.created_at desc nulls last, ph.id desc
    limit 1
  ) ph on true
  order by s.start_day desc, s.place, s.public_user_id;
$$;
revoke all on function public.get_monthly_first_visits() from public;
grant execute on function public.get_monthly_first_visits() to anon, authenticated;
