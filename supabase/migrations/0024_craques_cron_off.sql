-- Craques e Carreira passaram para outro sítio: o cron que construía a base de jogadores deixa de correr.
-- Fica só desativado (para voltar: select cron.alter_job(jobid, active := true) from cron.job where jobname = 'craques-pool';)
select cron.alter_job(jobid, active := false) from cron.job where jobname = 'craques-pool';
