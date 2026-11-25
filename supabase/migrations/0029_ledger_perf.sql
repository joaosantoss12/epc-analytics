-- Histórico real das tips sugeridas (motor e IA; nunca as apostas dos utilizadores nem as fotografias 'snap'):
-- taxa de acerto e ROI por mercado (tipo + lado: "cantos mais", "golos menos", …), por faixa de probabilidade e por liga.
-- Só entram grupos com pelo menos 50 tips liquidadas nos últimos 120 dias (amostra mínima, e um mercado travado volta
-- a ser testado quando o histórico mau envelhece). O motor (app) e a IA (função ai-tips) leem daqui.

create or replace function public.ledger_group(family text, key text) returns text
language sql immutable as $$
  select family || coalesce(':' || case
    when key ~ '(^|_)over_' then 'over'
    when key ~ '(^|_)under_' then 'under'
    when key = 'btts_yes' then 'yes'
    when key = 'btts_no' then 'no'
    when family in ('1x2', 'dc') then key
  end, '')
$$;

create or replace function public.ledger_band(q real) returns text
language sql immutable as $$
  select case when q < 0.4 then '<40' when q < 0.55 then '40-55' when q < 0.7 then '55-70' when q < 0.85 then '70-85' else '85+' end
$$;

create table if not exists public.ledger_perf (
  -- 'motor-pre', 'motor-live', 'ia-pre', 'ia-live'
  scope text not null,
  grp text not null,
  -- '' = todas as faixas
  band text not null default '',
  -- 0 = todas as ligas
  league int not null default 0,
  n int not null,
  hit real not null,
  avg_q real not null,
  n_odd int not null,
  roi real,
  roi_se real,
  updated_at timestamptz not null default now(),
  primary key (scope, grp, band, league)
);
alter table public.ledger_perf enable row level security;
drop policy if exists ledger_perf_read on public.ledger_perf;
create policy ledger_perf_read on public.ledger_perf for select to anon, authenticated using (true);
grant select on public.ledger_perf to anon, authenticated;

create or replace function public.refresh_ledger_perf() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from ledger_perf where true;
  insert into ledger_perf (scope, grp, band, league, n, hit, avg_q, n_odd, roi, roi_se, updated_at)
  with t as (
    select
      (case when source like 'ia%' then 'ia' else 'motor' end) || (case when coalesce(minute, 0) > 0 or source like '%live%' then '-live' else '-pre' end) as scope,
      ledger_group(family, key) as grp,
      ledger_band(q) as band,
      coalesce(league, 0) as league,
      (outcome = 'won')::int as y,
      q,
      case when odd > 1 then (case when outcome = 'won' then odd - 1 else -1 end) end as ret
    from ledger
    where source <> 'snap' and outcome in ('won', 'lost') and coalesce(kickoff, created_at) > now() - interval '120 days'
  ), g as (
    select scope, grp, band, 0 as league, y, q, ret from t
    union all select scope, grp, '', league, y, q, ret from t where league > 0
    union all select scope, grp, '', 0, y, q, ret from t
  )
  select scope, grp, band, league, count(*), avg(y), avg(q), count(ret), avg(ret),
    stddev_samp(ret) / sqrt(nullif(count(ret), 0)), now()
  from g
  group by scope, grp, band, league
  having count(*) >= 50;
end $$;
revoke all on function public.refresh_ledger_perf() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.unschedule('ledger-perf') where exists (select 1 from cron.job where jobname = 'ledger-perf');
select cron.schedule('ledger-perf', '37 */6 * * *', $$ select public.refresh_ledger_perf(); $$);
