-- Agentes comerciais, fase 1b: candidatos do follow-up, do Copiloto e do pós-venda;
-- ações da fila de aprovação (enviada / descartada) com registro no histórico do lead.

-- Candidatos ao follow-up do dia: a última mensagem é nossa, a conversa está parada e o lead
-- não está bloqueado, não tem ação pendente e não pediu para falar depois.
create or replace function public.agente_followup_candidatos(p_limite integer default 60)
returns table (
  negocio_id uuid, pessoa_id uuid, nome text, empresa text, etapa_oficial text, categoria text,
  toques integer, canal text, whatsapp text, instagram text, email text,
  dias_parado integer, dias_desde_inicio integer, retomar_em date, cliente boolean
) language sql stable security definer set search_path = public as $$
  with base as (
    select n.id, n.pessoa_id, n.etapa_oficial, n.categoria, n.toques_followup, n.retomar_em, n.created_at,
           p.nome, p.whatsapp, p.instagram, p.email,
           e.nome as empresa,
           (select max(a.created_at) from crm_atividades a where a.pessoa_id = n.pessoa_id and a.tipo = 'mensagem_recebida') as ult_rec,
           greatest(
             (select max(a.created_at) from crm_atividades a where a.pessoa_id = n.pessoa_id and a.tipo in ('mensagem_enviada', 'email', 'proposta')),
             n.ultimo_toque_em) as ult_env,
           (select min(a.created_at) from crm_atividades a where a.pessoa_id = n.pessoa_id and a.tipo in ('mensagem_enviada', 'email')) as primeiro_env,
           (select a.canal from crm_atividades a where a.pessoa_id = n.pessoa_id
              and a.tipo in ('mensagem_recebida', 'mensagem_enviada', 'email') and a.canal in ('whatsapp', 'instagram', 'email')
            order by a.created_at desc limit 1) as canal
      from crm_negocios n
      join crm_pessoas p on p.id = n.pessoa_id
      left join crm_empresas e on e.id = n.empresa_id
     where n.ativo
       and n.funil_id in ('materia', 'publicidade')
       and n.etapa_oficial in ('E01', 'E03', 'E04', 'E05', 'E07', 'E08', 'E10', 'L1')
       and n.toques_followup < 7
       and not exists (select 1 from crm_bloqueios b where b.pessoa_id = n.pessoa_id)
       and not exists (select 1 from crm_acoes_propostas ap where ap.negocio_id = n.id and ap.status = 'pendente')
  )
  select b.id, b.pessoa_id, b.nome, b.empresa, b.etapa_oficial, b.categoria, b.toques_followup, b.canal,
         b.whatsapp, b.instagram, b.email,
         (extract(epoch from now() - b.ult_env) / 86400)::int,
         (extract(epoch from now() - coalesce(b.primeiro_env, b.created_at)) / 86400)::int,
         b.retomar_em,
         exists (select 1 from crm_negocios o where o.pessoa_id = b.pessoa_id and o.id <> b.id
                   and (o.pago_em is not null or o.publicado_em is not null))
    from base b
   where b.ult_env is not null
     and (b.ult_rec is null or b.ult_rec < b.ult_env)
     and b.canal is not null
     and (b.retomar_em is null or b.retomar_em <= (now() at time zone 'America/Sao_Paulo')::date)
     and (
       (b.etapa_oficial in ('E04', 'E05', 'E10') and b.ult_env < now() - interval '1 day')
       or (b.etapa_oficial in ('E07', 'E08') and b.ult_env < now() - interval '2 days')
       or (b.etapa_oficial in ('E01', 'E03') and b.ult_env < now() - interval '3 days')
       or (b.etapa_oficial = 'L1' and b.retomar_em is not null)
     )
   order by case b.etapa_oficial when 'E05' then 1 when 'E04' then 2 when 'E10' then 3 when 'E08' then 4
                                 when 'E07' then 5 when 'L1' then 6 when 'E03' then 7 else 8 end,
            b.ult_env
   limit greatest(1, least(p_limite, 200));
$$;
revoke all on function public.agente_followup_candidatos(integer) from public, anon, authenticated;

-- Mensagens recebidas sem resposta (base do Copiloto): a última mensagem do lead é mais nova que a nossa.
create or replace function public.agente_copiloto_pendentes(p_limite integer default 20)
returns table (pessoa_id uuid, negocio_id uuid, nome text, empresa text, etapa_oficial text, categoria text,
               canal text, ultima text, recebida_em timestamptz, whatsapp text, instagram text, email text)
