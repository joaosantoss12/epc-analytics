-- Tips do chat resolvidas sozinhas (função ledger, action 'chat-settle', de hora a hora): o resultado fica no próprio
-- tip (status green/red/void e result em cada jogo). Os reds saem da lista do chat; o histórico mostra tudo.

drop function if exists public.chat_feed(text, bigint, bigint, int);
create function public.chat_feed(p_room text, p_before bigint default null, p_after bigint default null, p_limit int default 50)
returns table (id bigint, user_id uuid, body text, tip jsonb, created_at timestamptz, nickname text, favorite_team text, favorite_league text, is_admin boolean, reactions jsonb, favorite_logo text)
language sql stable security definer set search_path = public as $$
  select x.id, x.user_id, x.body, x.tip, x.created_at, x.nickname,
         coalesce(x.favorite_team, f.name), case when x.favorite_team is null and f.name is not null then null else x.favorite_league end,
         x.is_admin, chat_reactions_of(x.id), case when x.favorite_team is null then f.logo end
  from (
    select m.id, m.user_id, m.body, m.tip, m.created_at, p.nickname, p.favorite_team, p.favorite_league, coalesce(p.is_admin, false) as is_admin
    from chat_messages m
    join profiles p on p.id = m.user_id
    where auth.uid() is not null and m.room = p_room
      and (p_before is null or m.id < p_before) and (p_after is null or m.id > p_after)
      and not (m.room = 'tips' and coalesce(m.tip->>'status', '') = 'red')
    order by m.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
  ) x
  left join lateral (
    select fv.name, fv.logo from favorites fv where fv.user_id = x.user_id and fv.kind = 'team' order by fv.created_at limit 1
  ) f on true
  order by x.id;
$$;
revoke all on function public.chat_feed(text, bigint, bigint, int) from public, anon;
grant execute on function public.chat_feed(text, bigint, bigint, int) to authenticated;

create or replace function public.chat_recent(p_room text)
returns table (id bigint, user_id uuid, body text, tip jsonb, created_at timestamptz, nickname text, favorite_team text, favorite_league text, is_admin boolean, reactions jsonb, favorite_logo text)
language sql stable security definer set search_path = public as $$
  select x.id, x.user_id, x.body, x.tip, x.created_at, x.nickname,
         coalesce(x.favorite_team, f.name), case when x.favorite_team is null and f.name is not null then null else x.favorite_league end,
         x.is_admin, chat_reactions_of(x.id), case when x.favorite_team is null then f.logo end
  from (
    select m.id, m.user_id, m.body, m.tip, m.created_at, p.nickname, p.favorite_team, p.favorite_league, coalesce(p.is_admin, false) as is_admin
    from chat_messages m
    join profiles p on p.id = m.user_id
    where p_room in ('chat', 'tips') and m.room = p_room
      and not (m.room = 'tips' and coalesce(m.tip->>'status', '') = 'red')
    order by m.id desc
    limit 40
  ) x
  left join lateral (
    select fv.name, fv.logo from favorites fv where fv.user_id = x.user_id and fv.kind = 'team' order by fv.created_at limit 1
  ) f on true
  order by x.id;
$$;
revoke all on function public.chat_recent(text) from public;
grant execute on function public.chat_recent(text) to anon, authenticated;

-- Histórico de todas as tips partilhadas (com os reds), por intervalo de dias (hora de Lisboa).
create or replace function public.chat_tips_history(p_from date default null, p_to date default null)
returns table (id bigint, user_id uuid, body text, tip jsonb, created_at timestamptz, nickname text, favorite_team text, favorite_league text, is_admin boolean, reactions jsonb, favorite_logo text)
language sql stable security definer set search_path = public as $$
  select x.id, x.user_id, x.body, x.tip, x.created_at, x.nickname,
         coalesce(x.favorite_team, f.name), case when x.favorite_team is null and f.name is not null then null else x.favorite_league end,
         x.is_admin, chat_reactions_of(x.id), case when x.favorite_team is null then f.logo end
  from (
    select m.id, m.user_id, m.body, m.tip, m.created_at, p.nickname, p.favorite_team, p.favorite_league, coalesce(p.is_admin, false) as is_admin
    from chat_messages m
    join profiles p on p.id = m.user_id
    where auth.uid() is not null and m.room = 'tips' and m.tip is not null
      and (p_from is null or (m.created_at at time zone 'Europe/Lisbon')::date >= p_from)
      and (p_to is null or (m.created_at at time zone 'Europe/Lisbon')::date <= p_to)
    order by m.id desc
    limit 1000
  ) x
  left join lateral (
    select fv.name, fv.logo from favorites fv where fv.user_id = x.user_id and fv.kind = 'team' order by fv.created_at limit 1
  ) f on true
  order by x.id;
$$;
revoke all on function public.chat_tips_history(date, date) from public, anon;
grant execute on function public.chat_tips_history(date, date) to authenticated;

-- De hora a hora (minuto 7). A função tem cadeado e só gasta pedidos com a quota do dia folgada.
select cron.unschedule('chat-tips-settle') where exists (select 1 from cron.job where jobname = 'chat-tips-settle');
select cron.schedule('chat-tips-settle', '7 * * * *', $cron$
  select net.http_post(
    url := 'https://lvhwobfsqizszebrksub.supabase.co/functions/v1/ledger',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imx2aHdvYmZzcWl6c3plYnJrc3ViIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMyMTg1NDIsImV4cCI6MjEwODc5NDU0Mn0.TaEa68UXllbUa5DJafqU6cB77CTBdJUAbHlGQnJTCg8"}'::jsonb,
    body := '{"action":"chat-settle"}'::jsonb,
    timeout_milliseconds := 60000
  );
$cron$);
