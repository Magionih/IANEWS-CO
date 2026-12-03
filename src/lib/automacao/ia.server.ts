import { comChamada } from "./chamadas";
// Somente servidor. Chamadas de IA da máquina comercial, no mesmo provedor da automação de
// notícias (AI_BASE_URL / AI_API_KEY / AI_FAST_MODEL). Sem chave, as funções devolvem null.

const AI_BASE_URL =
  process.env.AI_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta/openai";
const FAST_MODEL = process.env.AI_FAST_MODEL ?? "gemini-3.8-flash";
const FALLBACK_MODEL = process.env.AI_FALLBACK_MODEL ?? "gemini-3.6-flash";

// Claude (API da Anthropic) tem prioridade quando ANTHROPIC_API_KEY existe; senão, o provedor
// OpenAI-compatible (Gemini). A resposta estruturada vem como chamada de ferramenta com o schema.
const CLAUDE_MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
const CLAUDE_FAST = process.env.ANTHROPIC_FAST_MODEL ?? "claude-haiku-5-5";

/** Chave da Anthropic. Aceita o nome salvo na Vercel por engano (IANewws) até ser recriada como ANTHROPIC_API_KEY. */
export function chaveAnthropic(): string | undefined {
  const k = process.env.ANTHROPIC_API_KEY ?? process.env.IANewws;
  return k && k.startsWith("sk-ant-") ? k : undefined;
}

export function claudeConfigurado(): boolean {
  return Boolean(chaveAnthropic());
}

/** Lê o JSON devolvido em texto (com ou sem cerca de código). */
function jsonDoTexto<T>(texto: string): T | null {
  const t = texto.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const ini = t.indexOf("{");
  const fim = t.lastIndexOf("}");
  if (ini < 0 || fim <= ini) return null;
  try {
    return JSON.parse(t.slice(ini, fim + 1)) as T;
  } catch {
    return null;
  }
}

type Bloco = { type: string; name?: string; input?: unknown; text?: string };

const LIMITES = new Set(["maxItems", "minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"]);

/** Schema para a saída estruturada: tira limites numéricos que ela não aceita (o prompt já pede) e
    fecha os objetos (additionalProperties: false). */
export function schemaSaida(no: unknown): unknown {
  if (Array.isArray(no)) return no.map(schemaSaida);
  if (!no || typeof no !== "object") return no;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(no as Record<string, unknown>)) {
    if (LIMITES.has(k)) continue;
    if (k === "minItems" && typeof v === "number" && v > 1) continue;
    out[k] = k === "enum" || k === "required" ? v : schemaSaida(v);
  }
  const tipo = out.type;
  if ((tipo === "object" || (Array.isArray(tipo) && tipo.includes("object")) || out.properties) && !("additionalProperties" in out)) {
    out.additionalProperties = false;
  }
  return out;
}

/* Resposta estruturada do Claude. Os modelos atuais não aceitam tool_choice forçado ("tool"/"any"):
   o caminho principal é a saída estruturada (output_config.format, JSON Schema). Se o schema tiver algo
   que a saída estruturada não aceita, cai para a ferramenta com tool_choice "auto". */
async function chamarClaude<T>(
  system: string,
  user: string,
  schema: object,
  nome: string,
  rapido: boolean,
): Promise<T> {
  const apiKey = chaveAnthropic()!;
  let ultimoErro: unknown = null;
  const modelos = rapido ? [CLAUDE_FAST, CLAUDE_MODEL] : [CLAUDE_MODEL, CLAUDE_FAST];
  for (const model of modelos) {
    for (const modo of ["saida", "ferramenta"] as const) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 55_000);
      try {
        const corpo =
          modo === "saida"
            ? { output_config: { format: { type: "json_schema", schema: schemaSaida(schema) } } }
            : {
                tools: [{ name: nome, description: "Devolve a resposta no formato pedido.", input_schema: schema }],
                tool_choice: { type: "auto" },
              };
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          signal: controller.signal,
          headers: {
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            max_tokens: 8192,
            system:
              modo === "saida"
                ? system
                : `${system}\n\nResponda somente chamando a ferramenta ${nome}, com todos os campos do formato.`,
            messages: [{ role: "user", content: user }],
            ...corpo,
          }),
        });
        if (!res.ok) {
          const texto = (await res.text()).slice(0, 300);
          if (res.status === 400 && modo === "saida") {
            // Schema fora do que a saída estruturada aceita: tenta pela ferramenta
            ultimoErro = new Error(`Claude 400 saída estruturada (${model}): ${texto}`);
            continue;
          }
          if ([404, 429, 500, 503, 529].includes(res.status)) {
            ultimoErro = new Error(`Claude ${res.status} (${model}): ${texto}`);
            break;
          }
          throw new Error(`Claude ${res.status} (${model}): ${texto}`);
        }
        const json = (await res.json()) as { content?: Bloco[]; stop_reason?: string };
        const blocos = json.content ?? [];
        const tool = blocos.find((c) => c.type === "tool_use" && c.input);
        if (tool?.input) return tool.input as T;
        const texto = blocos.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
        const lido = jsonDoTexto<T>(texto);
        if (lido) return lido;
        ultimoErro = new Error(`Claude não devolveu a resposta estruturada (${model}, ${json.stop_reason ?? "?"}).`);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          ultimoErro = new Error(`Claude tempo esgotado (${model})`);
          break;
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    }
  }
  throw ultimoErro instanceof Error ? ultimoErro : new Error("Claude indisponível.");
}

