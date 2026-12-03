-- Chave geral da operação comercial e avisos da produção em Aprovações.
-- Pedido do Henrique (03/12, 06h03): nada responde ninguém até a ativação oficial. Até lá, os agentes
-- e o envio pela API do WhatsApp só trabalham para os contatos de teste. A ativação é um botão em
-- Aprovações (só o administrador).

insert into auto_config (chave, valor, descricao) values
  ('operacao_comercial', '"teste"'::jsonb,
   'teste = agentes e WhatsApp só para auto_config.teste_pessoas; ativa = todos os leads (sempre com aprovação); desligada = nada roda'),
  ('teste_pessoas', '["d31b5804-dcfe-46a9-8dd2-cf9b72a2ceb2", "d40fa71c-49a9-4075-b9d4-810217ca1b80"]'::jsonb,
   'Contatos de teste (Henrique) usados enquanto a operação comercial está em teste')
on conflict (chave) do update set valor = excluded.valor, descricao = excluded.descricao, updated_at = now();

create or replace function public.crm_operacao_permite(p_pessoa uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case coalesce((select valor #>> '{}' from auto_config where chave = 'operacao_comercial'), 'teste')
           when 'ativa' then true
           when 'desligada' then false
           else p_pessoa is not null and exists (
             select 1 from auto_config c, jsonb_array_elements_text(c.valor) t
              where c.chave = 'teste_pessoas' and t = p_pessoa::text)
         end
$$;
grant execute on function public.crm_operacao_permite(uuid) to authenticated, service_role;

-- O Copiloto já preparou hoje respostas para leads reais. Antes da ativação elas saem da fila;
-- quando a operação for ativada, o Copiloto prepara de novo com a conversa atualizada.
delete from crm_acoes_propostas
 where status = 'pendente' and agente in ('copiloto', 'followup', 'prospeccao', 'posvenda')
   and created_at >= '2026-12-03' and not public.crm_operacao_permite(pessoa_id);

-- Cliente de teste (Lumen IA): o negócio foi ligado ao cadastro do Henrique sem WhatsApp; passa para o
-- cadastro com WhatsApp, onde a conversa está.
update crm_negocios set pessoa_id = 'd31b5804-dcfe-46a9-8dd2-cf9b72a2ceb2'
 where id = 'f410e3bc-ac98-45ec-a560-4c58b7f327aa' and pessoa_id = 'd40fa71c-49a9-4075-b9d4-810217ca1b80';
update auto_briefings set pessoa_id = 'd31b5804-dcfe-46a9-8dd2-cf9b72a2ceb2'
 where negocio_id = 'f410e3bc-ac98-45ec-a560-4c58b7f327aa';
update auto_producoes set pessoa_id = 'd31b5804-dcfe-46a9-8dd2-cf9b72a2ceb2'
 where negocio_id = 'f410e3bc-ac98-45ec-a560-4c58b7f327aa';
update auto_fila set canal = 'whatsapp', destino = '+5531991967995',
       link = 'https://wa.me/5531991967995', pessoa_id = 'd31b5804-dcfe-46a9-8dd2-cf9b72a2ceb2'
 where negocio_id = 'f410e3bc-ac98-45ec-a560-4c58b7f327aa' and status = 'pendente';

-- Avisos da produção (prévia pronta, data marcada, matéria no ar) também entram em Aprovações, onde
-- saem pela API do WhatsApp com um clique. A Fila do dia continua mostrando o mesmo aviso; o que for
-- enviado por um lado é baixado no outro.
create or replace function public.auto_fila_para_aprovacao()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_tipo text; v_canal text;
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
  -- Nova versão do aviso (ex.: prévia v2) substitui a anterior ainda não enviada
  update crm_acoes_propostas set status = 'expirada', motivo = 'nova versão do aviso', updated_at = now()
   where chave like 'fila:' || new.id || ':%' and chave <> 'fila:' || new.id || ':' || md5(new.mensagem)
     and status in ('pendente', 'aprovada', 'editada');
  insert into crm_acoes_propostas (agente, tipo, chave, negocio_id, pessoa_id, canal, destino, mensagens, contexto, script, prioridade)
  values (case when new.passo = 'publicado' then 'publicacao' else 'producao' end, v_tipo,
          'fila:' || new.id || ':' || md5(new.mensagem), new.negocio_id, new.pessoa_id, v_canal, new.destino,
          array[new.mensagem],
          case new.passo when 'previa' then 'A prévia ficou pronta: o cliente aprova ou pede ajuste na própria página.'
                         when 'data' then 'A data de publicação foi marcada.'
                         else 'A matéria entrou no ar.' end,
          'aviso da produção', 85)
  on conflict (chave) do nothing;
  return new;
end $$;

drop trigger if exists auto_fila_para_aprovacao on public.auto_fila;
create trigger auto_fila_para_aprovacao after insert or update of status, mensagem, destino on public.auto_fila
  for each row execute function public.auto_fila_para_aprovacao();

create or replace function public.crm_acao_fila_enviada()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'enviada' and old.status is distinct from 'enviada' and new.chave like 'fila:%' then
    update auto_fila set status = 'enviado', enviado_em = now()
     where id = split_part(new.chave, ':', 2)::uuid and status = 'pendente';
  end if;
  return new;
end $$;

drop trigger if exists crm_acao_fila_enviada on public.crm_acoes_propostas;
create trigger crm_acao_fila_enviada after update of status on public.crm_acoes_propostas
  for each row execute function public.crm_acao_fila_enviada();

-- O aviso de prévia do cliente de teste entra em Aprovações agora (o gatilho passa a valer daqui em diante)
update auto_fila set mensagem = mensagem where negocio_id = 'f410e3bc-ac98-45ec-a560-4c58b7f327aa' and passo = 'previa';
