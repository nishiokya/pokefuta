-- 空の月にも対象月と空の行を返す。11位以下は本人の行だけ。
create function public.get_monthly_first_visits()
returns table (
  month_start date, public_user_id uuid,
  display_name text, place bigint, total bigint, is_me boolean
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
  )
  select m.start_day, r.public_user_id, p.display_name, r.place, r.total,
         coalesce(r.public_user_id = m.me, false)
  from months m
  left join ranked r on r.start_day = m.start_day and (r.place <= 10 or r.public_user_id = m.me)
  left join lateral public.get_public_profile(r.public_user_id) p on true
  order by m.start_day desc, r.place, r.public_user_id;
$$;
revoke all on function public.get_monthly_first_visits() from public;
grant execute on function public.get_monthly_first_visits() to anon, authenticated;