language sql stable security definer set search_path = public as $$
  with ult as (
    select distinct on (a.pessoa_id) a.pessoa_id, a.created_at, a.texto, a.canal
      from crm_atividades a
     where a.tipo = 'mensagem_recebida' and a.created_at > now() - interval '7 days' and a.pessoa_id is not null
     order by a.pessoa_id, a.created_at desc
  )
  select u.pessoa_id,
         (select n.id from crm_negocios n where n.pessoa_id = u.pessoa_id and n.ativo order by n.updated_at desc limit 1),
         p.nome,
         (select e.nome from crm_negocios n join crm_empresas e on e.id = n.empresa_id
           where n.pessoa_id = u.pessoa_id and n.ativo order by n.updated_at desc limit 1),
         (select n.etapa_oficial from crm_negocios n where n.pessoa_id = u.pessoa_id and n.ativo order by n.updated_at desc limit 1),
         (select n.categoria from crm_negocios n where n.pessoa_id = u.pessoa_id and n.ativo order by n.updated_at desc limit 1),
         u.canal, u.texto, u.created_at, p.whatsapp, p.instagram, p.email
    from ult u
    join crm_pessoas p on p.id = u.pessoa_id
   where not exists (select 1 from crm_atividades s where s.pessoa_id = u.pessoa_id
                       and s.tipo in ('mensagem_enviada', 'email') and s.created_at > u.created_at)
     and not exists (select 1 from crm_acoes_propostas ap where ap.pessoa_id = u.pessoa_id
                       and ap.tipo = 'resposta_lead' and ap.created_at > u.created_at)
     and not exists (select 1 from crm_bloqueios b where b.pessoa_id = u.pessoa_id)
   order by u.created_at
   limit greatest(1, least(p_limite, 100));
$$;
revoke all on function public.agente_copiloto_pendentes(integer) from public, anon, authenticated;

-- Pós-venda do dia: quem está no ponto de cada toque e ainda não recebeu
create or replace function public.agente_posvenda_do_dia()
returns table (negocio_id uuid, pessoa_id uuid, nome text, empresa text, categoria text, produto text,
               toque text, dias integer, whatsapp text, link_materia text, link_post text)
language sql stable security definer set search_path = public as $$
  select pv.negocio_id, n.pessoa_id, p.nome, e.nome, n.categoria, n.produto,
         case
           when pv.aviso_no_ar_em is null and pv.publicado_em > now() - interval '2 days' then 'PU-03'
           when pv.d7_enviado_em is null and pv.publicado_em <= now() - interval '7 days' and pv.publicado_em > now() - interval '21 days' then 'PO-01'
           when pv.certificado_enviado_em is null and pv.d7_enviado_em is not null and pv.publicado_em <= now() - interval '9 days' then 'PO-02'
           when pv.indicacao_pedida_em is null and pv.certificado_enviado_em is not null and pv.publicado_em <= now() - interval '14 days'
                and not exists (select 1 from crm_atividades a where a.pessoa_id = n.pessoa_id and a.texto ilike '%indica%') then 'PO-03'
           when pv.oferta_enviada_em is null and n.categoria = 'pago' and pv.d7_enviado_em is not null
                and pv.publicado_em <= now() - interval '21 days' and pv.publicado_em > now() - interval '45 days'
                and (n.recusou_oferta_em is null or n.recusou_oferta_em < now() - interval '30 days') then 'PO-04'
         end,
         (extract(epoch from now() - pv.publicado_em) / 86400)::int,
         p.whatsapp,
         (select 'https://ianewsbr.com/materia/' || a.slug from articles a where a.id = coalesce(n.materia_id, n.article_id)),
         (select a.social_url from articles a where a.id = coalesce(n.materia_id, n.article_id))
    from crm_posvenda pv
    join crm_negocios n on n.id = pv.negocio_id and n.ativo
    join crm_pessoas p on p.id = n.pessoa_id
    left join crm_empresas e on e.id = n.empresa_id
   where not exists (select 1 from crm_acoes_propostas ap where ap.negocio_id = pv.negocio_id and ap.status = 'pendente')
     and not exists (select 1 from crm_bloqueios b where b.pessoa_id = n.pessoa_id);
$$;
revoke all on function public.agente_posvenda_do_dia() from public, anon, authenticated;

