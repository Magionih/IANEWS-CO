-- Agente de Fechamento (fase 2): contrato nº 004/2026 preenchido, links de pagamento do Asaas,
-- baixa automática do pagamento e nota fiscal a emitir. Regras P01–P04 da especificação.
--
-- Fluxo:
--   1. CRM › Fechamento: a Renata (ou o Henrique) cola os dados do cliente; o contrato nasce como rascunho (E04).
--   2. O Henrique aprova (só admin, P03): o contrato ganha o número sequencial e o banco chama
--      /api/public/hooks/fechamento, que cria os links no Asaas (Pix com 5% e cartão em até 6x) e põe
--      um cartão na fila de Aprovações com o texto do financeiro.
--   3. "Enviei" no cartão: contrato enviado, negócio em E05, prazo de pagamento em 2 dias úteis.
--   4. Webhook do Asaas: pagamento confirmado → negócio pago (E06/E07), nota fiscal a emitir,
--      aviso urgente ao Henrique e mensagem FE-04 na fila.
-- Cortesia nunca recebe contrato nem cobrança (P02): o banco recusa.

-- 1. Contratos ----------------------------------------------------------------------------------
create table if not exists public.crm_contratos (
  id uuid primary key default gen_random_uuid(),
  numero int,
  ano int not null default extract(year from (now() at time zone 'America/Sao_Paulo'))::int,
  negocio_id uuid references public.crm_negocios(id) on delete set null,
  pessoa_id uuid references public.crm_pessoas(id) on delete set null,
  empresa_id uuid references public.crm_empresas(id) on delete set null,
  status text not null default 'rascunho'
    check (status in ('rascunho', 'aprovado', 'pronto', 'enviado', 'assinado', 'pago', 'cancelado', 'erro')),
  -- Dados do contrato (tipo DadosContrato do CRM, sem o número)
  dados jsonb not null,
  plano text,
  valor_total numeric(12, 2) not null check (valor_total > 0),
  valor_pix numeric(12, 2),
  forma_pagamento text check (forma_pagamento in ('pix_ou_cartao', 'pix', 'cartao')),
  parcelas int not null default 6 check (parcelas between 1 and 12),
  link_pix text,
  link_cartao text,
  erro text,
  vence_em date,
  aprovado_por uuid,
  aprovado_em timestamptz,
  enviado_em timestamptz,
  assinado_em timestamptz,
  pago_em timestamptz,
  cancelado_em timestamptz,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ano, numero)
);
create index if not exists crm_contratos_negocio_idx on public.crm_contratos (negocio_id);
create index if not exists crm_contratos_status_idx on public.crm_contratos (status, created_at desc);

alter table public.crm_contratos enable row level security;
drop policy if exists crm_contratos_ler on public.crm_contratos;
drop policy if exists crm_contratos_criar on public.crm_contratos;
drop policy if exists crm_contratos_editar on public.crm_contratos;
create policy crm_contratos_ler on public.crm_contratos for select using ((select public.crm_tem_acesso()));
create policy crm_contratos_criar on public.crm_contratos for insert with check ((select public.crm_tem_acesso()));
create policy crm_contratos_editar on public.crm_contratos for update using ((select public.crm_tem_acesso()));

-- Pagamentos: ligados ao contrato, um por link (Pix e cartão)
alter table public.auto_pagamentos add column if not exists contrato_id uuid references public.crm_contratos(id) on delete set null;
alter table public.auto_pagamentos add column if not exists tipo_link text;
create index if not exists auto_pagamentos_contrato_idx on public.auto_pagamentos (contrato_id);

