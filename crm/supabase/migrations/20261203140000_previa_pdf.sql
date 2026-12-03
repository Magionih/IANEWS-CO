-- Prévia sempre em PDF (decisão do Henrique, 03/12): a prévia que vai para o cliente é o PDF de 2
-- páginas no padrão da IA News (matéria como no portal + post no Instagram), nunca a página do site.
-- O cliente responde OK ou pede ajuste pela conversa; a equipe registra a decisão no CRM (Produções).

alter table public.auto_producoes add column if not exists previa_pdf text;

create or replace view public.auto_producoes_painel with (security_invoker = true) as
 select pr.id, pr.status, pr.versao, pr.data_publicacao, pr.publicado_em, pr.social_url, pr.telas, pr.capa_url,
        pr.collabs, pr.erro, pr.updated_at, pr.conteudo ->> 'titulo' as titulo, pr.conteudo ->> 'legenda' as legenda,
        b.token, b.status as briefing_status, b.tipo, b.ajuste_pedido, a.slug, p.nome as pessoa, e.nome as empresa,
        pr.negocio_id, pr.empresa_id, pr.pessoa_id, pr.previa_pdf
   from auto_producoes pr
   join auto_briefings b on b.id = pr.briefing_id
   left join articles a on a.id = pr.article_id
   left join crm_pessoas p on p.id = pr.pessoa_id
   left join crm_empresas e on e.id = pr.empresa_id;

-- Decisão do cliente sobre a prévia, registrada pela equipe no CRM
create or replace function public.crm_previa_decidir(p_producao uuid, p_aprovar boolean, p_ajuste text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_token uuid;
begin
  if not crm_tem_acesso() then raise exception 'Acesso restrito'; end if;
  if not p_aprovar and length(coalesce(trim(p_ajuste), '')) < 5 then
    raise exception 'Descreva o ajuste que o cliente pediu.';
  end if;
  select b.token into v_token from auto_producoes pr join auto_briefings b on b.id = pr.briefing_id where pr.id = p_producao;
  if v_token is null then raise exception 'Produção não encontrada.'; end if;
  return public.auto_briefing_decidir(v_token, p_aprovar, p_ajuste);
end $$;
revoke execute on function public.crm_previa_decidir(uuid, boolean, text) from public, anon;
grant execute on function public.crm_previa_decidir(uuid, boolean, text) to authenticated;

-- Aviso da prévia em Aprovações leva o PDF como arquivo (sai pela API logo depois do texto)
create or replace function public.auto_fila_para_aprovacao()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_tipo text; v_canal text; v_arquivo text;
begin
  if new.passo not in ('previa', 'data', 'publicado') then return new; end if;
  if new.status = 'enviado' then
    update crm_acoes_propostas set status = 'expirada', motivo = 'enviado pela Fila do dia', updated_at = now()
     where chave like 'fila:' || new.id || ':%' and status in ('pendente', 'aprovada', 'editada');
    return new;
  end if;
  if new.status <> 'pendente' or coalesce(new.mensagem, '') = '' then return new; end if;
  if not public.crm_operacao_permite(new.pessoa_id) then return new; end if;
  v_tipo := case new.passo when 'previa' then 'aviso_previa' when 'data' then 'aviso_data' else 'aviso_no_ar' end;
  v_canal := case new.canal when 'direct' then 'instagram' else new.canal end;
  if new.passo = 'previa' then
    -- Sem o PDF desta versão, nada vai para Aprovações: a esteira grava o PDF e reaciona o aviso.
    select previa_pdf into v_arquivo from auto_producoes where negocio_id = new.negocio_id order by updated_at desc limit 1;
    if v_arquivo is null then
      update crm_acoes_propostas set status = 'expirada', motivo = 'nova prévia em produção', updated_at = now()
       where chave like 'fila:' || new.id || ':%' and status in ('pendente', 'aprovada', 'editada');
      return new;
    end if;
  end if;
  update crm_acoes_propostas set status = 'expirada', motivo = 'nova versão do aviso', updated_at = now()
   where chave like 'fila:' || new.id || ':%' and chave <> 'fila:' || new.id || ':' || md5(new.mensagem || coalesce(v_arquivo, ''))
     and status in ('pendente', 'aprovada', 'editada');
  insert into crm_acoes_propostas (agente, tipo, chave, negocio_id, pessoa_id, canal, destino, mensagens, arquivo, contexto, script, prioridade)
  values (case when new.passo = 'publicado' then 'publicacao' else 'producao' end, v_tipo,
          'fila:' || new.id || ':' || md5(new.mensagem || coalesce(v_arquivo, '')), new.negocio_id, new.pessoa_id, v_canal, new.destino,
          array[new.mensagem], v_arquivo,
          case new.passo when 'previa' then 'Prévia em PDF pronta. O cliente responde OK ou pede ajuste pela conversa; registre a decisão em Produções.'
                         when 'data' then 'A data de publicação foi marcada.'
                         else 'A matéria entrou no ar.' end,
          'aviso da produção', 85)
  on conflict (chave) do nothing;
  return new;
end $$;

-- Texto do aviso da prévia: sempre o do PDF (o link do site não vai mais para o cliente)
create or replace function public.auto_fila_previa_texto()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_primeiro text;
begin
  if new.passo <> 'previa' then return new; end if;
  select split_part(trim(coalesce(p.nome, '')), ' ', 1) into v_primeiro from crm_pessoas p where p.id = new.pessoa_id;
  new.mensagem := 'Oi, ' || coalesce(nullif(v_primeiro, ''), 'tudo bem') || '! Aqui é a Renata, da IA News. A prévia do seu destaque ficou pronta: '
    || E'te mando agora o PDF com a matéria como vai sair no portal e os posts do Instagram.\n\n'
    || 'Olha com calma. Se estiver tudo certo, é só responder OK por aqui; se quiser ajustar algo, me conta o que mudar que a redação ajusta.';
  new.link := case when new.canal = 'whatsapp' and coalesce(new.destino, '') <> ''
                   then 'https://wa.me/' || regexp_replace(new.destino, '\D', '', 'g') else null end;
  return new;
end $$;
drop trigger if exists auto_fila_previa_texto on public.auto_fila;
create trigger auto_fila_previa_texto before insert or update of mensagem on public.auto_fila
  for each row execute function public.auto_fila_previa_texto();

-- PDF novo gravado: reaciona o aviso da prévia (o trigger acima cria a proposta com o PDF anexado)
create or replace function public.auto_producao_pdf_pronto()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.previa_pdf is not null and new.previa_pdf is distinct from old.previa_pdf then
    update auto_fila set mensagem = mensagem where negocio_id = new.negocio_id and passo = 'previa' and status = 'pendente';
  end if;
  return new;
end $$;
drop trigger if exists auto_producao_pdf_pronto on public.auto_producoes;
create trigger auto_producao_pdf_pronto after update of previa_pdf on public.auto_producoes
  for each row execute function public.auto_producao_pdf_pronto();


-- Avisos de prévia ainda pendentes com o link do site (formato antigo) saem de Aprovações:
-- a esteira gera o PDF dessas prévias na próxima rodada e o aviso volta já com o PDF.
update crm_acoes_propostas set status = 'expirada', motivo = 'prévia agora vai em PDF', updated_at = now()
 where tipo = 'aviso_previa' and arquivo is null and status in ('pendente', 'aprovada', 'editada');
