-- Craques: o pool de jogadores avança sozinho a cada minuto, sem esperar que alguém abra o jogo. Chama a ação
-- `poolTick` da função `game` com a chave pública (anon), que só passa o gateway; o passo usa o mesmo cadeado e os
-- mesmos tetos de pedidos à API-Football (POOL_DAILY, metade do plano, mínimo que resta) que o `state`.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.unschedule('craques-pool') where exists (select 1 from cron.job where jobname = 'craques-pool');
select cron.schedule('craques-pool', '* * * * *', $$
  select net.http_post(
    url := 'https://lvhwobfsqizszebrksub.supabase.co/functions/v1/game',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imx2aHdvYmZzcWl6c3plYnJrc3ViIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMyMTg1NDIsImV4cCI6MjEwODc5NDU0Mn0.TaEa68UXllbUa5DJafqU6cB77CTBdJUAbHlGQnJTCg8"}'::jsonb,
    body := '{"action":"poolTick"}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);
