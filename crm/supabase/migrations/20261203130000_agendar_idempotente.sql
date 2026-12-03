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
