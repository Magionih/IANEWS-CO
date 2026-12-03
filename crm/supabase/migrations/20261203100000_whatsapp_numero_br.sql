-- WhatsApp: o mesmo celular brasileiro chega em formatos diferentes.
-- A Meta entrega muitos números sem o 9 da frente (55 31 9196-7995), e o CRM guarda com ou sem
-- DDI e com ou sem o 9 (31 99196-7995). A comparação pelos últimos 11 dígitos não reconhecia que
-- era a mesma pessoa: cada mensagem recebida criava um contato novo, sem o negócio, e o Copiloto
-- respondia sem o histórico. Agora tudo compara pela chave DDD + 8 últimos dígitos.

create or replace function public.crm_tel_chave(p text)
returns text language sql immutable parallel safe set search_path = public as $$
  with d as (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as g),
       l as (select case when g ~ '^55\d{10,11}$' then substr(g, 3) else g end as g from d)
  select case
           when g = '' then null
           when length(g) in (10, 11) then left(g, 2) || right(g, 8)
           else g
         end
    from l
$$;
grant execute on function public.crm_tel_chave(text) to authenticated, service_role;

create index if not exists crm_pessoas_tel_chave_idx on public.crm_pessoas (public.crm_tel_chave(whatsapp))
  where whatsapp is not null;

-- Qual contato usar quando há mais de um com o mesmo número: o que tem negócio aberto, depois o mais antigo.
create or replace function public.crm_pessoa_por_telefone(p_telefone text)
returns uuid language sql stable security definer set search_path = public as $$
  select p.id
    from crm_pessoas p
   where public.crm_tel_chave(p.whatsapp) = public.crm_tel_chave(p_telefone)
   order by exists (select 1 from crm_negocios n where n.pessoa_id = p.id and n.ativo) desc, p.created_at
   limit 1
$$;
revoke execute on function public.crm_pessoa_por_telefone(text) from public, anon;
grant execute on function public.crm_pessoa_por_telefone(text) to authenticated, service_role;

