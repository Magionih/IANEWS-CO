/* Redator dos agentes: adapta um script da biblioteca à conversa de cada lead, no tom da Renata,
   e passa o resultado pelo motor de regras. Se a IA não estiver disponível ou errar duas vezes,
   devolve o script preenchido (que já segue as regras) para a revisão humana. */

import { iaEstruturada } from "@/lib/automacao/ia.server";

import { type Categoria, saudacao, verificarMensagens, type Violacao } from "./regras";
import { preencher, type Script } from "./scripts";

export const TOM_RENATA = `Você escreve como a Renata, do atendimento da IA News, mídia de Belo Horizonte sobre IA nos negócios.
O objetivo de toda conversa é um só: gerar a matéria (cortesia) ou vender a matéria (pago), com uma experiência leve, rápida e humana.

Regras de escrita (obrigatórias):
- Feminino sempre ("obrigada"). Animada, leve, objetiva.
- Quando a abertura pedir cumprimento, comece com "{saudacao}, {nome}, tudo bem?". Nunca "Olá". Nunca comece com "Recebi".
- Mensagens curtas, com linha em branco entre blocos.
- No máximo 1 emoji por mensagem; nenhum quando falar de valor, contrato ou pagamento. Na dúvida, sem emoji.
- "IA News" no máximo uma vez por mensagem. Prefira "nos canais da IA News" ou "nos nossos canais".
- Não repita o que a pessoa disse. Não use frases prontas de atendimento ("fico à disposição para qualquer dúvida", "vou cuidar de tudo por aqui").
- Nunca escreva valores em reais: eles estão no PDF.
- Nunca fale de contrato, link, pagamento ou nota fiscal com cortesia.
- Nunca ofereça conversa ou reunião com o Henrique por conta própria. Não cite a Lista IA News 100. Não use a palavra "relatório".
- Não faça perguntas sobre o negócio do lead nem fale de detalhes técnicos.
- Não invente fatos, números, datas ou links. Use só o que estiver no script e no contexto.`;

type Saida = { mensagens: string[] };

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["mensagens"],
  properties: {
    mensagens: { type: "array", minItems: 1, maxItems: 4, items: { type: "string" } },
  },
};

export type Redacao = {
  mensagens: string[];
  violacoes: Violacao[];
  conferidas: string[];
  origem: "ia" | "script";
};

export async function redigir(params: {
  script: Script;
  vars: Record<string, string | null | undefined>;
  categoria: Categoria | null;
  conversa: string;
  agora?: Date;
}): Promise<Redacao> {
  const agora = params.agora ?? new Date();
  const vars: Record<string, string | null | undefined> = { saudacao: saudacao(agora), ...params.vars };
  const base = params.script.base.map((m) => preencher(m, vars));
  const ctxRegras = {
    categoria: params.categoria,
    exigeSaudacao: params.script.exigeSaudacao,
    respondendoAgora: true, // a fila é enviada pela Renata no horário certo; S04 é conferida no envio
    agora,
  };

  let tentativa: string[] | null = null;
  let feedback = "";
  for (let i = 0; i < 2; i++) {
    try {
      const out = await iaEstruturada<Saida>(
        TOM_RENATA.replace("{saudacao}", vars.saudacao ?? "").replace("{nome}", vars.nome ?? "[nome]"),
        [
          `Script ${params.script.codigo}. Objetivo: ${params.script.objetivo}`,
          `Categoria do lead: ${params.categoria ?? "não definida"}.`,
          `Texto base (mantenha o objetivo, as informações, os links e as variáveis entre colchetes; mude só a forma, para não ficar idêntico ao de outras pessoas; mantenha o mesmo número de mensagens):`,
          base.map((m, j) => `Mensagem ${j + 1}:\n${m}`).join("\n\n"),
          `Conversa recente com o lead (mais antiga primeiro):\n${params.conversa || "(sem histórico registrado)"}`,
          feedback,
        ]
          .filter(Boolean)
          .join("\n\n"),
        SCHEMA,
        "mensagens_renata",
        true,
      );
      if (!out?.mensagens?.length) break;
      tentativa = out.mensagens.map((m) => m.trim()).filter(Boolean);
      const r = verificarMensagens(tentativa, ctxRegras);
      if (r.ok) return { mensagens: tentativa, violacoes: [], conferidas: r.conferidas, origem: "ia" };
      feedback = `Sua versão anterior violou estas regras, corrija: ${r.violacoes.map((x) => `${x.codigo} (${x.detalhe})`).join("; ")}`;
    } catch (err) {
      console.error("[agentes/redator] IA falhou", err instanceof Error ? err.message : err);
      break;
    }
  }

  const r = verificarMensagens(base, ctxRegras);
  return { mensagens: base, violacoes: r.violacoes, conferidas: r.conferidas, origem: "script" };
}
