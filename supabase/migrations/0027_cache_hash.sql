-- Menos escrita em disco (2026-11-25): a cache guarda o hash do conteúdo. Se os dados que chegam são iguais aos
-- guardados, só o fetched_at muda (o JSON grande não volta a ser escrito). Ver _shared/cache.ts.
alter table public.api_cache add column if not exists hash text;

-- O cron do Craques está desligado desde a 0024: o histórico das execuções (22 MB) já não serve.
delete from cron.job_run_details where jobid in (select jobid from cron.job where jobname = 'craques-pool');
