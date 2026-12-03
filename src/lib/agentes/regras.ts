/* Motor de regras dos agentes comerciais da IA News.
   Toda mensagem que um agente propõe passa por aqui antes de entrar na fila de aprovação.
   Os códigos (T01, V01…) são os da especificação "Estratégia e especificação das automações comerciais".
   Função pura: sem banco, sem rede, fácil de testar. */

export type Categoria = "pago" | "cortesia";

export type ContextoRegras = {
  categoria: Categoria | null;
  /** Primeira mensagem para este lead (prospecção). */
  primeiroContato?: boolean;
  /** A primeira mensagem desta ação precisa abrir com cumprimento (primeiro envio do dia ao lead). */
  exigeSaudacao?: boolean;
  /** O lead pediu para falar com o Henrique (libera a menção). */
  leadPediuHenrique?: boolean;
  /** É resposta a uma mensagem que o lead mandou agora (libera envio fora do horário). */
  respondendoAgora?: boolean;
  /** Hora atual (padrão: agora). */
  agora?: Date;
};

export type Violacao = { codigo: string; detalhe: string };

export type ResultadoRegras = {
  ok: boolean;
  violacoes: Violacao[];
  /** Códigos das regras conferidas (para auditoria). */
  conferidas: string[];
};

const EMOJI = /\p{Extended_Pictographic}/gu;

const FRASES_ROBO: RegExp[] = [
  /vou cuidar de tudo por aqui/i,
  /fico (à|a) disposi[cç][aã]o para (qualquer|quaisquer) d[uú]vida/i,
  /como (uma|um) (ia|intelig[eê]ncia artificial|assistente virtual)/i,
  /n[aã]o (consigo|posso) (ouvir|escutar) (o |seu )?[aá]udio/i,
  /espero que (esta|essa) mensagem (te|o|a) encontre bem/i,
];

const PERGUNTAS_TECNICAS = /\b(RAG|MCP|LLM|embeddings?|fine[- ]?tuning)\b/;

const COBRANCA = /\b(contrato|link de pagamento|nota fiscal|NFS-?e|boleto|pix|cobran[cç]a|dados de pagamento|CPF|CNPJ)\b/i;
const ASSUNTO_VALOR = /\b(contrato|pagamento|valor|investimento|pix|boleto|nota fiscal)\b/i;

/** Hora de Brasília (UTC-3, sem horário de verão). */
export function horaBrasilia(agora = new Date()): number {
  return (agora.getUTCHours() + 21) % 24;
}

/** "Bom dia", "Boa tarde" ou "Boa noite" pelo horário de Brasília. */
export function saudacao(agora = new Date()): "Bom dia" | "Boa tarde" | "Boa noite" {
  const h = horaBrasilia(agora);
  if (h >= 5 && h < 12) return "Bom dia";
  if (h >= 12 && h < 18) return "Boa tarde";
  return "Boa noite";
}

function contar(texto: string, re: RegExp): number {
  return (texto.match(re) ?? []).length;
}

