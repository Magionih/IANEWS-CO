-- Agentes comerciais, fase 1: etapa oficial única, categoria (pago/cortesia), fila de aprovação,
-- autonomia por tipo de ação, agenda com horário único, pós-venda e bloqueios.
-- Especificação: "IA News | Estratégia e especificação das automações comerciais" (03/12/2026).
-- Tudo aditivo: nenhuma coluna ou linha existente é apagada.

-- 1. Etapas oficiais (E00 a E14, laterais L1 a L5)
create table if not exists public.crm_etapas_oficiais (
  codigo text primary key,
  nome text not null,
  etiqueta_whatsapp text,
  sla_horas integer,
  dono text not null,
  acao_vencimento text,
  ordem integer not null
);

insert into public.crm_etapas_oficiais (codigo, nome, etiqueta_whatsapp, sla_horas, dono, acao_vencimento, ordem) values
  ('E00', 'Novo', null, 48, 'renata', 'Entra na fila de prospecção do dia', 0),
  ('E01', 'Convite enviado', '0 CONVITE ENVIADO', 72, 'agente_followup', 'Toque de follow-up', 1),
  ('E02', 'Em conversa', '0 EM CONVERSA', 1, 'renata', 'Alerta de resposta atrasada', 2),
  ('E03', 'Proposta enviada', '0 EM NEGOCIAÇÃO', 72, 'agente_followup', 'Toque de follow-up', 3),
  ('E04', 'Dados do contrato', '1 FECHAMENTO', 24, 'renata', 'Lembrete ao lead', 4),
  ('E05', 'Contrato e link enviados', '1 FECHAMENTO', 24, 'henrique', 'Lembrete ao lead e alerta ao Henrique', 5),
  ('E06', 'Pago', '6 AGUARDANDO MATERIAL', 24, 'henrique', 'Alerta de nota pendente', 6),
  ('E07', 'Aguardando material', '6 AGUARDANDO MATERIAL', 48, 'agente_followup', 'Lembrete do briefing', 7),
  ('E08', 'Faltam informações', '2 FALTAM FOTOS', 48, 'agente_followup', 'Lembrete do item que falta', 8),
  ('E09', 'Em produção', '1 PRODUZIR MATÉRIA', 24, 'redacao', 'Alerta de prévia atrasada', 9),
  ('E10', 'Em validação', '3 EM VALIDAÇÃO', 24, 'agente_followup', 'Pergunta sobre ajustes', 10),
  ('E11', 'Aprovada, a agendar', '4 APROVADO AGENDAR', 24, 'agente_publicacao', 'Alerta ao Henrique', 11),
  ('E12', 'Agendada', '5 AGENDADA', null, 'agente_publicacao', 'Conferência na véspera', 12),
  ('E13', 'Publicada', '7 PUBLICADA', 720, 'agente_posvenda', 'Próximo toque do pós-venda', 13),
  ('E14', 'Cliente', '7 PUBLICADA', null, 'renata', 'Oferta do próximo plano no tempo certo', 14),
  ('L1', 'Retomar depois', '8 RETOMAR DEPOIS', null, 'agente_followup', 'Volta na data combinada', 21),
  ('L2', 'Sem resposta', '9 SEM RESPOSTA', null, 'agente_followup', 'Encerramento no 7º toque', 22),
  ('L3', 'Encerrado', '10 ENCERRADO', null, 'renata', 'Nutrição depois de 30 dias', 23),
  ('L4', 'Nutrição', 'NUTRIÇÃO', null, 'renata', null, 24),
  ('L5', 'Retomada 2027', '8 RETOMAR DEPOIS', null, 'agente_followup', 'Volta na data combinada', 25)
on conflict (codigo) do update set
  nome = excluded.nome, etiqueta_whatsapp = excluded.etiqueta_whatsapp, sla_horas = excluded.sla_horas,
  dono = excluded.dono, acao_vencimento = excluded.acao_vencimento, ordem = excluded.ordem;

alter table public.crm_etapas_oficiais enable row level security;
drop policy if exists crm_etapas_oficiais_ler on public.crm_etapas_oficiais;
create policy crm_etapas_oficiais_ler on public.crm_etapas_oficiais for select using ((select public.crm_tem_acesso()));

