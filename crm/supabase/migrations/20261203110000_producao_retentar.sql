-- Esteira de produção e Copiloto: falha da IA não pode travar o cliente.
-- Achado no teste ponta a ponta (03/12): a IA recusou a chamada, a produção ficou em "rascunho" com
-- o briefing de volta em "enviado", e a fila só pegava briefing SEM produção: o destaque nunca mais
-- seria escrito. No Copiloto, cada falha gravava uma proposta vazia que impedia nova tentativa.

-- 1) Produção que falhou (rascunho com erro) volta para a fila na rodada seguinte.
create or replace function public.auto_producoes_pendentes(p_limite integer default 2)
returns table(briefing_id uuid, token uuid, tipo text, dados jsonb, fotos text[], ajuste text, negocio_id uuid,
              empresa_id uuid, pessoa_id uuid, empresa text, pessoa text, producao_id uuid, conteudo_anterior jsonb, versao integer)
language sql stable security definer set search_path = public as $$
  select b.id, b.token, b.tipo, b.dados, b.fotos,
         case when b.status = 'ajuste' then b.ajuste_pedido end,
         b.negocio_id, b.empresa_id, b.pessoa_id, e.nome, p.nome,
         pr.id, case when b.status = 'ajuste' then pr.conteudo end, coalesce(pr.versao, 0)
    from auto_briefings b
    left join crm_empresas e on e.id = b.empresa_id
    left join crm_pessoas p on p.id = b.pessoa_id
    left join auto_producoes pr on pr.briefing_id = b.id
   where (b.status = 'enviado' and (pr.id is null or (pr.status = 'rascunho' and pr.erro is not null)))
      or (b.status = 'ajuste' and pr.status in ('previa', 'ajuste') and pr.versao < 3)
   order by b.enviado_em nulls last, b.updated_at
   limit greatest(1, least(p_limite, 5));
$$;

-- 2) Aviso no celular quando a produção de um destaque falha (uma vez por dia por destaque).
create or replace function public.auto_producao_falhou()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_nome text;
begin
  if new.erro is not null and new.erro is distinct from old.erro then
    select coalesce(e.nome, p.nome, 'destaque') into v_nome
      from auto_briefings b left join crm_empresas e on e.id = b.empresa_id left join crm_pessoas p on p.id = b.pessoa_id
     where b.id = new.briefing_id;
    perform public.crm_notificar('producao', left('Produção do destaque falhou: ' || coalesce(v_nome, 'destaque'), 140),
      left('A esteira tenta de novo em 20 minutos. Erro: ' || new.erro, 380), '/producoes', 'admin', null, false,
      'producao-erro:' || new.id || ':' || crm_hoje(), '{}'::jsonb);
  end if;
  return new;
end $$;

drop trigger if exists auto_producoes_falhou on public.auto_producoes;
create trigger auto_producoes_falhou after update of erro on public.auto_producoes
  for each row execute function public.auto_producao_falhou();

-- 3) Propostas vazias do Copiloto gravadas quando a IA falhou (03/12, madrugada): saem para o
--    Copiloto preparar de novo.
delete from crm_acoes_propostas
 where agente = 'copiloto' and status = 'pendente'
   and coalesce(array_length(mensagens, 1), 0) = 0
   and 'Equipe responde: confiança baixa ou IA indisponível' = any(bloqueios);