export function verificarMensagens(mensagens: string[], ctx: ContextoRegras): ResultadoRegras {
  const v: Violacao[] = [];
  const agora = ctx.agora ?? new Date();
  const msgs = mensagens.map((m) => m.trim()).filter(Boolean);
  const tudo = msgs.join("\n\n");

  if (!msgs.length) v.push({ codigo: "G01", detalhe: "Nenhuma mensagem proposta." });

  // T01 · identidade
  if (/joaquim/i.test(tudo)) v.push({ codigo: "T01", detalhe: "O nome Joaquim não pode aparecer." });
  if (/\bobrigado\b/i.test(tudo)) v.push({ codigo: "T01", detalhe: "A Renata escreve no feminino: \"obrigada\"." });

  // T02 · abertura
  const primeira = msgs[0] ?? "";
  if (/^(ol[aá]|oi[,!]?\s)/i.test(primeira) && ctx.exigeSaudacao) {
    v.push({ codigo: "T02", detalhe: "Abrir com o cumprimento do horário, não com \"Olá\" ou \"Oi\"." });
  }
  if (/^ol[aá]\b/i.test(primeira)) v.push({ codigo: "T02", detalhe: "Nunca abrir com \"Olá\"." });
  if (msgs.some((m) => /^recebi\b/i.test(m))) v.push({ codigo: "T02", detalhe: "Nunca começar com \"Recebi\"." });
  if (ctx.exigeSaudacao) {
    const esperado = saudacao(agora);
    const abre = new RegExp(`^${esperado},\\s`, "i").test(primeira);
    if (!abre) v.push({ codigo: "T02", detalhe: `A primeira mensagem deve abrir com "${esperado}, {nome}, tudo bem?".` });
    else if (!/tudo bem\?/i.test(primeira.slice(0, 80))) {
      v.push({ codigo: "T02", detalhe: "Faltou o \"tudo bem?\" logo na abertura." });
    }
  }

  // T03 · tamanho
  if (ctx.primeiroContato) {
    if (msgs.length > 1) v.push({ codigo: "T03", detalhe: "Primeiro contato é uma única mensagem." });
    if (contar(primeira, /\n\s*\n/g) > 1) v.push({ codigo: "T03", detalhe: "Primeiro contato tem no máximo 2 parágrafos." });
  }
  msgs.forEach((m, i) => {
    if (m.length > 700) v.push({ codigo: "T03", detalhe: `Mensagem ${i + 1} longa demais (${m.length} caracteres).` });
  });
  if (msgs.length > 4) v.push({ codigo: "T03", detalhe: "Mais de 4 mensagens seguidas." });

  // T04 · emojis
  let anterior: string[] = [];
  msgs.forEach((m, i) => {
    const em: string[] = [...(m.match(EMOJI) ?? [])];
    if (em.length > 1) v.push({ codigo: "T04", detalhe: `Mensagem ${i + 1} com mais de 1 emoji.` });
    if (em.length && ASSUNTO_VALOR.test(m)) v.push({ codigo: "T04", detalhe: "Sem emoji em mensagem sobre valor ou contrato." });
    if (em.length && anterior.some((e) => em.includes(e))) v.push({ codigo: "T04", detalhe: "O mesmo emoji em mensagens seguidas." });
    anterior = em;
  });

  // T05 · "IA News" no máximo uma vez por mensagem
  msgs.forEach((m, i) => {
    if (contar(m, /IA\s?News/gi) > 1) v.push({ codigo: "T05", detalhe: `"IA News" aparece mais de uma vez na mensagem ${i + 1}.` });
  });

  // T06 · frases proibidas
  for (const re of FRASES_ROBO) if (re.test(tudo)) v.push({ codigo: "T06", detalhe: `Frase proibida: ${re.source}` });
  if (PERGUNTAS_TECNICAS.test(tudo)) v.push({ codigo: "T06", detalhe: "Sem detalhe técnico (RAG, MCP, LLM…) com o lead." });

  // V01 · valor nunca no texto
  if (/R\$\s?\d/.test(tudo) || /\b\d{2,5}\s?reais\b/i.test(tudo)) {
    v.push({ codigo: "V01", detalhe: "Valor nunca no texto da mensagem; só no PDF." });
  }

  // V07 · Henrique e Lista 100
  if (!ctx.leadPediuHenrique && /(conversa|reuni[aã]o|call|liga[cç][aã]o|minutos)\s.{0,30}henrique/i.test(tudo)) {
    v.push({ codigo: "V07", detalhe: "Não oferecer conversa com o Henrique por iniciativa própria." });
  }
  if (/lista\s?(ia news\s)?100/i.test(tudo)) v.push({ codigo: "V07", detalhe: "A Lista IA News 100 não é usada como gancho." });
  if (/reembols|devolu[cç][aã]o do valor|dinheiro de volta/i.test(tudo)) v.push({ codigo: "V06", detalhe: "Sem promessa de reembolso." });

  // D04 · palavra proibida em material comercial
  if (/relat[oó]rio/i.test(tudo)) v.push({ codigo: "D04", detalhe: "Não usar a palavra \"relatório\"." });

  // P02 · cortesia nunca fala de cobrança
  if (ctx.categoria === "cortesia" && COBRANCA.test(tudo)) {
    v.push({ codigo: "P02", detalhe: "Cortesia nunca recebe contrato, link, cobrança ou nota fiscal." });
  }

  // S04 · horário
  const h = horaBrasilia(agora);
  if (!ctx.respondendoAgora && (h < 8 || h >= 21)) {
    v.push({ codigo: "S04", detalhe: "Mensagens a leads só entre 8h e 21h (Brasília)." });
  }

  return {
    ok: v.length === 0,
    violacoes: v,
    conferidas: ["T01", "T02", "T03", "T04", "T05", "T06", "V01", "V06", "V07", "D04", "P02", "S04"],
  };
}