-- Mensagem recebida (webhook da YCloud)
create or replace function public.auto_whatsapp_recebido(p_telefone text, p_nome text, p_texto text, p_msg_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_dig text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  v_pes uuid; v_neg uuid; v_emp uuid; v_dono uuid; v_novo boolean := false;
begin
  if length(v_dig) < 10 then raise exception 'Telefone inválido.'; end if;
  if exists (select 1 from crm_atividades where texto like '%[wa:' || p_msg_id || ']%') then
    return jsonb_build_object('ok', true, 'repetida', true);
  end if;
  v_pes := public.crm_pessoa_por_telefone(v_dig);
  if v_pes is null then
    insert into crm_pessoas (nome, whatsapp, origem) values (coalesce(nullif(trim(p_nome), ''), '+' || v_dig), '+' || v_dig, 'whatsapp')
    returning id into v_pes;
    v_novo := true;
  end if;
  select n.id, n.empresa_id, n.dono_id into v_neg, v_emp, v_dono from crm_negocios n join crm_etapas e on e.id = n.etapa_id
   where n.pessoa_id = v_pes and n.ativo and e.tipo = 'aberta' order by n.updated_at desc limit 1;
  insert into crm_atividades (tipo, canal, texto, pessoa_id, negocio_id, empresa_id)
  values ('mensagem_recebida', 'whatsapp', left(coalesce(p_texto, ''), 3000) || ' [wa:' || coalesce(p_msg_id, '') || ']', v_pes, v_neg, v_emp);
  return jsonb_build_object('ok', true, 'pessoa_id', v_pes, 'negocio_id', v_neg, 'novo', v_novo, 'dono_id', v_dono);
end $$;

-- Mensagem enviada pelo celular (eco da coexistência)
create or replace function public.crm_whatsapp_eco(p_telefone text, p_texto text, p_msg_id text, p_nome text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_dig text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  v_pes uuid; v_neg uuid; v_emp uuid;
begin
  if length(v_dig) < 10 then raise exception 'Telefone inválido.'; end if;
  if p_msg_id is not null and exists (select 1 from crm_atividades where texto like '%[wa:' || p_msg_id || ']%') then
    return jsonb_build_object('ok', true, 'repetida', true);
  end if;
  v_pes := public.crm_pessoa_por_telefone(v_dig);
  if v_pes is null then
    insert into crm_pessoas (nome, whatsapp, origem)
    values (coalesce(nullif(trim(p_nome), ''), '+' || v_dig), '+' || v_dig, 'whatsapp') returning id into v_pes;
  end if;
  -- A mensagem que o próprio CRM mandou pela API já está registrada: não duplica.
  if exists (
       select 1 from crm_atividades a where a.pessoa_id = v_pes and a.canal = 'whatsapp' and a.tipo = 'mensagem_enviada'
          and a.created_at > now() - interval '30 minutes'
          and regexp_replace(a.texto, '\s*\[(wa|agente):[^\]]*\]', '', 'g') = coalesce(p_texto, '')) then
    return jsonb_build_object('ok', true, 'repetida', true);
  end if;
  select n.id, n.empresa_id into v_neg, v_emp from crm_negocios n join crm_etapas e on e.id = n.etapa_id
   where n.pessoa_id = v_pes and n.ativo and e.tipo = 'aberta' order by n.updated_at desc limit 1;
  insert into crm_atividades (tipo, canal, texto, pessoa_id, negocio_id, empresa_id)
  values ('mensagem_enviada', 'whatsapp', left(coalesce(p_texto, ''), 3000) || ' [wa:' || coalesce(p_msg_id, '') || ']', v_pes, v_neg, v_emp);
  return jsonb_build_object('ok', true, 'pessoa_id', v_pes, 'negocio_id', v_neg);
end $$;
revoke execute on function public.crm_whatsapp_eco(text, text, text, text) from public, anon, authenticated;
grant execute on function public.crm_whatsapp_eco(text, text, text, text) to service_role;

-- Contatos duplicados criados pelo webhook desde que a YCloud entrou (03/12): as mensagens voltam
-- para o contato original e o duplicado sai. Só mexe em contatos criados pelo próprio webhook.
do $$
declare r record;
begin
  for r in
    select d.id as dup, public.crm_pessoa_por_telefone(d.whatsapp) as orig
      from crm_pessoas d
     where d.origem = 'whatsapp' and d.created_at >= '2026-12-03'
       and not exists (select 1 from crm_negocios n where n.pessoa_id = d.id)
  loop
    if r.orig is not null and r.orig <> r.dup then
      update crm_atividades set pessoa_id = r.orig,
             negocio_id = coalesce(negocio_id, (select n.id from crm_negocios n join crm_etapas e on e.id = n.etapa_id
                                                 where n.pessoa_id = r.orig and n.ativo and e.tipo = 'aberta'
                                                 order by n.updated_at desc limit 1))
       where pessoa_id = r.dup;
      update crm_acoes_propostas set pessoa_id = r.orig where pessoa_id = r.dup;
      update crm_tarefas set pessoa_id = r.orig where pessoa_id = r.dup;
      begin
        delete from crm_pessoas where id = r.dup;
      exception when foreign_key_violation then
        null; -- ligado a outra coisa (inscrição, menção): fica, já sem as mensagens
      end;
    end if;
  end loop;
end $$;

-- Importação de planilhas: a mesma comparação de número (sem duplicar quem já está no CRM)
create or replace function public.crm_importar_leads(p_lista uuid, p_linhas jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  l jsonb; res jsonb := '[]'::jsonb;
  v_nome text; v_emp_nome text; v_ig text; v_wa text; v_email text; v_site text; v_seg int; v_cargo text; v_gancho text;
  v_pes uuid; v_emp uuid; v_neg uuid; v_novo boolean; v_situacao text; v_funil text := 'materia';
  n_novos int := 0; n_exist int := 0; n_ign int := 0; v_lista crm_listas_prospeccao;
begin
  if not crm_tem_acesso() then raise exception 'Acesso restrito'; end if;
  select * into v_lista from crm_listas_prospeccao where id = p_lista;
  if v_lista.id is null then raise exception 'Lista não encontrada.'; end if;
  if jsonb_array_length(coalesce(p_linhas, '[]'::jsonb)) > 500 then raise exception 'Envie no máximo 500 linhas por vez.'; end if;

  for l in select * from jsonb_array_elements(coalesce(p_linhas, '[]'::jsonb)) loop
    v_nome := nullif(left(regexp_replace(trim(coalesce(l->>'nome', '')), '\s+', ' ', 'g'), 200), '');
    v_emp_nome := nullif(left(trim(coalesce(l->>'empresa', '')), 200), '');
    v_ig := lower(trim(coalesce(l->>'instagram', '')));
    v_ig := regexp_replace(v_ig, '^(https?://)?(www\.)?instagram\.com/', '');
    v_ig := regexp_replace(v_ig, '^@+', '');
    v_ig := regexp_replace(v_ig, '[/?#].*$', '');
    v_ig := nullif(regexp_replace(v_ig, '[^a-z0-9._]', '', 'g'), '');
    v_wa := regexp_replace(coalesce(l->>'whatsapp', ''), '\D', '', 'g');
    if length(v_wa) in (10, 11) then v_wa := '55' || v_wa; end if;
    v_wa := case when length(v_wa) between 12 and 15 then '+' || v_wa else null end;
    v_email := nullif(lower(trim(coalesce(l->>'email', ''))), '');
    if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_email := null; end if;
    v_site := nullif(left(trim(coalesce(l->>'site', '')), 300), '');
    v_seg := nullif(regexp_replace(coalesce(l->>'seguidores', ''), '\D', '', 'g'), '')::int;
    v_cargo := nullif(left(trim(coalesce(l->>'cargo', '')), 120), '');
    v_gancho := nullif(left(trim(coalesce(l->>'gancho', '')), 400), '');
    v_pes := null; v_emp := null; v_neg := null; v_novo := false; v_situacao := null;

    if v_nome is null and v_ig is null and v_wa is null and v_email is null then
      res := res || jsonb_build_object('linha', l->>'_linha', 'situacao', 'ignorado', 'motivo', 'linha sem nome nem contato');
      n_ign := n_ign + 1; continue;
    end if;

    -- Deduplicar por WhatsApp, Instagram e e-mail
    select id into v_pes from crm_pessoas p
     where (v_wa is not null and public.crm_tel_chave(p.whatsapp) = public.crm_tel_chave(v_wa))
        or (v_ig is not null and lower(p.instagram) = v_ig)
        or (v_email is not null and lower(p.email) = v_email)
     order by exists (select 1 from crm_negocios n where n.pessoa_id = p.id and n.ativo) desc, p.created_at limit 1;

    -- Bloqueios
    if exists (select 1 from crm_bloqueios b
                where (v_pes is not null and b.pessoa_id = v_pes)
                   or (b.contato is not null and lower(b.contato) in (coalesce(v_ig, '-'), coalesce('@' || v_ig, '-'), coalesce(v_email, '-'))
                       or public.crm_tel_chave(b.contato) = public.crm_tel_chave(v_wa))) then
      res := res || jsonb_build_object('linha', l->>'_linha', 'nome', v_nome, 'situacao', 'ignorado', 'motivo', 'bloqueado');
      n_ign := n_ign + 1; continue;
    end if;

    if v_pes is not null then
      -- Já é cliente? (pago ou publicado: não repetir oferta, V05)
      if exists (select 1 from crm_negocios n where n.pessoa_id = v_pes and (n.status_pagamento = 'pago' or n.publicado_em is not null)) then
        res := res || jsonb_build_object('linha', l->>'_linha', 'nome', v_nome, 'situacao', 'ignorado', 'motivo', 'já é cliente');
        n_ign := n_ign + 1; continue;
      end if;
      -- Já em negociação? (negócio ativo fora de Novo, Sem resposta e Perdido)
      if exists (select 1 from crm_negocios n join crm_etapas e on e.id = n.etapa_id
                  where n.pessoa_id = v_pes and n.ativo and e.tipo = 'aberta'
                    and e.nome not in ('Novo', 'Sem resposta', 'Remarketing')) then
        res := res || jsonb_build_object('linha', l->>'_linha', 'nome', v_nome, 'situacao', 'existente', 'motivo', 'já em conversa no CRM');
        n_exist := n_exist + 1; continue;
      end if;
      update crm_pessoas set
        whatsapp = coalesce(whatsapp, v_wa), instagram = coalesce(instagram, v_ig), email = coalesce(email, v_email),
        seguidores_instagram = coalesce(v_seg, seguidores_instagram), cargo = coalesce(cargo, v_cargo)
       where id = v_pes;
    else
      begin
        insert into crm_pessoas (nome, whatsapp, instagram, email, seguidores_instagram, cargo, origem)
        values (coalesce(v_nome, '@' || v_ig, v_email, v_wa), v_wa, v_ig, v_email, v_seg, v_cargo, 'lista')
        returning id into v_pes;
        v_novo := true;
      exception when unique_violation then
        select id into v_pes from crm_pessoas where lower(email) = v_email limit 1;
      end;
    end if;

    if v_emp_nome is not null then
      select id into v_emp from crm_empresas where lower(trim(nome)) = lower(v_emp_nome) limit 1;
      if v_emp is null then
        insert into crm_empresas (nome, site, origem) values (v_emp_nome, v_site, 'lista') returning id into v_emp;
      elsif v_site is not null then
        update crm_empresas set site = coalesce(site, v_site) where id = v_emp;
      end if;
    end if;

    -- Negócio aberto em Novo, Sem resposta ou Remarketing: reaproveita e liga à lista
    select n.id into v_neg from crm_negocios n join crm_etapas e on e.id = n.etapa_id
     where n.pessoa_id = v_pes and n.ativo and e.tipo = 'aberta' order by n.updated_at desc limit 1;
    if v_neg is not null then
      update crm_negocios set lista_id = p_lista, gancho = coalesce(v_gancho, gancho), empresa_id = coalesce(empresa_id, v_emp)
       where id = v_neg;
      v_situacao := 'atualizado';
      n_exist := n_exist + 1;
    else
      insert into crm_negocios (titulo, funil_id, pessoa_id, empresa_id, origem, canal_origem, tipo, categoria,
                                categoria_pendente, lista_id, gancho, tabela_preco)
      values (left(coalesce(v_nome, '@' || v_ig, v_email, 'Lead') || coalesce(' · ' || v_emp_nome, ''), 300), v_funil, v_pes, v_emp,
              'lista', case when v_lista.canal_preferido = 'auto' then null else v_lista.canal_preferido end,
              'destaque_pago', 'pago', coalesce(v_seg, 0) > 50000, p_lista, v_gancho, '2026-12')
      returning id into v_neg;
      v_situacao := 'novo';
      n_novos := n_novos + 1;
    end if;

    res := res || jsonb_build_object('linha', l->>'_linha', 'nome', v_nome, 'situacao', v_situacao,
                                     'motivo', case when coalesce(v_seg, 0) > 50000 then 'mais de 50 mil seguidores: decidir pago ou cortesia' end,
                                     'negocio_id', v_neg);
  end loop;

  update crm_listas_prospeccao
     set total = total + jsonb_array_length(coalesce(p_linhas, '[]'::jsonb)),
         novos = novos + n_novos, existentes = existentes + n_exist, ignorados = ignorados + n_ign
   where id = p_lista;

  if exists (select 1 from crm_negocios where lista_id = p_lista and categoria_pendente) then
    perform public.crm_notificar('prospeccao', 'Lista ' || v_lista.nome || ': decidir pago ou cortesia',
      'Há leads com mais de 50 mil seguidores. Eles só entram na prospecção depois da sua decisão.',
      '/prospeccao', 'admin', null, false, 'lista-cortesia:' || p_lista, '{}'::jsonb);
  end if;
  return jsonb_build_object('novos', n_novos, 'existentes', n_exist, 'ignorados', n_ign, 'linhas', res);
end $$;
revoke execute on function public.crm_importar_leads(uuid, jsonb) from public, anon;
grant execute on function public.crm_importar_leads(uuid, jsonb) to authenticated;

-- Arquivos pelo WhatsApp oficial --------------------------------------------------------------------
-- 1) O que o lead manda (foto, PDF, áudio) fica no bucket privado whatsapp-midia; a equipe abre pelo CRM.
insert into storage.buckets (id, name, public, file_size_limit)
values ('whatsapp-midia', 'whatsapp-midia', false, 26214400)
on conflict (id) do nothing;

drop policy if exists "crm le midia do whatsapp" on storage.objects;
create policy "crm le midia do whatsapp" on storage.objects for select to authenticated
  using (bucket_id = 'whatsapp-midia' and public.crm_tem_acesso());

-- 2) O que a Renata manda (apresentação, planos, briefing): PDFs no bucket privado materiais, pasta
--    whatsapp/, enviados por link assinado de 30 minutos. Sem o PDF lá, a ação volta para a equipe.
insert into storage.buckets (id, name, public, file_size_limit)
values ('materiais', 'materiais', false, 26214400)
on conflict (id) do nothing;

insert into auto_config (chave, valor) values ('whatsapp_arquivos', jsonb_build_object(
  'apresentacao',      jsonb_build_object('caminho', 'whatsapp/IA-News-Midia-Kit-2026.pdf',               'nome', 'IA News - Mídia Kit 2026.pdf'),
  'midia_kit',         jsonb_build_object('caminho', 'whatsapp/IA-News-Midia-Kit-2026.pdf',               'nome', 'IA News - Mídia Kit 2026.pdf'),
  'planos',            jsonb_build_object('caminho', 'whatsapp/IA-News-Planos-2026.pdf',                  'nome', 'IA News - Planos 2026.pdf'),
  'briefing',          jsonb_build_object('caminho', 'whatsapp/IA-News-Briefing-Destaque.pdf',            'nome', 'IA News - Briefing.pdf'),
  'briefing_cortesia', jsonb_build_object('caminho', 'whatsapp/IA-News-Briefing-Destaque-Cortesia.pdf',   'nome', 'IA News - Briefing.pdf')
))
on conflict (chave) do nothing;
