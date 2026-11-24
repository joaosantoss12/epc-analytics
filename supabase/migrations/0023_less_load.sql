-- Menos carga na base de dados (2026-11-24, muita gente ao mesmo tempo no plano pequeno):
-- 1) Avisos ao vivo dos bots desligados: o Realtime em alert_hits era o que mais tempo gastava na base de dados.
--    Para voltar a ligar: alter publication supabase_realtime add table public.alert_hits;
-- 2) O cron do Craques (constrói a base de jogadores aos poucos) passa de cada minuto para cada 5 minutos.
do $$
begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'alert_hits') then
    alter publication supabase_realtime drop table public.alert_hits;
  end if;
end $$;

select cron.alter_job(jobid, schedule := '*/5 * * * *') from cron.job where jobname = 'craques-pool';
