-- 撮影日時が写真から取れなかった記録を、月間新規訪問の集計から外す。
-- 写真に撮影日時が無いと、投稿画面は送信時刻を撮影日時にする（src/app/upload/page.tsx）。
-- その記録は撮影日時と投稿日時の差が2分以内になるので、それを「撮影日時なし」とみなす。
-- ふたごとの初回の訪問がそれなら、そのふたは新規に数えない（後の訪問を初回の代わりにしない）。
-- 累計枚数（all_total、称号と同じ数え方）は変えない。
create or replace function public.get_monthly_first_visits()
returns table (
  month_start date, public_user_id uuid,
  display_name text, place bigint, total bigint, all_total bigint, is_me boolean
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
           v.public_user_id, v.manhole_id, v.shot_at as first_at,
           abs(extract(epoch from (v.created_at - v.shot_at))) < 120 as undated
    from public.public_user_visit_base v
    where v.manhole_id is not null and v.shot_at <= now()
    order by v.public_user_id, v.manhole_id, v.shot_at, v.created_at
  ), ranked as (
    select m.start_day, f.public_user_id, count(*) as total,
           rank() over (partition by m.start_day order by count(*) desc) as place
    from first_visits f join months m
      on date_trunc('month', f.first_at at time zone 'Asia/Tokyo')::date = m.start_day
    where not f.undated
    group by m.start_day, f.public_user_id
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
         coalesce(s.public_user_id = s.me, false)
  from shown s
  left join all_totals a on a.public_user_id = s.public_user_id
  left join lateral public.get_public_profile(s.public_user_id) p on true
  order by s.start_day desc, s.place, s.public_user_id;
$$;
revoke all on function public.get_monthly_first_visits() from public;
grant execute on function public.get_monthly_first_visits() to anon, authenticated;
