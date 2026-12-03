-- WhatsApp oficial (YCloud, coexistência) e prospecção por planilha.
--
-- WhatsApp: o site recebe da YCloud as mensagens que chegam e as que a equipe envia pelo app do
-- celular (ecos) e registra tudo no CRM em tempo real. Em Aprovações, "Enviar pelo WhatsApp" manda
-- pela API oficial quando o lead escreveu nas últimas 24 horas (regra da Meta); fora disso, a equipe
-- envia pelo celular e o eco registra sozinho.
--
-- Prospecção: só de listas que o Henrique sobe no CRM. A importação faz a triagem (duplicado,
-- bloqueado, cliente, em negociação, cortesia acima de 50 mil seguidores com decisão do Henrique) e o
-- agente de prospecção prepara o primeiro contato em Aprovações. "Enviei" leva o negócio para Contatado.

-- 1. Integrações (estado visível no CRM) e segredos (só o servidor lê) -----------------------------
create table if not exists public.crm_integracoes (
  nome text primary key,
  ativo boolean not null default false,
  detalhes jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
alter table public.crm_integracoes enable row level security;
drop policy if exists crm_integracoes_ler on public.crm_integracoes;
create policy crm_integracoes_ler on public.crm_integracoes for select using ((select public.crm_tem_acesso()));

create table if not exists public.integracoes_segredos (
  nome text primary key,
  valor text not null,
  atualizado_em timestamptz not null default now()
);
alter table public.integracoes_segredos enable row level security; -- sem políticas: só service_role
revoke all on public.integracoes_segredos from anon, authenticated;

-- 2. Mensagem enviada pelo app do celular (eco da coexistência) -------------------------------------
create or replace function public.crm_whatsapp_eco(p_telefone text, p_texto text, p_msg_id text, p_nome text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_dig text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  v_pes uuid; v_neg uuid; v_emp uuid;
begin
  if length(v_dig) < 10 then return jsonb_build_object('ok', false, 'erro', 'telefone inválido'); end if;
  if p_msg_id is not null and exists (select 1 from crm_atividades where texto like '%[wa:' || p_msg_id || ']%') then
    return jsonb_build_object('ok', true, 'repetida', true);
  end if;
  select id into v_pes from crm_pessoas
   where right(regexp_replace(coalesce(whatsapp, ''), '\D', '', 'g'), 11) = right(v_dig, 11)
   order by updated_at desc limit 1;
  if v_pes is null then
    insert into crm_pessoas (nome, whatsapp, origem)
    values (coalesce(nullif(trim(p_nome), ''), '+' || v_dig), '+' || v_dig, 'whatsapp') returning id into v_pes;
  end if;
  -- Já registrada pelo "Enviei" das Aprovações (mesmo texto nos últimos 30 minutos)?
  if length(trim(coalesce(p_texto, ''))) >= 12 and exists (
       select 1 from crm_atividades a where a.pessoa_id = v_pes and a.canal = 'whatsapp' and a.tipo = 'mensagem_enviada'
          and a.created_at > now() - interval '30 minutes'
          and position(left(trim(p_texto), 60) in a.texto) > 0) then
    return jsonb_build_object('ok', true, 'repetida', true, 'pessoa_id', v_pes);
  end if;
  select n.id, n.empresa_id into v_neg, v_emp from crm_negocios n join crm_etapas e on e.id = n.etapa_id
   where n.pessoa_id = v_pes and n.ativo and e.tipo <> 'perdida' order by n.updated_at desc limit 1;
  insert into crm_atividades (tipo, canal, texto, pessoa_id, negocio_id, empresa_id)
  values ('mensagem_enviada', 'whatsapp', left(coalesce(p_texto, ''), 3000) || ' [wa:' || coalesce(p_msg_id, '') || ']', v_pes, v_neg, v_emp);
  if v_neg is not null then update crm_negocios set ultimo_toque_em = now() where id = v_neg; end if;
  return jsonb_build_object('ok', true, 'pessoa_id', v_pes, 'negocio_id', v_neg);
end $$;
revoke execute on function public.crm_whatsapp_eco(text, text, text, text) from public, anon, authenticated;
grant execute on function public.crm_whatsapp_eco(text, text, text, text) to service_role;

-- Janela de 24 h: o lead escreveu pelo WhatsApp nas últimas 24 horas?
create or replace function public.crm_whatsapp_janela_aberta(p_pessoa uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from crm_atividades
                  where pessoa_id = p_pessoa and canal = 'whatsapp' and tipo = 'mensagem_recebida'
                    and created_at > now() - interval '23 hours 50 minutes');
$$;
grant execute on function public.crm_whatsapp_janela_aberta(uuid) to authenticated, service_role;

-- 3. "Enviar pelo WhatsApp" em Aprovações: o banco chama o site, que envia pela API -------------------
create or replace function public.crm_acao_aprovada_whatsapp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'aprovada' and old.status is distinct from 'aprovada' and new.canal = 'whatsapp'
     and exists (select 1 from crm_integracoes where nome = 'whatsapp_oficial' and ativo) then
    perform public.call_site_hook('/api/public/hooks/whatsapp-enviar', jsonb_build_object('acao_id', new.id));
  end if;
  return new;
end $$;
drop trigger if exists crm_acoes_aprovada_whatsapp on public.crm_acoes_propostas;
create trigger crm_acoes_aprovada_whatsapp after update on public.crm_acoes_propostas
  for each row execute function public.crm_acao_aprovada_whatsapp();

create or replace function public.crm_acao_aprovar(p_id uuid, p_mensagens text[] default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not crm_tem_acesso() then raise exception 'Acesso restrito'; end if;
  update crm_acoes_propostas
     set status = 'aprovada', mensagens = coalesce(p_mensagens, mensagens),
         motivo = case when p_mensagens is not null and p_mensagens <> mensagens then 'editada pela equipe' else motivo end,
         aprovado_por = auth.uid(), aprovado_em = now()
   where id = p_id and status in ('pendente', 'editada');
  if not found then raise exception 'Ação já tratada.'; end if;
end $$;
revoke execute on function public.crm_acao_aprovar(uuid, text[]) from public, anon;
grant execute on function public.crm_acao_aprovar(uuid, text[]) to authenticated;

-- crm_acao_enviada: também aceita a chamada do servidor (envio pela API) e move a prospecção
create or replace function public.crm_acao_enviada(p_id uuid, p_mensagens text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  a crm_acoes_propostas;
  editada boolean;
  v_contatado uuid;
begin
  if auth.uid() is not null and not crm_tem_acesso() then raise exception 'Acesso restrito'; end if;
  if auth.uid() is null and coalesce(auth.role(), '') <> 'service_role' then raise exception 'Acesso restrito'; end if;
  select * into a from crm_acoes_propostas where id = p_id for update;
  if a.id is null then raise exception 'Ação não encontrada'; end if;
  if a.status not in ('pendente', 'aprovada', 'editada') then raise exception 'Ação já tratada (%).', a.status; end if;
  editada := p_mensagens is not null and p_mensagens <> a.mensagens;

  update crm_acoes_propostas
     set status = 'enviada',
         mensagens = coalesce(p_mensagens, mensagens),
         motivo = case when editada then 'editada pela equipe' else motivo end,
         aprovado_por = coalesce(auth.uid(), aprovado_por), aprovado_em = coalesce(aprovado_em, now()), enviado_em = now()
   where id = p_id;

  if a.pessoa_id is not null and a.tipo <> 'alerta_interno' then
    insert into crm_atividades (tipo, canal, texto, pessoa_id, negocio_id, autor_id)
    values ('mensagem_enviada', a.canal,
            array_to_string(coalesce(p_mensagens, a.mensagens), E'\n\n') || E'\n[agente: ' || a.agente || ' · ' || coalesce(a.script, a.tipo) || ']',
            a.pessoa_id, a.negocio_id, coalesce(auth.uid(), a.aprovado_por));
  end if;

  if a.negocio_id is not null then
    if a.tipo = 'followup' then
      update crm_negocios set toques_followup = toques_followup + 1, ultimo_toque_em = now(),
             etapa_oficial = case when a.script = 'FU-99' then 'L2' else etapa_oficial end
       where id = a.negocio_id;
    elsif a.tipo = 'prospeccao' then
      select e.id into v_contatado from crm_negocios n join crm_etapas e on e.funil_id = n.funil_id
       where n.id = a.negocio_id and e.nome = 'Contatado' and e.ativo limit 1;
      update crm_negocios set etapa_id = coalesce(v_contatado, etapa_id), ultimo_toque_em = now()
       where id = a.negocio_id;
    elsif a.tipo = 'aviso_no_ar' then
      update crm_posvenda set aviso_no_ar_em = now() where negocio_id = a.negocio_id;
    elsif a.tipo = 'posvenda_numeros' then
      update crm_posvenda set d7_enviado_em = now() where negocio_id = a.negocio_id;
    elsif a.tipo = 'posvenda_certificado' then
      update crm_posvenda set certificado_enviado_em = now() where negocio_id = a.negocio_id;
    elsif a.tipo = 'posvenda_indicacao' then
      update crm_posvenda set indicacao_pedida_em = now() where negocio_id = a.negocio_id;
    elsif a.tipo = 'posvenda_oferta' then
      update crm_posvenda set oferta_enviada_em = now() where negocio_id = a.negocio_id;
    end if;
  end if;
end $$;
revoke execute on function public.crm_acao_enviada(uuid, text[]) from public, anon;
grant execute on function public.crm_acao_enviada(uuid, text[]) to authenticated, service_role;

-- 4. Listas de prospecção ---------------------------------------------------------------------------
create table if not exists public.crm_listas_prospeccao (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) between 1 and 120),
  arquivo text,
  canal_preferido text not null default 'auto' check (canal_preferido in ('auto', 'instagram', 'email', 'whatsapp')),
  status text not null default 'ativa' check (status in ('ativa', 'pausada', 'encerrada')),
  total int not null default 0,
  novos int not null default 0,
  existentes int not null default 0,
  ignorados int not null default 0,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.crm_listas_prospeccao enable row level security;
drop policy if exists crm_listas_ler on public.crm_listas_prospeccao;
drop policy if exists crm_listas_criar on public.crm_listas_prospeccao;
drop policy if exists crm_listas_editar on public.crm_listas_prospeccao;
create policy crm_listas_ler on public.crm_listas_prospeccao for select using ((select public.crm_tem_acesso()));
create policy crm_listas_criar on public.crm_listas_prospeccao for insert with check ((select public.crm_tem_acesso()));
create policy crm_listas_editar on public.crm_listas_prospeccao for update using ((select public.crm_tem_acesso()));
drop trigger if exists crm_listas_upd on public.crm_listas_prospeccao;
create trigger crm_listas_upd before update on public.crm_listas_prospeccao
  for each row execute function public.crm_tocar_updated_at();

alter table public.crm_negocios add column if not exists lista_id uuid references public.crm_listas_prospeccao(id) on delete set null;
alter table public.crm_negocios add column if not exists gancho text;
alter table public.crm_negocios add column if not exists categoria_pendente boolean not null default false;
alter table public.crm_pessoas add column if not exists cargo text;
create index if not exists crm_negocios_lista_idx on public.crm_negocios (lista_id) where lista_id is not null;

-- Importa um lote de linhas da planilha com triagem. Cada linha: nome, empresa, instagram, whatsapp,
-- email, site, seguidores, cargo, gancho. Devolve o resultado por linha.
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
     where (v_wa is not null and right(regexp_replace(coalesce(p.whatsapp, ''), '\D', '', 'g'), 11) = right(v_wa, 11))
        or (v_ig is not null and lower(p.instagram) = v_ig)
        or (v_email is not null and lower(p.email) = v_email)
     order by p.updated_at desc limit 1;

    -- Bloqueios
    if exists (select 1 from crm_bloqueios b
                where (v_pes is not null and b.pessoa_id = v_pes)
                   or (b.contato is not null and lower(b.contato) in (coalesce(v_ig, '-'), coalesce('@' || v_ig, '-'), coalesce(v_email, '-'))
                       or right(regexp_replace(coalesce(b.contato, ''), '\D', '', 'g'), 11) = right(coalesce(v_wa, 'x'), 11))) then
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

-- Decisão do Henrique para quem tem mais de 50 mil seguidores (regra C01)
create or replace function public.crm_decidir_categoria(p_negocio uuid, p_categoria text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not crm_e_admin() then raise exception 'Só o Henrique decide entre pago e cortesia.'; end if;
  if p_categoria not in ('pago', 'cortesia') then raise exception 'Categoria inválida.'; end if;
  update crm_negocios
     set categoria = p_categoria, categoria_pendente = false,
         tipo = case when p_categoria = 'cortesia' then 'destaque_cortesia' else 'destaque_pago' end,
         cortesia_aprovada_por = case when p_categoria = 'cortesia' then auth.uid() end,
         cortesia_aprovada_em = case when p_categoria = 'cortesia' then now() end
   where id = p_negocio;
end $$;
revoke execute on function public.crm_decidir_categoria(uuid, text) from public, anon;
grant execute on function public.crm_decidir_categoria(uuid, text) to authenticated;

-- Candidatos ao primeiro contato: leads de listas ativas, em Novo, sem contato enviado e sem ação pendente
create or replace function public.agente_prospeccao_candidatos(p_limite integer default 40)
returns table (
  negocio_id uuid, pessoa_id uuid, nome text, empresa text, categoria text, gancho text, cargo text,
  instagram text, whatsapp text, email text, site text, seguidores integer, canal_preferido text, lista text
) language sql stable security definer set search_path = public as $$
  select n.id, p.id, p.nome, e.nome, n.categoria, n.gancho, p.cargo,
         p.instagram, p.whatsapp, p.email, e.site, p.seguidores_instagram, coalesce(n.canal_origem, l.canal_preferido), l.nome
    from crm_negocios n
    join crm_listas_prospeccao l on l.id = n.lista_id and l.status = 'ativa'
    join crm_pessoas p on p.id = n.pessoa_id
    join crm_etapas et on et.id = n.etapa_id
    left join crm_empresas e on e.id = n.empresa_id
   where n.ativo and et.nome = 'Novo' and not n.categoria_pendente
     and not exists (select 1 from crm_bloqueios b where b.pessoa_id = p.id)
     and not exists (select 1 from crm_atividades a where a.pessoa_id = p.id
                      and a.tipo in ('mensagem_enviada', 'email') and a.created_at > now() - interval '60 days')
     and not exists (select 1 from crm_acoes_propostas ap where ap.negocio_id = n.id and ap.status in ('pendente', 'aprovada', 'editada'))
     and not exists (select 1 from crm_acoes_propostas ap where ap.negocio_id = n.id and ap.tipo = 'prospeccao' and ap.status = 'descartada'
                      and ap.updated_at > now() - interval '30 days')
   order by n.created_at
   limit greatest(1, least(p_limite, 200));
$$;
revoke execute on function public.agente_prospeccao_candidatos(integer) from public, anon, authenticated;
grant execute on function public.agente_prospeccao_candidatos(integer) to service_role;

-- 5. Rotinas -------------------------------------------------------------------------------------------
-- Prospecção: dias úteis, das 8h às 11h50 (Brasília), lotes de 6 a cada 10 minutos (limites por canal no site)
select cron.unschedule(jobid) from cron.job where jobname = 'ianews-agente-prospeccao';
select cron.schedule('ianews-agente-prospeccao', '*/10 11-14 * * 1-5',
  $$select public.call_site_hook('/api/public/hooks/agentes', '{"agente":"prospeccao","lote":6}')$$);

-- 6. Tempo real no CRM ---------------------------------------------------------------------------------
do $$ begin
  begin alter publication supabase_realtime add table public.crm_listas_prospeccao; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.crm_integracoes; exception when duplicate_object then null; end;
end $$;
