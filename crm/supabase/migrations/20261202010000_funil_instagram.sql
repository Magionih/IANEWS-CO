-- Páginas do funil do Instagram (/7h, /sua-pauta e /midia-kit).

-- Newsletter: qualificação em 3 perguntas logo depois de assinar.
alter table public.leads
  add column if not exists momento text,
  add column if not exists temas text[],
  add column if not exists objetivo_ia text,
  add column if not exists qualificado_em timestamptz;

create or replace function public.lead_qualificar(p_email text, p_momento text, p_temas text[], p_objetivo text)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare n int; v_perfil text;
begin
  if p_momento is not null and p_momento not in ('socio','gestor','especialista','autonomo','estudante') then
    return false;
  end if;
  v_perfil := case when p_momento is null then null
                   when p_momento = 'socio' then 'empresario'
                   when p_momento = 'gestor' then 'executivo'
                   when p_momento = 'estudante' then 'estudante'
                   else 'profissional' end;
  -- Só vale na primeira hora do cadastro e uma vez (ninguém muda o perfil de outra pessoa depois).
  update leads set
    momento = p_momento,
    temas = (select array_agg(distinct left(t, 40)) from unnest(coalesce(p_temas, '{}')) t where t <> ''),
    objetivo_ia = left(nullif(trim(p_objetivo), ''), 80),
    perfil = coalesce(perfil, v_perfil),
    perfil_em = case when perfil is null and v_perfil is not null then now() else perfil_em end,
    qualificado_em = now()
  where email = lower(trim(p_email)) and qualificado_em is null
    and created_at > now() - interval '60 minutes';
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.lead_qualificar(text, text, text[], text) from public, anon, authenticated;

-- Pauta: empresa, setor, faturamento, uso de IA, áudio e opt-in da newsletter.
alter table public.pauta_leads
  add column if not exists setor text,
  add column if not exists faturamento text,
  add column if not exists uso_ia text,
  add column if not exists audio_path text,
  add column if not exists newsletter boolean not null default false,
  add column if not exists fluxo text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pautas-audio', 'pautas-audio', false, 15728640,
        array['audio/webm','audio/mp4','audio/mpeg','audio/ogg','audio/wav','audio/x-m4a','audio/aac'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Resumo da pauta para o CRM (empresa, setor, faturamento, uso de IA, Instagram e áudio).
create or replace function public.pauta_detalhes(p pauta_leads)
returns text language sql stable set search_path to 'public' as $$
  select concat_ws(E'\n',
    case when nullif(p.setor, '') is not null then 'Setor: ' || p.setor end,
    case when nullif(p.faturamento, '') is not null then 'Faturamento anual: ' || p.faturamento end,
    case when nullif(p.uso_ia, '') is not null then 'Uso de IA: ' || p.uso_ia end,
    case when nullif(p.instagram, '') is not null then 'Instagram: ' || p.instagram end,
    case when p.audio_path is not null then 'Áudio gravado no site (CRM › Pautas › ouvir).' end,
    case when p.newsletter then 'Pediu a newsletter das 7h.' end);
$$;

create or replace function public.crm_ingerir_pauta(p pauta_leads)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_emp uuid; v_pes uuid; v_art uuid; v_nome text := coalesce(nullif(trim(p.empresa), ''), p.nome);
        v_det text := pauta_detalhes(p);
begin
  if exists (select 1 from crm_negocios where pauta_lead_id = p.id)
     or exists (select 1 from crm_tarefas where chave = 'pauta:' || p.id) then
    return null;
  end if;
  v_emp := crm_achar_ou_criar_empresa(nullif(trim(p.empresa), ''), p.site,
             case when p.fluxo = 'instagram' then null else p.instagram end, null, 'pauta');
  v_pes := crm_achar_ou_criar_pessoa(p.nome, nullif(p.email, ''), p.whatsapp, null, p.linkedin, 'pauta', p.consentimento);
  perform crm_ligar_pessoa_empresa(v_emp, v_pes, nullif(p.cargo, ''));
  if p.article_slug is not null then select id into v_art from articles where slug = p.article_slug; end if;
  if p.status = 'parcial' then
    return crm_registrar_entrada(
      v_emp, v_pes, 'materia', 'Respondeu',
      'Pauta iniciada · ' || v_nome,
      'pauta', 'site', v_art,
      'Começou a pauta pelo site e parou no 1º passo. '
        || 'Chamar no WhatsApp em até 24h e pedir a história (pode ser por áudio).'
        || case when v_det <> '' then E'\n' || v_det else '' end,
      'Chamar no WhatsApp (pauta iniciada) · ' || v_nome,
      p.id, null);
  end if;
  return crm_registrar_entrada(
    v_emp, v_pes, 'materia', 'Respondeu',
    'Pauta · ' || v_nome,
    'pauta', 'site', v_art,
    'Pauta enviada pelo site (' || coalesce(p.cargo, '') || '): ' || coalesce(p.descricao, '')
      || case when p.link_noticia is not null then E'\nNotícia: ' || p.link_noticia else '' end
      || case when v_det <> '' then E'\n' || v_det else '' end,
    'Responder pauta · ' || v_nome,
    p.id, null);
end $$;

create or replace function public.crm_pauta_concluida()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare n record; v_nome text := coalesce(nullif(trim(new.empresa), ''), new.nome);
        v_det text := pauta_detalhes(new); v_emp uuid;
begin
  if not (old.status = 'parcial' and new.status = 'novo') then return null; end if;
  begin
    select id, empresa_id, pessoa_id into n from crm_negocios where pauta_lead_id = new.id limit 1;
    if n.id is null then
      perform crm_ingerir_pauta(new);
      return null;
    end if;
    v_emp := n.empresa_id;
    if v_emp is null and nullif(trim(new.empresa), '') is not null then
      v_emp := crm_achar_ou_criar_empresa(new.empresa, new.site, null, null, 'pauta');
      update crm_negocios set empresa_id = v_emp where id = n.id;
    end if;
    perform crm_ligar_pessoa_empresa(v_emp, n.pessoa_id, nullif(new.cargo, ''));
    update crm_pessoas set email = coalesce(email, nullif(new.email, '')) where id = n.pessoa_id;
    insert into crm_atividades (tipo, canal, texto, empresa_id, pessoa_id, negocio_id)
    values ('nota', 'site',
      'Pauta concluída pelo site (' || coalesce(new.cargo, '') || '): ' || new.descricao
        || case when new.link_noticia is not null then E'\nNotícia: ' || new.link_noticia else '' end
        || case when v_det <> '' then E'\n' || v_det else '' end,
      v_emp, n.pessoa_id, n.id);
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