-- Novos publicados entram no pós-venda sozinhos
create or replace function public.crm_posvenda_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.publicado_em is not null and (old.publicado_em is null or tg_op = 'INSERT')
     and new.funil_id in ('materia', 'publicidade') then
    insert into crm_posvenda (negocio_id, publicado_em) values (new.id, new.publicado_em)
    on conflict (negocio_id) do update set publicado_em = excluded.publicado_em;
  end if;
  return new;
end $$;
drop trigger if exists crm_negocios_posvenda on public.crm_negocios;
create trigger crm_negocios_posvenda after insert or update of publicado_em on public.crm_negocios
  for each row execute function public.crm_posvenda_trg();

-- Aprovação: a Renata enviou (com ou sem edição). Registra no histórico e atualiza o negócio.
create or replace function public.crm_acao_enviada(p_id uuid, p_mensagens text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  a crm_acoes_propostas;
  editada boolean;
begin
  if not crm_tem_acesso() then raise exception 'Acesso restrito'; end if;
  select * into a from crm_acoes_propostas where id = p_id for update;
  if a.id is null then raise exception 'Ação não encontrada'; end if;
  if a.status not in ('pendente', 'aprovada', 'editada') then raise exception 'Ação já tratada (%).', a.status; end if;
  editada := p_mensagens is not null and p_mensagens <> a.mensagens;

  update crm_acoes_propostas
     set status = 'enviada',
         mensagens = coalesce(p_mensagens, mensagens),
         motivo = case when editada then 'editada pela equipe' else motivo end,
         aprovado_por = auth.uid(), aprovado_em = now(), enviado_em = now()
   where id = p_id;

  if a.pessoa_id is not null and a.tipo <> 'alerta_interno' then
    insert into crm_atividades (tipo, canal, texto, pessoa_id, negocio_id, autor_id)
    values ('mensagem_enviada', a.canal,
            array_to_string(coalesce(p_mensagens, a.mensagens), E'\n\n') || E'\n[agente: ' || a.agente || ' · ' || coalesce(a.script, a.tipo) || ']',
            a.pessoa_id, a.negocio_id, auth.uid());
  end if;

  if a.negocio_id is not null then
    if a.tipo = 'followup' then
      update crm_negocios set toques_followup = toques_followup + 1, ultimo_toque_em = now(),
             etapa_oficial = case when a.script = 'FU-99' then 'L2' else etapa_oficial end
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
grant execute on function public.crm_acao_enviada(uuid, text[]) to authenticated;

-- Descartar: não vai para o lead. O motivo vira aprendizado para o agente.
create or replace function public.crm_acao_descartar(p_id uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not crm_tem_acesso() then raise exception 'Acesso restrito'; end if;
  update crm_acoes_propostas
     set status = 'descartada', motivo = coalesce(nullif(trim(p_motivo), ''), 'descartada'),
         aprovado_por = auth.uid(), aprovado_em = now()
   where id = p_id and status in ('pendente', 'aprovada', 'editada');
end $$;
grant execute on function public.crm_acao_descartar(uuid, text) to authenticated;

-- Pós-venda já feito antes desta automação: quem foi publicado há mais de 2 dias não recebe aviso
-- de "no ar" agora, e quem já passou de 21 dias não recebe o D+7 atrasado.
update public.crm_posvenda set aviso_no_ar_em = coalesce(aviso_no_ar_em, publicado_em)
 where publicado_em < now() - interval '2 days';

-- Conservador: o pós-venda feito à mão antes desta automação não se repete.
-- D+7 já passou para quem foi publicado até 25/11; certificados, indicações e a ativação do
-- Presença (27 a 30/11) já foram para quem foi publicado até 28/11. Os publicados depois disso
-- seguem o ciclo automático a partir do ponto em que estão.
update public.crm_posvenda
   set d7_enviado_em = coalesce(d7_enviado_em, publicado_em + interval '7 days')
 where publicado_em < '2026-11-26'::date;
update public.crm_posvenda
   set certificado_enviado_em = coalesce(certificado_enviado_em, '2026-11-28'::timestamptz),
       indicacao_pedida_em = coalesce(indicacao_pedida_em, '2026-11-28'::timestamptz),
       oferta_enviada_em = coalesce(oferta_enviada_em, '2026-11-30'::timestamptz)
 where publicado_em < '2026-11-29'::date;