-- 2. Negócios: campos que os agentes usam
alter table public.crm_negocios
  add column if not exists categoria text,
  add column if not exists cortesia_aprovada_por uuid,
  add column if not exists cortesia_aprovada_em timestamptz,
  add column if not exists etapa_oficial text references public.crm_etapas_oficiais(codigo),
  add column if not exists tabela_preco text,
  add column if not exists toques_followup integer not null default 0,
  add column if not exists ultimo_toque_em timestamptz,
  add column if not exists retomar_em date,
  add column if not exists recusou_oferta_em timestamptz;

do $$ begin
  alter table public.crm_negocios add constraint crm_negocios_categoria_chk check (categoria in ('pago', 'cortesia'));
exception when duplicate_object then null; end $$;

create index if not exists crm_negocios_etapa_oficial_idx on public.crm_negocios (etapa_oficial) where ativo;

-- Etapa oficial calculada a partir do funil, da etapa antiga e das tags de status
create or replace function public.crm_etapa_oficial_calc(n public.crm_negocios)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  e text;
  tags_nomes text[];
begin
  select nome into e from public.crm_etapas where id = n.etapa_id;
  select coalesce(array_agg(t.nome), '{}') into tags_nomes from public.crm_tags t where t.id = any(coalesce(n.tags, '{}'));

  if n.funil_id = 'retomada2027' then return 'L5'; end if;

  if n.publicado_em is not null then
    return case when n.publicado_em < now() - interval '30 days' then 'E14' else 'E13' end;
  end if;

  if 'Status · Agendada' = any(tags_nomes) then return 'E12'; end if;
  if 'Status · Aprovado, agendar' = any(tags_nomes) then return 'E11'; end if;
  if 'Status · Em validação' = any(tags_nomes) then return 'E10'; end if;
  if 'Status · Produzir matéria' = any(tags_nomes) then return 'E09'; end if;
  if 'Status · Faltam fotos' = any(tags_nomes) then return 'E08'; end if;
  if 'Retomar 2027' = any(tags_nomes) then return 'L5'; end if;

  if n.funil_id = 'publicidade' then
    return case e
      when 'Prospect' then 'E00'
      when 'Conversa' then 'E02'
      when 'Fechado' then case when n.pago_em is not null then 'E06' else 'E05' end
      when 'Em veiculação' then 'E12'
      when 'Relatório entregue' then 'E13'
      when 'Remarketing' then 'L1'
      when 'Perdido' then 'L3'
      else 'E03' end;
  end if;

  return case e
    when 'Novo' then 'E00'
    when 'Contatado' then 'E01'
    when 'Respondeu' then 'E02'
    when 'Briefing' then case when 'Aguardando material' = any(tags_nomes) then 'E07' else 'E07' end
    when 'Aprovado' then 'E09'
    when 'Proposta' then 'E03'
    when 'Follow-up' then 'E03'
    when 'Fechado' then case when n.pago_em is not null or n.categoria = 'cortesia' then 'E07' else 'E04' end
    when 'Publicado' then 'E13'
    when 'Remarketing' then case when 'Retomar depois' = any(tags_nomes) then 'L1' else 'L2' end
    when 'Sem resposta' then 'L2'
    when 'Perdido' then 'L3'
    else null end;
end $$;

-- Categoria a partir do tipo antigo
update public.crm_negocios
   set categoria = case when tipo = 'destaque_cortesia' then 'cortesia' else 'pago' end
 where categoria is null and funil_id in ('materia', 'publicidade', 'retomada2027');

update public.crm_negocios n
   set etapa_oficial = public.crm_etapa_oficial_calc(n)
 where n.ativo and n.etapa_oficial is null and n.funil_id in ('materia', 'publicidade', 'retomada2027');

-- Mantém a etapa oficial em dia quando a equipe move o negócio pelo CRM (sem sobrescrever
-- uma etapa oficial definida explicitamente na mesma atualização)
create or replace function public.crm_negocios_etapa_oficial_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.funil_id not in ('materia', 'publicidade', 'retomada2027') then return new; end if;
  if tg_op = 'INSERT' then
    if new.etapa_oficial is null then new.etapa_oficial := public.crm_etapa_oficial_calc(new); end if;
    if new.categoria is null then
      new.categoria := case when new.tipo = 'destaque_cortesia' then 'cortesia' else 'pago' end;
    end if;
    return new;
  end if;
  if new.etapa_oficial is not distinct from old.etapa_oficial
     and (new.etapa_id is distinct from old.etapa_id or new.tags is distinct from old.tags
          or new.pago_em is distinct from old.pago_em or new.publicado_em is distinct from old.publicado_em
          or new.funil_id is distinct from old.funil_id) then
    new.etapa_oficial := coalesce(public.crm_etapa_oficial_calc(new), old.etapa_oficial);
  end if;
  return new;