-- 2. Notas fiscais a emitir (fila). A nota emitida continua sendo registrada em crm_notas_fiscais,
--    a tabela do Financeiro, quando o Henrique informa o número no CRM.
create table if not exists public.crm_notas_a_emitir (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid references public.crm_negocios(id) on delete set null,
  contrato_id uuid references public.crm_contratos(id) on delete set null,
  pagamento_id uuid unique references public.auto_pagamentos(id) on delete set null,
  tomador jsonb not null default '{}'::jsonb,
  valor numeric(12, 2) not null,
  forma text,
  descricao text not null,
  aliquota numeric(5, 2) not null default 6,
  status text not null default 'a_emitir' check (status in ('a_emitir', 'emitida', 'enviada', 'cancelada')),
  numero text,
  nota_fiscal_id uuid references public.crm_notas_fiscais(id) on delete set null,
  pdf_url text,
  emitida_em timestamptz,
  enviada_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.crm_notas_a_emitir enable row level security;
drop policy if exists crm_nf_ler on public.crm_notas_a_emitir;
drop policy if exists crm_nf_editar on public.crm_notas_a_emitir;
create policy crm_nf_ler on public.crm_notas_a_emitir for select using ((select public.crm_tem_acesso()));
create policy crm_nf_editar on public.crm_notas_a_emitir for update using ((select public.crm_tem_acesso()));

drop trigger if exists crm_contratos_upd on public.crm_contratos;
create trigger crm_contratos_upd before update on public.crm_contratos
  for each row execute function public.crm_tocar_updated_at();
drop trigger if exists crm_notas_a_emitir_upd on public.crm_notas_a_emitir;
create trigger crm_notas_a_emitir_upd before update on public.crm_notas_a_emitir
  for each row execute function public.crm_tocar_updated_at();

-- 3. Dias úteis (sábado e domingo fora) -------------------------------------------------------------
create or replace function public.crm_somar_dias_uteis(p_data date, p_dias int)
returns date language plpgsql immutable as $$
declare d date := p_data; n int := 0;
begin
  while n < p_dias loop
    d := d + 1;
    if extract(isodow from d) < 6 then n := n + 1; end if;
  end loop;
  return d;
end $$;

-- 4. Regras do contrato (antes de gravar) -------------------------------------------------------------
create or replace function public.crm_contratos_antes()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cat text; v_max int;
begin
  -- P02: cortesia nunca recebe contrato
  if new.negocio_id is not null then
    select categoria into v_cat from crm_negocios where id = new.negocio_id;
    if v_cat = 'cortesia' then
      raise exception 'Negócio de cortesia não recebe contrato nem cobrança (regra P02).';
    end if;
  end if;

  if tg_op = 'UPDATE' and new.status = 'aprovado' and old.status is distinct from 'aprovado' then
    -- P03: só o Henrique (admin) aprova; chamadas do servidor (sem usuário) passam
    if auth.uid() is not null and not public.crm_e_admin() then
      raise exception 'Só o Henrique (admin) aprova contrato e link de pagamento (regra P03).';
    end if;
    if old.status not in ('rascunho', 'erro') then
      raise exception 'Este contrato já foi aprovado.';
    end if;
    if new.numero is null then
      perform pg_advisory_xact_lock(hashtext('crm_contratos_numero'));
      -- Os contratos 001 a 004/2026 foram feitos à mão antes do CRM
      select coalesce(max(numero), 0) into v_max from crm_contratos where ano = new.ano;
      new.numero := greatest(v_max, case when new.ano = 2026 then 4 else 0 end) + 1;
    end if;
    new.aprovado_por := coalesce(new.aprovado_por, auth.uid());
    new.aprovado_em := now();
    new.erro := null;
  end if;

  if tg_op = 'UPDATE' and new.status = 'enviado' and old.status is distinct from 'enviado' then
    new.enviado_em := coalesce(new.enviado_em, now());
    new.vence_em := coalesce(new.vence_em,
      public.crm_somar_dias_uteis((new.enviado_em at time zone 'America/Sao_Paulo')::date, 2));
  end if;
  if tg_op = 'UPDATE' and new.status = 'assinado' and new.assinado_em is null then new.assinado_em := now(); end if;
  if tg_op = 'UPDATE' and new.status = 'cancelado' and new.cancelado_em is null then new.cancelado_em := now(); end if;

  -- Dados e número não mudam depois de enviado (o modelo nunca é reescrito: P01)
  if tg_op = 'UPDATE' and old.status in ('enviado', 'assinado', 'pago')
     and (new.dados is distinct from old.dados or new.numero is distinct from old.numero
          or new.valor_total is distinct from old.valor_total) then
    raise exception 'Contrato já enviado não pode ser alterado; cancele e gere outro.';
  end if;
  return new;
end $$;

drop trigger if exists crm_contratos_antes on public.crm_contratos;
create trigger crm_contratos_antes before insert or update on public.crm_contratos
  for each row execute function public.crm_contratos_antes();

-- 5. Efeitos do contrato (depois de gravar) ----------------------------------------------------------
create or replace function public.crm_contratos_depois()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.negocio_id is null then return new; end if;

  -- Dados recebidos: o negócio passa para "Dados do contrato" (E04)
  if tg_op = 'INSERT' then
    update crm_negocios set etapa_oficial = 'E04'
     where id = new.negocio_id and coalesce(etapa_oficial, 'E00') in ('E00', 'E01', 'E02', 'E03', 'L1', 'L2');
    insert into crm_atividades (tipo, canal, texto, negocio_id, pessoa_id, empresa_id)
    values ('sistema', 'site', 'Dados do contrato recebidos; contrato em rascunho para aprovação do Henrique.',
            new.negocio_id, new.pessoa_id, new.empresa_id);
  end if;

  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'aprovado' then
      -- O site cria os links no Asaas e o cartão de envio (/api/public/hooks/fechamento)
      perform public.call_site_hook('/api/public/hooks/fechamento', jsonb_build_object('contrato_id', new.id));
      insert into crm_atividades (tipo, canal, texto, negocio_id, pessoa_id, empresa_id)
      values ('sistema', 'site', 'Contrato nº ' || lpad(new.numero::text, 3, '0') || '/' || new.ano || ' aprovado; gerando os links de pagamento.',
              new.negocio_id, new.pessoa_id, new.empresa_id);
    elsif new.status = 'enviado' then
      update crm_negocios set etapa_oficial = 'E05', pagamento_previsto_em = coalesce(pagamento_previsto_em, new.vence_em),
             valor_proposto = coalesce(valor_proposto, new.valor_total)
       where id = new.negocio_id and pago_em is null and coalesce(etapa_oficial, 'E00') in ('E00', 'E01', 'E02', 'E03', 'E04', 'L1', 'L2');
      insert into crm_atividades (tipo, canal, texto, negocio_id, pessoa_id, empresa_id)
      values ('sistema', 'site', 'Contrato e links de pagamento enviados ao cliente. Prazo: ' || to_char(new.vence_em, 'DD/MM') || '.',
              new.negocio_id, new.pessoa_id, new.empresa_id);
    elsif new.status = 'assinado' then
      insert into crm_atividades (tipo, canal, texto, negocio_id, pessoa_id, empresa_id)
      values ('sistema', 'site', 'Contrato assinado pelo cliente (gov.br).', new.negocio_id, new.pessoa_id, new.empresa_id);
    elsif new.status = 'cancelado' then
      update auto_pagamentos set status = 'cancelado' where contrato_id = new.id and status = 'pendente';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists crm_contratos_depois on public.crm_contratos;
create trigger crm_contratos_depois after insert or update on public.crm_contratos
  for each row execute function public.crm_contratos_depois();

-- 6. "Enviei" no cartão do contrato marca o contrato como enviado ---------------------------------------
create or replace function public.crm_acao_contrato_enviada()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'contrato_link' and new.status = 'enviada' and old.status is distinct from 'enviada'
     and new.chave ~ '^contrato:[0-9a-f-]{36}$' then
    update crm_contratos set status = 'enviado'
     where id = substr(new.chave, 10)::uuid and status in ('pronto', 'aprovado');
  end if;
  return new;
end $$;

drop trigger if exists crm_acoes_contrato_enviada on public.crm_acoes_propostas;
create trigger crm_acoes_contrato_enviada after update on public.crm_acoes_propostas
  for each row execute function public.crm_acao_contrato_enviada();

-- 7. Baixa do pagamento (substitui a versão anterior, mantendo o que ela fazia) ---------------------------
create or replace function public.auto_pagamento_status(p_ref text, p_external text, p_status text, p_valor numeric, p_forma text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from auto_pagamentos
   where (p_external is not null and external_id = p_external)
      or (p_ref ~ '^[0-9a-f-]{36}$' and id = p_ref::uuid)
   limit 1;
  if v_id is null then return jsonb_build_object('ok', false, 'erro', 'cobrança não encontrada'); end if;
  update auto_pagamentos set status = p_status, forma = coalesce(p_forma, forma),
         valor = coalesce(nullif(p_valor, 0), valor), payload = p_payload,
         pago_em = case when p_status = 'pago' then coalesce(pago_em, now()) else pago_em end
   where id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.auto_pagamento_baixa()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_b uuid; c crm_contratos; v_pessoa crm_pessoas; v_nome text; v_destino text; v_canal text; v_titulo text;
begin
  if new.status = 'pago' and (old.status is distinct from 'pago') then
    update crm_negocios set status_pagamento = 'pago', valor = coalesce(valor, new.valor),
           forma_pagamento = coalesce(forma_pagamento, lower(new.forma))
     where id = new.negocio_id;
    select id into v_b from auto_briefings where negocio_id = new.negocio_id and status = 'aprovado';
    if v_b is not null then perform auto_producao_agendar(v_b); end if;
    insert into crm_atividades (tipo, canal, texto, negocio_id)
    values ('sistema', 'site', 'Pagamento confirmado (' || coalesce(new.forma, new.gateway) || ').', new.negocio_id);

    -- O outro link do mesmo negócio deixa de valer (o site desativa no Asaas)
    update auto_pagamentos set status = 'cancelado'
     where negocio_id = new.negocio_id and id <> new.id and status = 'pendente';

    if new.contrato_id is not null then
      update crm_contratos set status = 'pago', pago_em = now()
       where id = new.contrato_id and status not in ('cancelado', 'pago') returning * into c;
      if c.id is null then select * into c from crm_contratos where id = new.contrato_id; end if;
    end if;

    -- Nota fiscal a emitir (serviço de publicidade, Simples Nacional 6%)
    insert into crm_notas_a_emitir (negocio_id, contrato_id, pagamento_id, tomador, valor, forma, descricao)
    values (new.negocio_id, new.contrato_id, new.id,
            coalesce(c.dados, '{}'::jsonb) - 'conteudo' - 'condicoes_especiais',
            new.valor, new.forma,
            'Serviços de publicidade e produção de conteúdo patrocinado'
              || case when c.numero is not null then ' (Contrato nº ' || lpad(c.numero::text, 3, '0') || '/' || c.ano || ')' else '' end
              || ' na IA News.')
    on conflict (pagamento_id) do nothing;

    -- Aviso urgente ao Henrique e mensagem FE-04 para a Renata enviar
    select * into v_pessoa from crm_pessoas
     where id = coalesce(c.pessoa_id, (select pessoa_id from crm_negocios where id = new.negocio_id));
    select titulo into v_titulo from crm_negocios where id = new.negocio_id;
    v_nome := nullif(initcap(split_part(trim(coalesce(v_pessoa.nome, '')), ' ', 1)), '');
    perform public.crm_notificar('pagamento', 'Pagamento confirmado · ' || coalesce(initcap(v_pessoa.nome), v_titulo, 'cliente'),
      'R$ ' || replace(to_char(new.valor, 'FM999999990.00'), '.', ',') || ' por ' || coalesce(lower(new.forma), 'Asaas') || '. Nota fiscal na fila do Fechamento.',
      '/fechamento', 'admin', null, true, 'pagamento:' || new.id, jsonb_build_object('negocio_id', new.negocio_id));

    if v_pessoa.whatsapp is not null then v_canal := 'whatsapp'; v_destino := v_pessoa.whatsapp;
    elsif v_pessoa.email is not null then v_canal := 'email'; v_destino := v_pessoa.email;
    elsif v_pessoa.instagram is not null then v_canal := 'instagram'; v_destino := v_pessoa.instagram; end if;

    insert into crm_acoes_propostas (agente, tipo, chave, negocio_id, pessoa_id, canal, destino, mensagens,
                                     contexto, script, regras_verificadas, bloqueios, prioridade, validade)
    values ('fechamento', 'pagamento_confirmado', 'fe04:' || new.id, new.negocio_id, v_pessoa.id, v_canal, v_destino,
            array['Pagamento confirmado' || coalesce(', ' || v_nome, '') || '. Obrigada! A nota fiscal chega por aqui em seguida.'],
            'E06 · pago · ' || coalesce(new.forma, 'Asaas') || ' · confirmar o pagamento e avisar que a nota vem em seguida',
            'FE-04', array['T01', 'T04', 'V01'],
            case when v_destino is null then array['G01: lead sem WhatsApp, e-mail ou Instagram no CRM'] else '{}'::text[] end,
            95, now() + interval '3 days')
    on conflict (chave) do nothing;
  end if;
  return new;
end $$;

-- 8. Tempo real no CRM -----------------------------------------------------------------------------
do $$ begin
  begin alter publication supabase_realtime add table public.crm_contratos; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.crm_notas_a_emitir; exception when duplicate_object then null; end;
end $$;
