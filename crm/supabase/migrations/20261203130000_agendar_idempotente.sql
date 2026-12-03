-- Agendamento do destaque: uma vez só, e também quando o pagamento é marcado à mão.
-- Achados do teste ponta a ponta (03/12):
-- 1) auto_producao_agendar não conferia se o destaque já estava agendado: chamada duas vezes, pulava
--    para a próxima vaga e mudava a data já prometida ao cliente.
-- 2) Pagamento marcado à mão no CRM (Pix fora do Asaas) não agendava nada: só a baixa do Asaas agendava.

do $$
begin
  if not exists (select 1 from pg_proc where proname = 'auto_producao_agendar_base') then
    alter function public.auto_producao_agendar(uuid) rename to auto_producao_agendar_base;
  end if;
end $$;
revoke execute on function public.auto_producao_agendar_base(uuid) from public, anon, authenticated;

create or replace function public.auto_producao_agendar(p_briefing uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pr auto_producoes%rowtype;
begin
  select * into pr from auto_producoes where briefing_id = p_briefing for update;
  if pr.status in ('agendado', 'publicado') then
    return jsonb_build_object('ok', true, 'ja_agendado', true, 'quando', pr.data_publicacao);
  end if;
  return public.auto_producao_agendar_base(p_briefing);
end $$;
revoke execute on function public.auto_producao_agendar(uuid) from public, anon;
grant execute on function public.auto_producao_agendar(uuid) to authenticated, service_role;

create or replace function public.crm_negocio_pago_agenda()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_b uuid;
begin
  if new.status_pagamento = 'pago' and old.status_pagamento is distinct from 'pago' then
    select id into v_b from auto_briefings where negocio_id = new.id and status = 'aprovado';
    if v_b is not null then perform public.auto_producao_agendar(v_b); end if;
  end if;
  return new;
end $$;

drop trigger if exists crm_negocios_pago_agenda on public.crm_negocios;
create trigger crm_negocios_pago_agenda after update of status_pagamento on public.crm_negocios
  for each row execute function public.crm_negocio_pago_agenda();

-- WhatsApp: mensagem aceita pela API e recusada depois pela Meta (status "failed") ------------------
-- Achado no teste: a Meta recusou o aviso da prévia (erro 130497, conta comercial ainda não verificada
-- para enviar a números do Brasil), mas a ação ficou como "enviada". Agora ela volta para Aprovações
-- com o motivo, o histórico ganha a nota e o aviso volta para a Fila do dia.
alter table public.crm_acoes_propostas add column if not exists wa_ids text[] not null default '{}';
create index if not exists crm_acoes_propostas_wa_ids_idx on public.crm_acoes_propostas using gin (wa_ids);

create or replace function public.crm_whatsapp_falhou(p_ids text[], p_motivo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a crm_acoes_propostas;
begin
  select * into a from crm_acoes_propostas where wa_ids && p_ids order by updated_at desc limit 1;
  if a.id is null then return jsonb_build_object('ok', true, 'acao', null); end if;
  update crm_acoes_propostas
     set status = 'pendente', enviado_em = null,
         bloqueios = array_append(array(select b from unnest(bloqueios) b where b not like 'Envio:%'),
                                  'Envio: a Meta não entregou (' || left(coalesce(p_motivo, ''), 200) || '). Envie pelo celular.'),
         updated_at = now()
   where id = a.id;
  if a.chave like 'fila:%' then
    update auto_fila set status = 'pendente', enviado_em = null where id = split_part(a.chave, ':', 2)::uuid;
  end if;
  if a.pessoa_id is not null then
    insert into crm_atividades (tipo, canal, texto, pessoa_id, negocio_id)
    values ('sistema', 'whatsapp', 'WhatsApp não entregou a mensagem anterior: ' || left(coalesce(p_motivo, ''), 300), a.pessoa_id, a.negocio_id);
  end if;
  return jsonb_build_object('ok', true, 'acao', a.id);
end $$;
revoke execute on function public.crm_whatsapp_falhou(text[], text) from public, anon, authenticated;
grant execute on function public.crm_whatsapp_falhou(text[], text) to service_role;

-- O aviso da prévia do cliente de teste foi recusado assim (03/12, 06:15): volta para Aprovações
update crm_acoes_propostas
   set status = 'pendente', enviado_em = null,
       bloqueios = array['Envio: a Meta não entregou (Business account is restricted from messaging users in this country). Envie pelo celular.']
 where id = '8f3b6302-9e39-4f8d-b4b9-4348c9478caa' and status = 'enviada';
update auto_fila set status = 'pendente', enviado_em = null
 where negocio_id = 'f410e3bc-ac98-45ec-a560-4c58b7f327aa' and passo = 'previa';