end $$;

drop trigger if exists crm_negocios_etapa_oficial on public.crm_negocios;
create trigger crm_negocios_etapa_oficial before insert or update on public.crm_negocios
  for each row execute function public.crm_negocios_etapa_oficial_trg();

-- 3. Fila de aprovação: tudo que um agente propõe passa por aqui
create table if not exists public.crm_acoes_propostas (
  id uuid primary key default gen_random_uuid(),
  agente text not null,
  tipo text not null,
  chave text unique,
  negocio_id uuid references public.crm_negocios(id) on delete cascade,
  pessoa_id uuid references public.crm_pessoas(id) on delete cascade,
  canal text,
  destino text,
  mensagens text[] not null default '{}',
  arquivo text,
  contexto text,
  script text,
  regras_verificadas text[] not null default '{}',
  bloqueios text[] not null default '{}',
  prioridade integer not null default 50,
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovada', 'editada', 'descartada', 'enviada', 'erro', 'expirada')),
  aprovado_por uuid,
  aprovado_em timestamptz,
  enviado_em timestamptz,
  motivo text,
  validade timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists crm_acoes_propostas_fila_idx on public.crm_acoes_propostas (status, prioridade desc, created_at);
create index if not exists crm_acoes_propostas_negocio_idx on public.crm_acoes_propostas (negocio_id);

alter table public.crm_acoes_propostas enable row level security;
drop policy if exists crm_acoes_ler on public.crm_acoes_propostas;
drop policy if exists crm_acoes_editar on public.crm_acoes_propostas;
create policy crm_acoes_ler on public.crm_acoes_propostas for select using ((select public.crm_tem_acesso()));
create policy crm_acoes_editar on public.crm_acoes_propostas for update using ((select public.crm_tem_acesso()));

-- 4. Autonomia por tipo de ação (o padrão é sempre pedir aprovação)
create table if not exists public.crm_autonomia (
  tipo_acao text primary key,
  descricao text not null,
  nivel text not null default 'aprovar' check (nivel in ('aprovar', 'lote', 'automatico')),
  ligado_por uuid,
  ligado_em timestamptz
);
insert into public.crm_autonomia (tipo_acao, descricao) values
  ('resposta_lead', 'Resposta do Copiloto a uma mensagem recebida'),
  ('followup', 'Toque de follow-up da fila do dia'),
  ('aviso_no_ar', 'Aviso de matéria no ar com os links'),
  ('lembrete_data', 'Lembrete de data combinada'),
  ('posvenda_numeros', 'Números do D+7'),
  ('posvenda_certificado', 'Certificado Selo Destaque 2026'),
  ('posvenda_indicacao', 'Pedido de indicações'),
  ('posvenda_oferta', 'Oferta do próximo plano'),
  ('resposta_comentario', 'Resposta a comentário no Instagram'),
  ('alerta_interno', 'Alerta para a equipe (não vai para lead)')
on conflict (tipo_acao) do nothing;
alter table public.crm_autonomia enable row level security;
drop policy if exists crm_autonomia_ler on public.crm_autonomia;
drop policy if exists crm_autonomia_editar on public.crm_autonomia;
create policy crm_autonomia_ler on public.crm_autonomia for select using ((select public.crm_tem_acesso()));
create policy crm_autonomia_editar on public.crm_autonomia for update using ((select public.crm_e_admin()));

-- 5. Agenda de publicação: um horário, um cliente
create table if not exists public.crm_agenda (
  id uuid primary key default gen_random_uuid(),
  data_hora timestamptz not null unique,
  negocio_id uuid references public.crm_negocios(id) on delete set null,
  article_id uuid,
  titulo text,
  status text not null default 'reservada' check (status in ('reservada', 'confirmada', 'publicada', 'cancelada')),
  canais jsonb not null default '{}'::jsonb,
  reservada_ate timestamptz,
  conferido_vespera_em timestamptz,
  problemas text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.crm_agenda enable row level security;
drop policy if exists crm_agenda_ler on public.crm_agenda;
drop policy if exists crm_agenda_editar on public.crm_agenda;
drop policy if exists crm_agenda_inserir on public.crm_agenda;
create policy crm_agenda_ler on public.crm_agenda for select using ((select public.crm_tem_acesso()));
create policy crm_agenda_editar on public.crm_agenda for update using ((select public.crm_tem_acesso()));
create policy crm_agenda_inserir on public.crm_agenda for insert with check ((select public.crm_tem_acesso()));

-- 6. Pós-venda
create table if not exists public.crm_posvenda (
  negocio_id uuid primary key references public.crm_negocios(id) on delete cascade,
  publicado_em timestamptz not null,
  aviso_no_ar_em timestamptz,
  d7_enviado_em timestamptz,
  d7_url text,
  certificado_url text,
  certificado_enviado_em timestamptz,
  indicacao_pedida_em timestamptz,
  oferta_enviada_em timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.crm_posvenda enable row level security;
drop policy if exists crm_posvenda_ler on public.crm_posvenda;
drop policy if exists crm_posvenda_editar on public.crm_posvenda;
create policy crm_posvenda_ler on public.crm_posvenda for select using ((select public.crm_tem_acesso()));
create policy crm_posvenda_editar on public.crm_posvenda for update using ((select public.crm_tem_acesso()));

insert into public.crm_posvenda (negocio_id, publicado_em)
select id, publicado_em from public.crm_negocios
 where publicado_em is not null and ativo and funil_id in ('materia', 'publicidade')
on conflict (negocio_id) do nothing;

-- 7. Bloqueios de abordagem
create table if not exists public.crm_bloqueios (
  id uuid primary key default gen_random_uuid(),
  pessoa_id uuid references public.crm_pessoas(id) on delete cascade,
  contato text,
  motivo text not null,
  created_at timestamptz not null default now()
);
alter table public.crm_bloqueios enable row level security;
drop policy if exists crm_bloqueios_ler on public.crm_bloqueios;
drop policy if exists crm_bloqueios_inserir on public.crm_bloqueios;
create policy crm_bloqueios_ler on public.crm_bloqueios for select using ((select public.crm_tem_acesso()));
create policy crm_bloqueios_inserir on public.crm_bloqueios for insert with check ((select public.crm_tem_acesso()));

-- 8. Visão de conversa por negócio: última mensagem de cada lado e quem falou por último
create or replace view public.crm_negocios_conversa with (security_invoker = true) as
select n.id as negocio_id,
       n.pessoa_id,
       n.etapa_oficial,
       n.categoria,
       n.toques_followup,
       n.ultimo_toque_em,
       n.retomar_em,
       (select max(a.created_at) from public.crm_atividades a
         where a.pessoa_id = n.pessoa_id and a.tipo = 'mensagem_recebida') as ultima_recebida_em,
       (select max(a.created_at) from public.crm_atividades a
         where a.pessoa_id = n.pessoa_id and a.tipo in ('mensagem_enviada', 'email', 'proposta')) as ultima_enviada_em,
       (select a.canal from public.crm_atividades a
         where a.pessoa_id = n.pessoa_id and a.tipo in ('mensagem_recebida', 'mensagem_enviada') and a.canal is not null
         order by a.created_at desc limit 1) as ultimo_canal
  from public.crm_negocios n
 where n.ativo;

-- 9. Atualização automática de updated_at
create or replace function public.crm_tocar_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists crm_acoes_propostas_upd on public.crm_acoes_propostas;
create trigger crm_acoes_propostas_upd before update on public.crm_acoes_propostas
  for each row execute function public.crm_tocar_updated_at();
drop trigger if exists crm_agenda_upd on public.crm_agenda;
create trigger crm_agenda_upd before update on public.crm_agenda
  for each row execute function public.crm_tocar_updated_at();
drop trigger if exists crm_posvenda_upd on public.crm_posvenda;
create trigger crm_posvenda_upd before update on public.crm_posvenda
  for each row execute function public.crm_tocar_updated_at();

-- 10. Tempo real para a tela de aprovações
do $$ begin
  alter publication supabase_realtime add table public.crm_acoes_propostas;
exception when duplicate_object then null; when undefined_object then null; end $$;
