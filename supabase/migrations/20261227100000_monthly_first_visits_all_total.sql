-- 月間新規訪問ランキングの各行に、全期間の公開訪問の枚数（同じ蓋は1枚）を添える。
-- 称号と同じ数え方（manhole_id のある公開訪問、撮影日時は問わない）なので、画面はこの枚数から称号も出す。
-- 返す列が変わるので作り直す。
drop function public.get_monthly_first_visits();

create function public.get_monthly_first_visits()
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
    -- 月で絞る前に、公開中の全期間から初回の撮影日時を決める。
    select v.public_user_id, v.manhole_id, min(v.shot_at) as first_at
    from public.public_user_visit_base v
    where v.manhole_id is not null and v.shot_at <= now()
    group by v.public_user_id, v.manhole_id
  ), ranked as (
    select m.start_day, f.public_user_id, count(*) as total,
           rank() over (partition by m.start_day order by count(*) desc) as place
    from first_visits f join months m
      on date_trunc('month', f.first_at at time zone 'Asia/Tokyo')::date = m.start_day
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
