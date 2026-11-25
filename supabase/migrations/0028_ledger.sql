-- Registo global das previsões (de todos, não por utilizador): a base para medir os motores e a IA a sério.
--
-- Duas espécies de linhas:
--  · source = 'snap': fotografia de TODOS os mercados com odds de um jogo por começar (prob. do modelo, prob. do
--    mercado sem margem, odd). Não há escolha de quem vê, por isso serve para aprender quanto peso dar ao modelo
--    contra o mercado em cada família de mercados (ledger_weights) e comparar a calibração dos dois.
--  · as outras fontes (value, pre, hardcore, ia-pre, ia, …): a 1.ª vez que cada tip apareceu a alguém, com a odd
--    dessa altura e (na IA) a força. Dão a taxa de acerto, o ROI a stake fixa e o CLV por fonte e por força.
--
-- A 1.ª escrita ganha (chave fixture+source+key, sem updates do cliente). As linhas entram pela função `ledger`
-- (service role) e são liquidadas no servidor com o resultado final do jogo, não pelo que cada cliente diz.

create table if not exists public.ledger (
  fixture bigint not null,
  source text not null,
  key text not null,
  league int,
  kickoff timestamptz,
  family text not null,
  minute int,
  q real not null check (q > 0 and q < 1),
  model real check (model is null or (model > 0 and model < 1)),
  market real check (market is null or (market > 0 and market < 1)),
  odd real check (odd is null or (odd > 1 and odd < 1000)),
  strength text,
  settle jsonb,
  outcome text not null default 'open' check (outcome in ('open', 'won', 'lost', 'void')),
  oc real,
  pc real,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  primary key (fixture, source, key)
);

create index if not exists ledger_open_idx on public.ledger (kickoff) where outcome = 'open';
create index if not exists ledger_family_idx on public.ledger (family) where source = 'snap' and outcome in ('won', 'lost');

alter table public.ledger enable row level security;
drop policy if exists ledger_read on public.ledger;
create policy ledger_read on public.ledger for select to authenticated using (true);

-- Peso do modelo por família de mercados, aprendido com as fotografias liquidadas.
create table if not exists public.ledger_weights (
  family text primary key,
  w real not null,
  n int not null,
  ll_model real,
  ll_market real,
  ll_blend real,
  updated_at timestamptz not null default now()
);
alter table public.ledger_weights enable row level security;
drop policy if exists ledger_weights_read on public.ledger_weights;
create policy ledger_weights_read on public.ledger_weights for select to anon, authenticated using (true);

-- Procura em grelha (0, 0,05, …, 1) o peso w que minimiza a log-loss de sigmoid(w·logit(modelo) + (1−w)·logit(mercado)).
-- ll_model = só o modelo (w = 1), ll_market = só o mercado (w = 0). A app ainda puxa w para o valor de partida
-- enquanto houver poucos jogos (n / (n + 300)).
create or replace function public.refresh_ledger_weights() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from ledger_weights where true;
  insert into ledger_weights (family, w, n, ll_model, ll_market, ll_blend, updated_at)
  with s as (
    select family,
      (outcome = 'won') as y,
      ln(least(greatest(model, 0.01), 0.99) / (1 - least(greatest(model, 0.01), 0.99))) as lm,
      ln(least(greatest(market, 0.01), 0.99) / (1 - least(greatest(market, 0.01), 0.99))) as lk
    from ledger
    where source = 'snap' and outcome in ('won', 'lost') and model is not null and market is not null
  ), g as (
    select s.family, gw.w, count(*) as n,
      -avg(case when s.y then -ln(1 + exp(-(gw.w * s.lm + (1 - gw.w) * s.lk)))
                else -ln(1 + exp(gw.w * s.lm + (1 - gw.w) * s.lk)) end) as ll
    from s cross join (select generate_series(0, 20) / 20.0 as w) gw
    group by s.family, gw.w
  ), best as (
    select distinct on (family) family, w, n, ll from g order by family, ll asc
  )
  select b.family, b.w, b.n,
    (select ll from g where g.family = b.family and g.w = 1),
    (select ll from g where g.family = b.family and g.w = 0),
    b.ll, now()
  from best b
  where b.n >= 30;
end $$;
revoke all on function public.refresh_ledger_weights() from public, anon, authenticated;

-- Resumo por fonte e força (só tips mostradas, sem as fotografias). ROI a stake fixa sobre a odd da 1.ª vez;
-- CLV = odd / odd de fecho − 1 (só onde há odd de fecho).
create or replace view public.ledger_summary with (security_invoker = true) as
select source,
  coalesce(strength, '') as strength,
  count(*) filter (where outcome in ('won', 'lost')) as n,
  avg((outcome = 'won')::int) filter (where outcome in ('won', 'lost')) as hit,
  avg(q) filter (where outcome in ('won', 'lost')) as avg_q,
  count(*) filter (where outcome in ('won', 'lost') and odd > 1) as n_odd,
  avg(case when outcome = 'won' then odd - 1 else -1 end) filter (where outcome in ('won', 'lost') and odd > 1) as roi,
  count(*) filter (where oc > 1 and odd > 1) as n_clv,
  avg(odd / oc - 1) filter (where oc > 1 and odd > 1) as clv,
  count(*) filter (where outcome = 'open') as open
from public.ledger
where source <> 'snap'
group by 1, 2;
grant select on public.ledger_summary to authenticated;

-- Liquida de 30 em 30 min (a função tem cadeado e só gasta pedidos com a quota do dia folgada) e reaprende os pesos
-- uma vez por dia. Mesmo padrão que o 0010: a chave pública (anon) só passa o gateway.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.unschedule('ledger-settle') where exists (select 1 from cron.job where jobname = 'ledger-settle');
select cron.schedule('ledger-settle', '*/30 * * * *', $$
  select net.http_post(
    url := 'https://lvhwobfsqizszebrksub.supabase.co/functions/v1/ledger',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imx2aHdvYmZzcWl6c3plYnJrc3ViIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMyMTg1NDIsImV4cCI6MjEwODc5NDU0Mn0.TaEa68UXllbUa5DJafqU6cB77CTBdJUAbHlGQnJTCg8"}'::jsonb,
    body := '{"action":"settle"}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);

select cron.unschedule('ledger-weights') where exists (select 1 from cron.job where jobname = 'ledger-weights');
select cron.schedule('ledger-weights', '17 5 * * *', $$ select public.refresh_ledger_weights(); $$);
