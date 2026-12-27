-- 公開の写真付き訪問を単位にする。削除・取消済みは含まない。集計値だけを返す。
with posts as (
  select v.id, v.user_id, v.created_at
  from public.visit v
  where v.is_public and exists (select 1 from public.photo p where p.visit_id = v.id)
), reactions as (
  select l.visit_id, l.user_id as sender, p.user_id as recipient, l.created_at
  from public.visit_like l join posts p on p.id = l.visit_id
  where l.user_id <> p.user_id
), firsts as (
  select distinct on (user_id) * from posts order by user_id, created_at, id
), cohort as (
  select exists (select 1 from reactions r where r.visit_id = f.id
    and r.created_at < f.created_at + interval '7 days') as liked,
    exists (select 1 from posts p where p.user_id = f.user_id
      and p.created_at >= f.created_at + interval '7 days'
      and p.created_at < f.created_at + interval '30 days') as returned
  from firsts f where f.created_at <= now() - interval '30 days'
)
select now() as measured_at,
  (select count(*) from public.visit_like) as all_likes,
  (select count(*) from public.visit_like where created_at >= now() - interval '30 days') as all_30d,
  (select count(*) from public.visit_like where created_at >= now() - interval '7 days') as all_7d,
  (select count(distinct user_id) from public.visit_like) as all_senders,
  (select count(*) from posts) as posts, (select count(*) from firsts) as authors,
  count(*) as others_likes, count(distinct sender) as senders, count(distinct recipient) as recipients,
  count(distinct visit_id) as liked_posts,
  count(*) filter (where created_at >= now() - interval '30 days') as others_30d,
  count(*) filter (where created_at >= now() - interval '7 days') as others_7d,
  (select count(*) from cohort where liked) as liked_first,
  (select count(*) from cohort where liked and returned) as liked_returned,
  (select count(*) from cohort where not liked) as unliked_first,
  (select count(*) from cohort where not liked and returned) as unliked_returned
from reactions;
