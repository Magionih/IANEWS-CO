-- /pauta em dois passos: o passo 1 (nome, WhatsApp e empresa) já grava o lead com status 'parcial'
-- e abre o negócio no CRM com a tarefa de chamar no WhatsApp em até 24h. Quando a pessoa conclui,
-- a mesma linha vira 'novo', o negócio ganha a história e a tarefa passa a ser "Responder pauta".

alter table public.pauta_leads drop constraint if exists pauta_leads_status_check;
alter table public.pauta_leads add constraint pauta_leads_status_check
  check (status = any (array['parcial','novo','em_contato','proposta','fechado','descartado']));

alter table public.pauta_leads drop constraint if exists pauta_leads_descricao_check;
alter table public.pauta_leads add constraint pauta_leads_descricao_check
  check (status = 'parcial' or char_length(descricao) between 30 and 800);

create or replace function public.crm_ingerir_pauta(p pauta_leads)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_emp uuid; v_pes uuid; v_art uuid; v_nome text := coalesce(nullif(trim(p.empresa), ''), p.nome);
begin
  if exists (select 1 from crm_negocios where pauta_lead_id = p.id)
     or exists (select 1 from crm_tarefas where chave = 'pauta:' || p.id) then
    return null;
  end if;
  v_emp := crm_achar_ou_criar_empresa(p.empresa, p.site, p.instagram, null, 'pauta');
  v_pes := crm_achar_ou_criar_pessoa(p.nome, nullif(p.email, ''), p.whatsapp, null, p.linkedin, 'pauta', p.consentimento);
  perform crm_ligar_pessoa_empresa(v_emp, v_pes, nullif(p.cargo, ''));
  if p.article_slug is not null then select id into v_art from articles where slug = p.article_slug; end if;
  if p.status = 'parcial' then
    return crm_registrar_entrada(
      v_emp, v_pes, 'materia', 'Respondeu',
      'Pauta iniciada · ' || v_nome,
      'pauta', 'site', v_art,
      'Começou a pauta pelo site e parou no 1º passo (nome, WhatsApp e empresa). '
        || 'Chamar no WhatsApp em até 24h e pedir a história (pode ser por áudio).',
      'Chamar no WhatsApp (pauta iniciada) · ' || v_nome,
      p.id, null);
  end if;
  return crm_registrar_entrada(
    v_emp, v_pes, 'materia', 'Respondeu',
    'Pauta · ' || v_nome,
    'pauta', 'site', v_art,
    'Pauta enviada pelo site (' || coalesce(p.cargo, '') || '): ' || coalesce(p.descricao, '')
      || case when p.link_noticia is not null then E'\nNotícia: ' || p.link_noticia else '' end,
    'Responder pauta · ' || v_nome,
    p.id, null);
end $$;

-- Aviso no sino só quando a pauta chega completa (o passo 1 sozinho vira tarefa, não alarme).
create or replace function public.crm_notif_pauta()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.status = 'parcial' then return null; end if;
  if tg_op = 'UPDATE' and old.status <> 'parcial' then return null; end if;
  perform crm_notificar('pauta',
    'Nova pauta: ' || coalesce(nullif(trim(new.empresa), ''), trim(new.nome)),
    trim(new.nome) || coalesce(' · ' || nullif(trim(new.cargo), ''), '') || '. Responda em até 2 dias úteis.',
    '/pautas', 'equipe', null, false, 'pauta:' || new.id, jsonb_build_object('pauta_id', new.id));
  return null;
end $$;

-- Conclusão da pauta iniciada: história no negócio e a próxima ação vira responder.
create or replace function public.crm_pauta_concluida()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare n record; v_nome text := coalesce(nullif(trim(new.empresa), ''), new.nome);
begin
  if not (old.status = 'parcial' and new.status = 'novo') then return null; end if;
  begin
    select id, empresa_id, pessoa_id into n from crm_negocios where pauta_lead_id = new.id limit 1;
    if n.id is null then
      perform crm_ingerir_pauta(new);
      return null;
    end if;
    perform crm_ligar_pessoa_empresa(n.empresa_id, n.pessoa_id, nullif(new.cargo, ''));
    update crm_pessoas set email = coalesce(email, nullif(new.email, '')) where id = n.pessoa_id;
    insert into crm_atividades (tipo, canal, texto, empresa_id, pessoa_id, negocio_id)
    values ('nota', 'site',
      'Pauta concluída pelo site (' || coalesce(new.cargo, '') || '): ' || new.descricao
        || case when new.link_noticia is not null then E'\nNotícia: ' || new.link_noticia else '' end,
      n.empresa_id, n.pessoa_id, n.id);
    update crm_negocios
       set titulo = 'Pauta · ' || v_nome,
           proxima_acao = 'Responder pauta · ' || v_nome,
           proxima_acao_em = current_date,
           updated_at = now()
     where id = n.id;
  exception when others then
    raise warning '[crm] pauta % concluída não atualizou o CRM: %', new.id, sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.crm_pauta_concluida() from public, anon, authenticated;

drop trigger if exists crm_notif_pauta_concluida on public.pauta_leads;
create trigger crm_notif_pauta_concluida after update of status on public.pauta_leads
  for each row execute function public.crm_notif_pauta();
drop trigger if exists crm_pauta_concluida on public.pauta_leads;
create trigger crm_pauta_concluida after update of status on public.pauta_leads
  for each row execute function public.crm_pauta_concluida();
