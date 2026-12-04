-- Remove a integração do WhatsApp oficial pela YCloud (número +55 31 98748-5474).
-- Na YCloud já foram apagados o webhook e a chave de API "IA News CRM"; na Vercel, YCLOUD_API_KEY
-- e o número. O código das rotas whatsapp-ycloud, whatsapp-setup e whatsapp-enviar sai neste PR.
--
-- Fica como está: o histórico de mensagens no CRM, os buckets privados whatsapp-midia (arquivos que os
-- leads mandaram) e materiais, e as funções genéricas crm_whatsapp_eco e crm_whatsapp_janela_aberta.

-- 1. O banco para de chamar o site quando uma ação de WhatsApp é aprovada
drop trigger if exists crm_acoes_aprovada_whatsapp on public.crm_acoes_propostas;
drop function if exists public.crm_acao_aprovada_whatsapp();

-- 2. Segredo de assinatura do webhook da YCloud
delete from public.integracoes_segredos where nome = 'ycloud_webhook';

-- 3. Lista de PDFs que só o envio pela YCloud usava
delete from public.auto_config where chave = 'whatsapp_arquivos';

-- 4. Integração desligada no CRM (Aprovações e Prospecção voltam ao envio pelo celular)
update public.crm_integracoes
   set ativo = false,
       detalhes = jsonb_build_object('provedor', 'ycloud', 'removida_em', now(), 'motivo', 'Integração YCloud removida'),
       atualizado_em = now()
 where nome = 'whatsapp_oficial';
