-- Rotinas dos agentes comerciais (pg_cron → site). Horários em UTC (Brasília = UTC-3).
-- Nenhuma rotina envia mensagem: todas gravam propostas na fila de aprovação ou avisos.
select cron.unschedule(jobname) from cron.job
 where jobname in ('ianews-agente-copiloto', 'ianews-agente-followup', 'ianews-agente-posvenda', 'ianews-agente-posvenda-tarde', 'ianews-agente-vespera');

-- Copiloto: a cada 10 minutos, das 8h às 21h, propõe resposta para quem escreveu e está sem retorno
select cron.schedule('ianews-agente-copiloto', '*/10 11-23 * * *',
  $$select public.call_site_hook('/api/public/hooks/agentes', '{"agente":"copiloto","lote":5}')$$);

-- Follow-up: das 8h às 9h50, de segunda a sábado, monta a fila do dia (6 por rodada, limites por canal)
select cron.schedule('ianews-agente-followup', '*/10 11-12 * * 1-6',
  $$select public.call_site_hook('/api/public/hooks/agentes', '{"agente":"followup","lote":6}')$$);

-- Pós-venda: 9h e 15h30 (aviso no ar, D+7, certificado, indicações, próxima oferta)
select cron.schedule('ianews-agente-posvenda', '0 12 * * *',
  $$select public.call_site_hook('/api/public/hooks/agentes', '{"agente":"posvenda","lote":10}')$$);
select cron.schedule('ianews-agente-posvenda-tarde', '30 18 * * *',
  $$select public.call_site_hook('/api/public/hooks/agentes', '{"agente":"posvenda","lote":10}')$$);

-- Publicação: conferência da véspera às 18h
select cron.schedule('ianews-agente-vespera', '0 21 * * *',
  $$select public.call_site_hook('/api/public/hooks/agentes', '{"agente":"vespera"}')$$);