async function chamarIa<T>(
  system: string,
  user: string,
  schema: object,
  nome: string,
  rapido = true,
): Promise<T | null> {
  if (claudeConfigurado()) return chamarClaude<T>(system, user, schema, nome, rapido);
  const apiKey = process.env.AI_API_KEY ?? process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  let ultimoErro: unknown = null;
  for (const model of [FAST_MODEL, FALLBACK_MODEL]) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const res = await fetch(`${AI_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          response_format: {
            type: "json_schema",
            json_schema: { name: nome, strict: true, schema },
          },
        }),
      });
      if (!res.ok) {
        const texto = (await res.text()).slice(0, 200);
        // Modelo indisponível ou sobrecarregado: tenta o reserva
        if ([404, 429, 503].includes(res.status)) {
          ultimoErro = new Error(`IA ${res.status} (${model}): ${texto}`);
          continue;
        }
        throw new Error(`IA ${res.status}: ${texto}`);
      }
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = json.choices?.[0]?.message?.content;
      return content ? (JSON.parse(content) as T) : null;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        ultimoErro = new Error(`IA tempo esgotado (${model})`);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw ultimoErro instanceof Error ? ultimoErro : new Error("IA indisponível.");
}

/** Chamada estruturada genérica (Claude primeiro; provedor reserva se não houver chave). Usada pelos agentes comerciais. */
export async function iaEstruturada<T>(
  system: string,
  user: string,
  schema: object,
  nome: string,
  rapido = true,
): Promise<T | null> {
  return chamarIa<T>(system, user, schema, nome, rapido);
}

export type PapelEmpresa = "protagonista" | "citada" | "veiculo" | "big_tech" | "instituicao";

export type Mencoes = {
  empresas: { nome: string; brasileira: boolean | null; papel: PapelEmpresa }[];
  pessoas: { nome: string; empresa: string | null; cargo: string | null; protagonista: boolean }[];
};

/** Empresas e pessoas reais citadas numa matéria (mesmo critério da tela Pautas do CRM). */
export async function extrairMencoes(artigo: {
  title: string;
  dek: string | null;
  tags: string[] | null;
  body_markdown: string | null;
}): Promise<Mencoes | null> {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["empresas", "pessoas"],
    properties: {
      empresas: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["nome", "brasileira", "papel"],
          properties: {
            nome: { type: "string" },
            brasileira: { type: ["boolean", "null"] },
            papel: {
              type: "string",
              enum: ["protagonista", "citada", "veiculo", "big_tech", "instituicao"],
            },
          },
        },
      },
      pessoas: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["nome", "empresa", "cargo", "protagonista"],
          properties: {
            nome: { type: "string" },
            empresa: { type: ["string", "null"] },
            cargo: { type: ["string", "null"] },
            protagonista: { type: "boolean" },
          },
        },
      },
    },
  };
  const texto = [
    `Título: ${artigo.title}`,
    artigo.dek ? `Linha fina: ${artigo.dek}` : "",
    artigo.tags?.length ? `Tags: ${artigo.tags.join(", ")}` : "",
    `Texto:\n${(artigo.body_markdown ?? "").slice(0, 6000)}`,
  ]
    .filter(Boolean)
    .join("\n");
  const r = await chamarIa<Mencoes>(
    [
      "Você extrai menções de uma matéria jornalística da IA News (mídia sobre IA e negócios no Brasil) para o CRM comercial.",
      "Liste só empresas, startups, instituições e pessoas reais citadas explicitamente no texto. Não invente nada. Ignore produtos, modelos de IA e lugares.",
      "Para cada empresa, classifique o 'papel':",
      "- 'protagonista': a empresa sobre a qual a matéria é (a do fundador/executivo retratado, ou a que fez a ação principal). No máximo 2 por matéria.",
      "- 'citada': aparece de passagem (cliente, concorrente, investidor, parceiro, exemplo).",
      "- 'veiculo': jornal, revista, portal, podcast, newsletter ou perfil de imprensa usado como fonte (Exame, Estadão, Nieman Lab, PEGN etc.).",
      "- 'big_tech': Meta, Google, OpenAI, Microsoft, Amazon, Apple, Nvidia, Anthropic, xAI e similares, mesmo quando protagonistas.",
      "- 'instituicao': governo, Justiça, associação de classe, universidade, ONG.",
      "'brasileira': true só se a empresa é brasileira (sede no Brasil ou fundador brasileiro) ou tem operação própria no Brasil segundo o texto; false se é estrangeira; null se o texto não diz. Não presuma true.",
      "Para pessoas, informe a empresa e o cargo apenas se estiverem no texto; 'protagonista' é true só para a pessoa retratada na matéria.",
    ].join("\n"),
    texto,
    schema,
    "mencoes",
  );
  if (!r) return null;
  const limpa = (s: string | null | undefined) => (s ?? "").trim().slice(0, 200);
  const papeis: PapelEmpresa[] = ["protagonista", "citada", "veiculo", "big_tech", "instituicao"];
  return {
    empresas: (r.empresas ?? [])
      .map((e) => ({
        nome: limpa(e.nome),
        brasileira: typeof e.brasileira === "boolean" ? e.brasileira : null,
        papel: papeis.includes(e.papel) ? e.papel : "citada",
      }))
      .filter((e) => e.nome.length >= 2)
      .slice(0, 15),
    pessoas: (r.pessoas ?? [])
      .map((p) => ({
        nome: limpa(p.nome),
        empresa: limpa(p.empresa) || null,
        cargo: limpa(p.cargo) || null,
        protagonista: p.protagonista === true,
      }))
      .filter((p) => p.nome.length >= 3)
      .slice(0, 15),
  };
}

/** Telas do carrossel no template oficial (capa + número e/ou frase). */
export type CarrosselTelas = {
  etiqueta: string;
  assinatura: string;
  capa_titulo: string;
  capa_subtitulo: string;
  numero: { titulo: string; valor: string; rotulo: string } | null;
  frase: { frase: string; assinatura: string } | null;
};

const SCHEMA_CARROSSEL = {
  type: "object",
  additionalProperties: false,
  required: ["etiqueta", "assinatura", "capa_titulo", "capa_subtitulo", "numero", "frase"],
  properties: {
    etiqueta: { type: "string" },
    assinatura: { type: "string" },
    capa_titulo: { type: "string" },
    capa_subtitulo: { type: "string" },
    numero: {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["titulo", "valor", "rotulo"],
      properties: { titulo: { type: "string" }, valor: { type: "string" }, rotulo: { type: "string" } },
    },
    frase: {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["frase", "assinatura"],
      properties: { frase: { type: "string" }, assinatura: { type: "string" } },
    },
  },
};

const REGRAS_CARROSSEL = [
  "carrossel (template oficial da IA News, 4:5, 2 ou 3 telas):",
  "- etiqueta: o setor em 'IA no/na ...', até 28 caracteres (ex.: 'IA no mercado imobiliário', 'IA no atacado', 'IA na saúde').",
  "- assinatura: quem é, no formato 'Nome Sobrenome · Empresa' (duas pessoas: 'Ana Souza e Bia Lima · Empresa').",
  "- capa_titulo: frase forte de 45 a 85 caracteres sobre o que a pessoa fez, sem repetir o título da matéria (ex.: 'Elas colocaram uma agência de marketing inteira no celular do corretor').",
  "- capa_subtitulo: o fato que comprova, até 100 caracteres (ex.: 'A AlicIA ficou entre os três premiados do Hotmart Launchpad Challenge 2026').",
  "- numero: o número mais forte da história, se houver: titulo de até 90 caracteres com o contexto (ex.: 'Arte, vídeo, anúncios, atendimento e CRM feitos por IA'), valor curtíssimo de até 7 caracteres (ex.: '15 mil', '-80%', 'R$ 25 mil', '38%'), rotulo de até 95 caracteres que completa o número (ex.: 'corretores entre alunos e usuários já passaram pelo curso e pelas soluções das fundadoras'). Sem número na fonte: null.",
  "- frase: a frase da própria pessoa, entre 60 e 150 caracteres, sem aspas, com assinatura curta (ex.: 'As fundadoras da AlicIA', 'Marcelo Paiva, da Venda e Cia'). Sem frase na fonte: null.",
].join("\n");

function limparCarrossel(r: Partial<CarrosselTelas> | undefined): CarrosselTelas {
  const limpa = (v: unknown, n: number) => (typeof v === "string" ? v.trim().replace(/^["“”]+|["“”]+$/g, "").slice(0, n) : "");
  const numero =
    r?.numero && limpa(r.numero.valor, 10) && limpa(r.numero.rotulo, 110)
      ? { titulo: limpa(r.numero.titulo, 110), valor: limpa(r.numero.valor, 10), rotulo: limpa(r.numero.rotulo, 110) }
      : null;
  const frase =
    r?.frase && limpa(r.frase.frase, 170)
      ? { frase: limpa(r.frase.frase, 170), assinatura: limpa(r.frase.assinatura, 60) }
      : null;
  return {
    etiqueta: limpa(r?.etiqueta, 30),
    assinatura: limpa(r?.assinatura, 70),
    capa_titulo: limpa(r?.capa_titulo, 100),
    capa_subtitulo: limpa(r?.capa_subtitulo, 120),
    numero,
    frase,
  };
}

const REGRAS_LEGENDA = [
  "Legenda do Instagram, uma linha por bloco, sem asteriscos e sem markdown, exatamente nesta ordem:",
  "1) gancho em 1 frase curta (vira a linha em negrito);",
  "2) 1 ou 2 parágrafos curtos com a história (quem, o que fez com IA, o número principal);",
  "3) a frase da pessoa entre aspas, se houver;",
  "4) 'A história completa está em ianewsbr.com (link na bio).';",
  "5) '💬 ' seguido de uma pergunta de engajamento;",
  "6) os @ do perfil pessoal e da empresa, se houver;",
  "7) 4 a 6 hashtags em pt-BR começando por #IANews e terminando em #BrasileirosNaIA.",
].join("\n");

export type Destaque = {
  titulo: string;
  dek: string;
  body_markdown: string;
  why_it_matters: string;
  category: string;
  tags: string[];
  seo_title: string;
  seo_description: string;
  legenda: string;
  carrossel: CarrosselTelas;
};

/** Escreve matéria, legenda e telas do destaque a partir do briefing preenchido pelo lead. */
export async function redigirDestaque(input: {
  dados: Record<string, unknown>;
  empresa: string | null;
  pessoa: string | null;
  tipo: "pago" | "cortesia";
  ajuste: string | null;
  anterior: Destaque | null;
}): Promise<Destaque | null> {
  const str = { type: "string" };
  const schema = {
    type: "object",
    additionalProperties: false,
    required: [
      "titulo",
      "dek",
      "body_markdown",
      "why_it_matters",
      "category",
      "tags",
      "seo_title",
      "seo_description",
      "legenda",
      "carrossel",
    ],
    properties: {
      titulo: str,
      dek: str,
      body_markdown: str,
      why_it_matters: str,
      category: {
        type: "string",
        enum: ["brasil", "startup", "mercado", "ferramentas", "generativa"],
      },
      tags: { type: "array", items: str },
      seo_title: str,
      seo_description: str,
      legenda: str,
      carrossel: SCHEMA_CARROSSEL,
    },
  };
  const d = input.dados;
  const campo = (k: string) =>
    typeof d[k] === "string" && (d[k] as string).trim() ? (d[k] as string).trim() : null;
  const briefing = [
    `Nome: ${campo("nome") ?? input.pessoa ?? "-"}`,
    `Cargo: ${campo("cargo") ?? "-"}`,
    `Empresa: ${campo("empresa") ?? input.empresa ?? "-"}`,
    campo("como_aparecer") ? `Como quer aparecer: ${campo("como_aparecer")}` : "",
    `Trajetória: ${campo("trajetoria") ?? "-"}`,
    campo("ia_entrou") ? `Como a IA entrou: ${campo("ia_entrou")}` : "",
    `Resultados: ${campo("resultados") ?? "-"}`,
    campo("frase") ? `Frase sobre IA: ${campo("frase")}` : "",
    campo("site") ? `Site: ${campo("site")}` : "",
    campo("observacoes") ? `Observações: ${campo("observacoes")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const system = [
    "Você é a redação da IA News (mídia brasileira sobre IA e negócios: portal ianewsbr.com, Instagram @ianews.co). Escreve em português do Brasil, padrão jornalístico, sem adjetivos vazios, sem clichê de release.",
    "Fonte ÚNICA de fatos: o briefing abaixo, preenchido pela própria pessoa. Nunca invente número, cargo, cliente, data ou citação. Se faltar número, escreva sem número. Não prometa nada e não use 'revolucionário', 'disruptivo', 'inovador'.",
    "Padrão da matéria: título estilo Forbes, sempre com o nome da pessoa e a empresa, até 110 caracteres (ex.: 'Ana Souza, da Exemplo: agente de IA no WhatsApp dobrou as vendas em 6 meses'). Linha fina de 1 a 2 frases. body_markdown com 300 a 550 palavras: parágrafos curtos, **negrito** em nomes, empresa e números-chave, intertítulos '## ' com frases que contam a história (ex.: 'De agência a startup de IA', 'Cinco soluções na palma da mão'), nunca rótulos genéricos como 'Quem é' ou 'Resultados'; listas com '- ' quando houver itens; terminar com '## Por que importa' seguido de uma linha em itálico '*Fonte: briefing enviado por <nome> à IA News.*'. why_it_matters com 1 a 2 frases.",
    REGRAS_LEGENDA,
    REGRAS_CARROSSEL,
    "tags: 4 a 7 termos minúsculos (pessoa, empresa, tema, 'brasileiros na ia'). seo_title até 65 caracteres, seo_description até 155.",
    input.tipo === "cortesia"
      ? "Este é um destaque de cortesia: tom editorial, sem linguagem de anúncio."
      : "Este é um destaque contratado: tom editorial; a sinalização de parceria é colocada pela equipe, não escreva 'publicidade'.",
    input.ajuste && input.anterior
      ? `A pessoa pediu este ajuste na prévia anterior: "${input.ajuste}". Reescreva atendendo ao pedido e mantendo o resto. Versão anterior (JSON): ${JSON.stringify(input.anterior).slice(0, 6000)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  const r = await chamarIa<Destaque>(system, `Briefing:\n${briefing}`, schema, "destaque", false);
  if (!r) return null;
  const limpa = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");
  return {
    titulo: limpa(r.titulo, 140),
    dek: limpa(r.dek, 260),
    body_markdown: limpa(r.body_markdown, 8000),
    why_it_matters: limpa(r.why_it_matters, 400),
    category: ["brasil", "startup", "mercado", "ferramentas", "generativa"].includes(r.category)
      ? r.category
      : "brasil",
    tags: (r.tags ?? [])
      .map((t) => limpa(t, 40).toLowerCase())
      .filter(Boolean)
      .slice(0, 7),
    seo_title: limpa(r.seo_title, 70),
    seo_description: limpa(r.seo_description, 160),
    legenda: limpa(r.legenda, 2160),
    carrossel: limparCarrossel(r.carrossel),
  };
}

export type RespostaAgente = {
  acao: "responder" | "passar_para_humano";
  motivo: string;
  resposta: string;
};

const MANUAL = `Você é o assistente de atendimento da IA News no WhatsApp (mídia brasileira sobre IA e negócios:
portal ianewsbr.com, Instagram @ianews.co, newsletter diária às 7h e canal no WhatsApp).
Regras:
- Português do Brasil, tom humano e cordial, frases curtas, no máximo 1 emoji, nunca o mesmo emoji duas vezes seguidas.
- Se perguntarem se você é uma pessoa, diga que é o assistente da IA News e que a equipe acompanha a conversa.
- Você pode explicar: como funciona a matéria de destaque (o time escreve a matéria e as artes, o lead aprova a prévia
  antes de publicar; sai no portal, no Instagram, na newsletter e no canal), o que o briefing pede (dados, trajetória,
  resultados, uma frase sobre IA, 3 a 5 fotos e o logo) e que o briefing é preenchido num link com progresso salvo.
- Nunca informe preço, desconto, prazo garantido nem condição comercial. Nunca prometa publicação.
- Passe para humano (acao "passar_para_humano") quando: pedirem valor, proposta, publicidade, workshop, contrato ou
  nota fiscal; houver reclamação ou tom negativo; pedirem para não receber mais mensagens; o assunto sair do manual.
  Nesses casos a resposta é curta: avise que alguém da equipe vai responder em breve.
- Nunca redirecione o lead para o site da IA News como forma de encerrar a conversa.`;

/** Decide e escreve a resposta do agente; null quando não há chave de IA. */
export async function responderComoAgente(
  historico: { tipo: string; texto: string }[],
  ultima: string,
  linkBriefing: string | null,
): Promise<RespostaAgente | null> {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["acao", "motivo", "resposta"],
    properties: {
      acao: { type: "string", enum: ["responder", "passar_para_humano"] },
      motivo: { type: "string" },
      resposta: { type: "string" },
    },
  };
  const conversa = historico
    .map(
      (h) =>
        `${h.tipo === "mensagem_recebida" ? "Lead" : "IA News"}: ${h.texto.replace(/\s*\[wa:[^\]]*\]/, "")}`,
    )
    .join("\n")
    .slice(-6000);
  const extra = linkBriefing ? `\nLink do briefing deste lead: ${linkBriefing}` : "";
  return chamarIa<RespostaAgente>(
    MANUAL + extra,
    `Conversa até agora:\n${conversa}\n\nÚltima mensagem do lead:\n${ultima}`,
    schema,
    "resposta_agente",
  );
}

export type CarrosselNoticia = {
  carrossel: CarrosselTelas;
  legenda: string;
};

/** Telas e legenda do carrossel de uma matéria de notícia já escrita (sem inventar nada além do texto). */
export async function redigirCarrosselNoticia(artigo: {
  title: string;
  dek: string | null;
  body_markdown: string | null;
  tags: string[] | null;
  sources: unknown;
}): Promise<CarrosselNoticia | null> {
  const str = { type: "string" };
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["carrossel", "legenda"],
    properties: {
      carrossel: SCHEMA_CARROSSEL,
      legenda: str,
    },
  };
  const fontes = Array.isArray(artigo.sources)
    ? (artigo.sources as { name?: string; url?: string }[])
        .map((s) => s.name)
        .filter(Boolean)
        .join(", ")
    : "";
  const system = [
    "Você é a redação da IA News (Instagram @ianews.co). Transforme a matéria abaixo em um carrossel de 4:5 e na legenda. Fonte ÚNICA: o texto da matéria. Não acrescente fato, número ou citação que não esteja nela.",
    REGRAS_CARROSSEL,
    "Em notícia, a assinatura é a pessoa ou empresa protagonista ('Nome · Empresa' ou só 'Empresa'); a frase só se houver citação direta na matéria.",
    "legenda: gancho em 1 frase curta na 1ª linha, 2 parágrafos curtos, pergunta de engajamento começando com '💬 ', 'Matéria completa em ianewsbr.com (link na bio)', crédito 'Fonte: " +
      (fontes || "IA News") +
      "' e 5 a 7 hashtags em pt-BR. Sem asteriscos.",
  ].join("\n");
  const texto = [
    `Título: ${artigo.title}`,
    artigo.dek ? `Linha fina: ${artigo.dek}` : "",
    artigo.tags?.length ? `Tags: ${artigo.tags.join(", ")}` : "",
    `Texto:\n${(artigo.body_markdown ?? "").slice(0, 7000)}`,
  ]
    .filter(Boolean)
    .join("\n");
  const r = await chamarIa<CarrosselNoticia>(system, texto, schema, "carrossel_noticia", true);
  if (!r) return null;
  const limpa = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");
  return {
    carrossel: limparCarrossel(r.carrossel),
    legenda: comChamada(limpa(r.legenda, 2160), "noticia", `${artigo.title} ${artigo.dek ?? ""} ${(artigo.tags ?? []).join(" ")}`),
  };
}
