import React from "react";
import { render } from "@react-email/render";
import { EmailAPIError, sendEmail, sendEmailBatch } from "@/lib/email.server";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  DailyNewsletter,
  type NewsletterArticle,
  type NewsletterBrief,
  type NewsletterFeature,
  type NewsletterRankingAnalysis,
  type NewsletterRankItem,
} from "@/lib/newsletter-template";
import { NEWSLETTER_PREVIEW_ARTICLES } from "@/lib/email-templates/daily-newsletter";
import {
  Edicao7h,
  ParaQuemDecide,
  numeroDe,
  type EdicaoFormato,
  type NumeroDaSemana,
} from "@/lib/email-templates/ianews-edicoes";

export const SITE_URL = process.env.NEWSLETTER_SITE_URL?.trim() || "https://ianewsbr.com";
export const SENDER_DOMAIN = process.env.EMAIL_SENDER_DOMAIN?.trim() || "ianewsbr.com";
export const FROM_ADDRESS = process.env.EMAIL_FROM?.trim() || `IA News <news@${SENDER_DOMAIN}>`;
const REPLY_TO = process.env.EMAIL_REPLY_TO?.trim() || "comercial@ianewsbr.com";

const ARTICLE_FIELDS =
  "slug, title, dek, category, why_it_matters, read_minutes, cover_image_url, published_at";
const MAX_ARTICLES = 20;

export type NewsletterRunOptions = {
  limit?: number;
  triggeredBy?: string;
  testEmail?: string | null;
};

export type NewsletterRunResult = {
  ok: boolean;
  sendId: string | null;
  subject: string;
  recipients: number;
  delivered: number;
  failed: number;
  message: string;
  skipped?: boolean;
};

/* ---------- datas no fuso de Brasília (UTC-3, sem horário de verão) ---------- */

const BRT_OFFSET_H = 3;

function brtParts(date = new Date()) {
  const d = new Date(date.getTime() - BRT_OFFSET_H * 3600 * 1000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
}

/** Início do dia (00:00 em Brasília) em UTC. */
function brtDayStart(date = new Date()) {
  const p = brtParts(date);
  return new Date(Date.UTC(p.y, p.m, p.d, BRT_OFFSET_H, 0, 0));
}

export function brtDateISO(date = new Date()) {
  const p = brtParts(date);
  return `${p.y}-${String(p.m + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

function editionLabel(date = new Date()) {
  const s = date.toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "America/Sao_Paulo",
  });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Top do Ranking IA para o bloco da newsletter (falha silenciosa: a edição sai sem o bloco). */
async function rankingTop(): Promise<NewsletterRankItem[]> {
  try {
    const { data } = await supabaseAdmin
      .from("ai_tools")
      .select("name, maker, rank_position, previous_position, weekly_score")
      .eq("is_active", true)
      .not("rank_position", "is", null)
      .order("rank_position", { ascending: true })
      .limit(3);
    return (
      (data ?? []) as {
        name: string;
        maker: string | null;
        rank_position: number;
        previous_position: number | null;
        weekly_score: number | null;
      }[]
    ).map((r) => ({
      name: r.name,
      maker: r.maker,
      position: r.rank_position,
      previous: r.previous_position,
      score: r.weekly_score,
    }));
  } catch {
    return [];
  }
}

/* ---------- seleção das matérias ---------- */

/** Slugs que já saíram em alguma edição desde `since`. */
async function slugsEnviados(since: Date, until: Date) {
  const { data } = await supabaseAdmin
    .from("newsletter_sends")
    .select("article_slugs")
    .in("status", ["sent", "partial", "running"])
    .gte("created_at", since.toISOString())
    .lt("created_at", until.toISOString());
  return new Set(
    ((data ?? []) as { article_slugs: string[] | null }[]).flatMap((r) => r.article_slugs ?? []),
  );
}

/**
 * Matérias da Edição das 7h: tudo o que foi publicado nos últimos 2 dias (00:00 de Brasília)
 * e ainda não saiu em nenhuma edição. Como as edições se alternam, o dia da "Para quem decide"
 * não deixa matéria para trás. Sem nada novo, usa as das últimas 72h ainda não enviadas.
 */
export async function articlesForEdition(now = new Date(), limit = MAX_ARTICLES) {
  const todayStart = brtDayStart(now);
  const used = await slugsEnviados(
    new Date(todayStart.getTime() - 5 * 24 * 3600 * 1000),
    todayStart,
  );
  const query = (hours: number) =>
    supabaseAdmin
      .from("articles")
      .select(ARTICLE_FIELDS)
      .eq("status", "published")
      .lte("published_at", new Date().toISOString())
      .gte("published_at", new Date(todayStart.getTime() - hours * 3600 * 1000).toISOString())
      .lt("published_at", todayStart.toISOString())
      .or("origin.is.null,origin.neq.newsletter")
      .order("published_at", { ascending: false })
      .limit(limit * 3);
  const { data, error } = await query(48);
  if (error) throw new Error(`Falha ao carregar matérias: ${error.message}`);
  const fresh = ((data ?? []) as NewsletterArticle[])
    .filter((a) => !used.has(a.slug))
    .slice(0, limit);
  if (fresh.length > 0) return { articles: fresh, window: "ontem" as const };
  const { data: older } = await query(72);
  const rest = ((older ?? []) as NewsletterArticle[])
    .filter((a) => !used.has(a.slug))
    .slice(0, limit);
  return { articles: rest, window: "72h" as const };
}

/* ---------- formato do dia: as duas edições se alternam ---------- */

/** Dia 03/12/2026 abriu com a Edição das 7h; daí em diante, um dia cada formato. */
const BASE_7H = Date.UTC(2026, 11, 3);
export function formatoDoDia(editionDate: string): EdicaoFormato {
  const [y, m, d] = editionDate.split("-").map(Number);
  const dias = Math.round((Date.UTC(y!, m! - 1, d!) - BASE_7H) / 86400000);
  return ((dias % 2) + 2) % 2 === 0 ? "7h" : "decide";
}

const CASO_CATS = new Set(["brasil", "startup", "mercado", "ferramentas"]);

export type DecideData = {
  caso: NewsletterArticle;
  numeros: NumeroDaSemana[];
  casos: NewsletterArticle[];
  ontem: NewsletterArticle[];
};

/**
 * Conteúdo da "Para quem decide": o caso da semana (empresa brasileira com números, com foto),
 * os números da semana tirados dos títulos, mais três casos e o que saiu ontem.
 * Nunca repete o caso das últimas edições deste formato.
 */
export async function dataParaDecide(now = new Date()): Promise<DecideData | null> {
  const todayStart = brtDayStart(now);
  const since = new Date(todayStart.getTime() - 7 * 24 * 3600 * 1000);
  const [{ data, error }, { data: antes }] = await Promise.all([
    supabaseAdmin
      .from("articles")
      .select(ARTICLE_FIELDS)
      .eq("status", "published")
      .lte("published_at", new Date().toISOString())
      .gte("published_at", since.toISOString())
      .lt("published_at", todayStart.toISOString())
      .or("origin.is.null,origin.neq.newsletter")
      .order("published_at", { ascending: false })
      .limit(80),
    supabaseAdmin
      .from("newsletter_sends")
      .select("article_slugs")
      .ilike("subject", "Para quem decide%")
      .gte("created_at", new Date(todayStart.getTime() - 30 * 24 * 3600 * 1000).toISOString())
      .lt("created_at", todayStart.toISOString()),
  ]);
  if (error) throw new Error(`Falha ao carregar matérias: ${error.message}`);
  const jaUsados = new Set(
    ((antes ?? []) as { article_slugs: string[] | null }[]).flatMap((r) => r.article_slugs ?? []),
  );
  const lista = ((data ?? []) as (NewsletterArticle & { published_at: string })[]).filter(
    (a) => !jaUsados.has(a.slug),
  );
  const comFoto = lista.filter((a) => a.cover_image_url && CASO_CATS.has(a.category));
  if (!comFoto.length) return null;

  const pontos = (a: NewsletterArticle, i: number) =>
    (numeroDe(a) ? 3 : 0) +
    (a.why_it_matters ? 2 : 0) +
    (a.category === "brasil" || a.category === "startup" ? 1 : 0) -
    i * 0.05;
  const ordenados = comFoto
    .map((a, i) => ({ a, p: pontos(a, i) }))
    .sort((x, y) => y.p - x.p)
    .map((x) => x.a);
  const caso = ordenados[0]!;

  const numeros: NumeroDaSemana[] = [];
  for (const a of lista) {
    if (a.slug === caso.slug) continue;
    const n = numeroDe(a);
    if (n && !numeros.some((x) => x.valor === n.valor)) numeros.push(n);
    if (numeros.length === 4) break;
  }
  const naoNumeros = new Set(numeros.map((n) => n.slug));
  const casos = ordenados
    .filter((a) => a.slug !== caso.slug && !naoNumeros.has(a.slug))
    .slice(0, 3);
  const mostrados = new Set([
    caso.slug,
    ...casos.map((a) => a.slug),
    ...numeros.map((n) => n.slug),
  ]);
  const ontemInicio = new Date(todayStart.getTime() - 24 * 3600 * 1000);
  const ontem = lista
    .filter((a) => !mostrados.has(a.slug) && new Date(a.published_at) >= ontemInicio)
    .slice(0, 5);
  return { caso, numeros, casos, ontem };
}

/* ---------- curadoria do dia (tabela newsletter_editions) ---------- */

export type EditionExtras = {
  articlesWindow?: "ontem" | "recentes";
  feature: NewsletterFeature | null;
  briefs: NewsletterBrief[];
  ranking: NewsletterRankItem[];
  rankingAnalysis: NewsletterRankingAnalysis | null;
};

/** Lê a curadoria da data (Destaque, Em 30 segundos, Ranking). Sem curadoria, usa o Ranking do site. */
export async function loadEditionExtras(editionDate: string): Promise<EditionExtras> {
  type EditionRow = { destaque: any; briefs: any; ranking: any };
  let row = null as EditionRow | null;
  try {
    const { data } = await supabaseAdmin
      .from("newsletter_editions" as never)
      .select("destaque, briefs, ranking")
      .eq("edition_date", editionDate)
      .maybeSingle();
    row = (data as EditionRow | null) ?? null;
  } catch {
    row = null;
  }
  const d = row?.destaque;
  const feature: NewsletterFeature | null =
    d && typeof d.title === "string" && typeof d.url === "string"
      ? {
          title: String(d.title).slice(0, 220),
          dek: d.dek ?? null,
          why_it_matters: d.why_it_matters ?? null,
          category: d.category ?? null,
          image_url:
            typeof d.image_url === "string" && /^https:\/\//.test(d.image_url) ? d.image_url : null,
          image_credit: d.image_credit ?? null,
          url: String(d.url),
          source_name: d.source_name ?? null,
        }
      : null;
  const briefs: NewsletterBrief[] = Array.isArray(row?.briefs)
    ? (row!.briefs as any[])
        .filter((b) => b && typeof b.title === "string")
        .slice(0, 6)
        .map((b) => ({
          title: String(b.title),
          summary: b.summary ?? null,
          source_name: b.source_name ?? null,
          url: typeof b.url === "string" ? b.url : null,
        }))
    : [];
  const r = row?.ranking;
  const curatedItems: NewsletterRankItem[] = Array.isArray(r?.items)
    ? (r.items as any[]).slice(0, 3).map((it, i) => ({
        name: String(it.name ?? ""),
        maker: it.maker ?? null,
        position: Number(it.position ?? i + 1),
        previous: it.previous ?? null,
        score: null,
        note: it.note ?? null,
      }))
    : [];
  const rankingAnalysis: NewsletterRankingAnalysis | null =
    r && typeof r.analysis === "string"
      ? {
          analysis: r.analysis,
          source_name: r.source_name ?? null,
          source_url: r.source_url ?? null,
          as_of: r.as_of ?? null,
        }
      : null;
  return {
    feature,
    briefs,
    ranking: curatedItems.length ? curatedItems : await rankingTop(),
    rankingAnalysis,
  };
}

/* ---------- renderização ---------- */

const NAME_TOKEN = "__IANEWS_NAME__";
const UNSUB_TOKEN = "__IANEWS_UNSUB__";

function escapeHtml(v: string) {
  return v.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

export const unsubscribeUrlFor = (token: string) => `${SITE_URL}/descadastrar?t=${token}`;
const oneClickUrlFor = (token: string) => `${SITE_URL}/api/public/unsubscribe?t=${token}`;

function plainText(
  articles: NewsletterArticle[],
  label: string,
  unsub: string,
  extras?: EditionExtras,
) {
  const lines = [`IANews — ${label}`, ""];
  if (extras?.feature)
    lines.push(
      "DESTAQUE DA SEMANA",
      extras.feature.title,
      extras.feature.dek ?? "",
      extras.feature.url,
      "",
    );
  if (extras?.briefs.length) {
    lines.push("EM 30 SEGUNDOS");
    extras.briefs.forEach((b, i) =>
      lines.push(
        `${i + 1}. ${b.title}${b.summary ? ` ${b.summary}` : ""}${b.url ? ` ${b.url}` : ""}`,
      ),
    );
    lines.push("");
  }
  if (articles.length) {
    lines.push("ONTEM NA IANEWS");
    articles.forEach((a, i) =>
      lines.push(`${i + 1}. ${a.title}\n${a.dek ?? ""}\n${SITE_URL}/materia/${a.slug}\n`),
    );
  }
  lines.push("", `Cancelar inscrição: ${unsub}`);
  return lines.join("\n");
}

/** Mensagens legíveis para os erros mais comuns do serviço de e-mail. */
function friendlyEmailError(err: unknown): string {
  if (err instanceof EmailAPIError) {
    if (err.code === "domain_not_verified") return "Domínio remetente não verificado no Resend.";
    if (err.code === "missing_api_key") return "RESEND_API_KEY não configurada.";
    if (err.code === "quota_exceeded") return "Cota diária/mensal do Resend esgotada.";
    if (err.status === 401 || err.status === 403)
      return "Chave do Resend inválida ou sem permissão.";
    if (err.status === 429)
      return `Limite de envio atingido. Tente em ${err.retryAfterSeconds ?? 60}s.`;
    return `Resend recusou o envio (${err.code ?? err.status}): ${err.message}`.slice(0, 300);
  }
  return err instanceof Error ? err.message : String(err);
}

function isFatal(err: unknown) {
  return (
    err instanceof EmailAPIError &&
    (["domain_not_verified", "missing_api_key", "quota_exceeded"].includes(err.code) ||
      err.status === 401 ||
      err.status === 403)
  );
}

const TK_TOKEN = "__IANEWS_TK__";

function subjectFor(articles: NewsletterArticle[], feature?: NewsletterFeature | null) {
  const first = feature?.title ?? articles[0]?.title ?? "As notícias de IA de ontem";
  const others = feature ? articles.length : articles.length - 1;
  const more = others > 0 ? ` (+${others})` : "";
  return `${first}${more}`.slice(0, 180);
}

function plainDecide(d: DecideData, label: string, unsub: string) {
  const url = (slug: string) => `${SITE_URL}/materia/${slug}`;
  const lines = [
    `IA News · Para quem decide · ${label}`,
    "",
    "O CASO DA SEMANA",
    d.caso.title,
    d.caso.dek ?? "",
    url(d.caso.slug),
    "",
  ];
  if (d.caso.why_it_matters)
    lines.push("O QUE LEVAR PARA A SUA EMPRESA", d.caso.why_it_matters, "");
  if (d.numeros.length) {
    lines.push("OS NÚMEROS DA SEMANA");
    d.numeros.forEach((n) => lines.push(`${n.valor}: ${n.texto} ${url(n.slug)}`));
    lines.push("");
  }
  if (d.casos.length) {
    lines.push("QUEM ESTÁ FAZENDO");
    d.casos.forEach((a) => lines.push(`${a.title}\n${url(a.slug)}`));
    lines.push("");
  }
  lines.push(
    `Fale com a IA News: ${SITE_URL}/empresas`,
    `Envie sua pauta: ${SITE_URL}/sua-pauta`,
    "",
    `Cancelar inscrição: ${unsub}`,
  );
  return lines.join("\n");
}

type Edicao = {
  formato: EdicaoFormato;
  subject: string;
  slugs: string[];
  /** HTML e texto de um destinatário (primeiro nome e token de descadastro/avaliação). */
  build: (name: string | null, token: string | null) => { html: string; text: string };
  /** Só para a prévia: falso quando não há matéria nova e a prévia usa exemplos. */
  live: boolean;
};

/**
 * Monta a edição de uma data no formato do dia (ou no pedido). Na "Para quem decide" sem caso
 * disponível, cai para a Edição das 7h. Devolve null quando não há nada novo para enviar.
 */
export async function montarEdicao(
  now: Date,
  opts: { limit?: number; formato?: EdicaoFormato; fallbackLatest?: boolean } = {},
): Promise<Edicao | null> {
  const limit = Math.max(1, Math.min(25, opts.limit ?? MAX_ARTICLES));
  const label = editionLabel(now);
  const editionDate = brtDateISO(now);
  const formato = opts.formato ?? formatoDoDia(editionDate);
  const feedbackBase = (fmt: EdicaoFormato) =>
    `${SITE_URL}/api/public/newsletter-feedback?e=${editionDate}&f=${fmt}&t=${TK_TOKEN}&v=`;

  const finalize = async (
    fmt: EdicaoFormato,
    element: (name: string | null) => React.ReactElement,
    text: (unsub: string) => string,
    subject: string,
    slugs: string[],
    live: boolean,
  ): Promise<Edicao> => {
    const [withName, noName] = await Promise.all([
      render(element(NAME_TOKEN)),
      render(element(null)),
    ]);
    return {
      formato: fmt,
      subject,
      slugs,
      live,
      build: (name, token) => {
        const unsub = token ? unsubscribeUrlFor(token) : `${SITE_URL}/newsletter`;
        const html = (name ? withName.split(NAME_TOKEN).join(escapeHtml(name)) : noName)
          .split(UNSUB_TOKEN)
          .join(unsub)
          .split(TK_TOKEN)
          .join(token ?? "");
        return { html, text: text(unsub) };
      },
    };
  };

  if (formato === "decide") {
    const d = await dataParaDecide(now);
    if (d) {
      const base = {
        label,
        siteUrl: SITE_URL,
        editionDate,
        unsubscribeUrl: UNSUB_TOKEN,
        feedbackBase: feedbackBase("decide"),
        ...d,
      };
      return finalize(
        "decide",
        (name) => React.createElement(ParaQuemDecide, { ...base, recipientName: name }),
        (unsub) => plainDecide(d, label, unsub),
        `Para quem decide: ${d.caso.title}`.slice(0, 180),
        [d.caso.slug, ...d.casos.map((a) => a.slug), ...d.numeros.map((n) => n.slug)],
        true,
      );
    }
  }

  const sel = await articlesForEdition(now, limit);
  let articles = sel.articles;
  const extras = await loadEditionExtras(editionDate);
  let live = articles.length > 0 || Boolean(extras.feature);
  if (!live) {
    if (!opts.fallbackLatest) return null;
    const { data } = await supabaseAdmin
      .from("articles")
      .select(ARTICLE_FIELDS)
      .eq("status", "published")
      .lte("published_at", new Date().toISOString())
      .order("published_at", { ascending: false })
      .limit(8);
    articles = (data ?? []) as NewsletterArticle[];
    if (!articles.length) articles = NEWSLETTER_PREVIEW_ARTICLES;
    live = false;
  }
  const feature = extras.feature;
  const manchete = feature ? null : (articles[0] ?? null);
  const rest = feature ? articles : articles.slice(1);
  const rapidas = rest.slice(0, 4);
  const mais = rest.slice(4, 11);
  const base = {
    label,
    siteUrl: SITE_URL,
    editionDate,
    unsubscribeUrl: UNSUB_TOKEN,
    feedbackBase: feedbackBase("7h"),
    feature,
    manchete,
    rapidas,
    mais,
    ranking: extras.ranking,
  };
  const shown = [...(manchete ? [manchete] : []), ...rapidas, ...mais];
  return finalize(
    "7h",
    (name) => React.createElement(Edicao7h, { ...base, recipientName: name }),
    (unsub) => plainText(shown, label, unsub, extras),
    subjectFor(shown, feature),
    shown.map((a) => a.slug),
    live,
  );
}

/** HTML da edição de uma data, para o painel e o "ver no navegador" (/edicao?data=AAAA-MM-DD&formato=decide). */
export async function renderNewsletterPreview(
  opts: { latest?: number; date?: string; formato?: EdicaoFormato } = {},
): Promise<{ html: string; subject: string; live: boolean; formato: EdicaoFormato }> {
  const at =
    opts.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date)
      ? new Date(`${opts.date}T10:00:00Z`)
      : new Date();
  const ed = await montarEdicao(at, {
    formato: opts.formato,
    fallbackLatest: true,
    limit: opts.latest,
  });
  const { html } = ed!.build(null, null);
  return { html, subject: ed!.subject, live: ed!.live, formato: ed!.formato };
}

/* ---------- envio ---------- */

export async function runDailyNewsletter(
  options: NewsletterRunOptions = {},
): Promise<NewsletterRunResult> {
  const limit = Math.max(1, Math.min(25, options.limit ?? MAX_ARTICLES));
  const triggeredBy = options.triggeredBy ?? "cron";
  const now = new Date();
  const label = editionLabel(now);
  const editionDate = brtDateISO(now);
  const empty = (
    message: string,
    extra: Partial<NewsletterRunResult> = {},
  ): NewsletterRunResult => ({
    ok: false,
    sendId: null,
    subject: "",
    recipients: 0,
    delivered: 0,
    failed: 0,
    message,
    ...extra,
  });

  let ed: Edicao | null;
  try {
    ed = await montarEdicao(now, { limit, fallbackLatest: Boolean(options.testEmail) });
  } catch (err) {
    return empty(err instanceof Error ? err.message : String(err));
  }
  if (!ed) {
    return empty(
      "Nenhuma matéria nova desde a última edição e sem curadoria do dia. Edição não enviada.",
      { ok: true, skipped: true },
    );
  }
  const subject = ed.subject;
  const build = ed.build;
  const apiKey = process.env.RESEND_API_KEY;

  // Envio de teste: um único e-mail, sem registro de edição.
  if (options.testEmail) {
    if (!apiKey) return empty("RESEND_API_KEY não configurada.", { subject });
    try {
      const { html, text } = build(null, null);
      await sendEmail(
        {
          to: options.testEmail,
          from: FROM_ADDRESS,
          subject: `[Teste] ${subject}`,
          html,
          text,
          reply_to: REPLY_TO,
          label: `newsletter-${ed.formato}-test`,
        },
        { apiKey },
      );
      return {
        ok: true,
        sendId: null,
        subject,
        recipients: 1,
        delivered: 1,
        failed: 0,
        message: `Teste enviado para ${options.testEmail}.`,
      };
    } catch (err) {
      return empty(friendlyEmailError(err), { subject, recipients: 1, failed: 1 });
    }
  }

  const { data: leads, error: leadsError } = await supabaseAdmin
    .from("leads")
    .select("id, email, full_name, confirm_token")
    .eq("is_active", true)
    .is("unsubscribed_at", null)
    .order("created_at", { ascending: true })
    .limit(20000);
  if (leadsError) return empty(`Falha ao carregar assinantes: ${leadsError.message}`, { subject });
  const recipients = (leads ?? []) as {
    id: string;
    email: string;
    full_name: string | null;
    confirm_token: string | null;
  }[];

  // Registra a edição. Para o envio automático, o índice único garante uma edição por dia.
  const { data: sendRow, error: sendError } = await supabaseAdmin
    .from("newsletter_sends")
    .insert({
      subject,
      status: "running",
      kind: "daily",
      edition_date: editionDate,
      recipients_count: recipients.length,
      article_slugs: ed.slugs,
      triggered_by: triggeredBy,
    } as never)
    .select("id")
    .single();
  if (sendError || !sendRow) {
    if (sendError?.code === "23505") {
      return empty(`A edição de ${label} já foi enviada.`, { ok: true, skipped: true, subject });
    }
    return empty(`Falha ao registrar o envio: ${sendError?.message ?? "desconhecido"}`, {
      subject,
    });
  }
  const sendId = (sendRow as { id: string }).id;

  const finish = async (
    status: string,
    delivered: number,
    failed: number,
    error: string | null,
  ) => {
    await supabaseAdmin
      .from("newsletter_sends")
      .update({
        status,
        delivered_count: delivered,
        failed_count: failed,
        error,
        finished_at: new Date().toISOString(),
      })
      .eq("id", sendId);
  };

  if (!apiKey) {
    await finish("failed", 0, recipients.length, "RESEND_API_KEY não configurada.");
    return {
      ok: false,
      sendId,
      subject,
      recipients: recipients.length,
      delivered: 0,
      failed: recipients.length,
      message: "RESEND_API_KEY não configurada.",
    };
  }
  if (recipients.length === 0) {
    await finish("sent", 0, 0, null);
    return {
      ok: true,
      sendId,
      subject,
      recipients: 0,
      delivered: 0,
      failed: 0,
      message: "Nenhum assinante ativo na base.",
    };
  }

  let delivered = 0;
  let failed = 0;
  let fatal: string | null = null;

  for (let i = 0; i < recipients.length; i += 100) {
    const chunk = recipients.slice(i, i + 100);
    const log: {
      send_id: string;
      lead_id: string | null;
      email: string;
      status: string;
      reason: string | null;
    }[] = [];
    if (fatal) {
      failed += chunk.length;
      for (const r of chunk)
        log.push({
          send_id: sendId,
          lead_id: r.id,
          email: r.email,
          status: "failed",
          reason: fatal,
        });
    } else {
      const emails = chunk.map((r) => {
        const { html, text } = build(r.full_name?.trim().split(/\s+/)[0] ?? null, r.confirm_token);
        const headers: Record<string, string> = {};
        if (r.confirm_token) {
          headers["List-Unsubscribe"] = `<${oneClickUrlFor(r.confirm_token)}>`;
          headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
        }
        return {
          to: r.email,
          from: FROM_ADDRESS,
          subject,
          html,
          text,
          reply_to: REPLY_TO,
          headers,
          label: `newsletter-${ed.formato}`,
        };
      });
      let attempt = 0;
      for (;;) {
        try {
          await sendEmailBatch(emails, { apiKey, idempotencyKey: `newsletter-${sendId}-${i}` });
          delivered += chunk.length;
          for (const r of chunk)
            log.push({
              send_id: sendId,
              lead_id: r.id,
              email: r.email,
              status: "sent",
              reason: null,
            });
          break;
        } catch (err) {
          const retryable =
            err instanceof EmailAPIError &&
            (err.code === "rate_limited" || err.code === "network_error" || err.status >= 500);
          if (retryable && attempt < 3) {
            attempt += 1;
            const wait =
              err instanceof EmailAPIError && err.retryAfterSeconds
                ? err.retryAfterSeconds * 1000
                : 1500 * attempt;
            await new Promise((r) => setTimeout(r, Math.min(wait, 10000)));
            continue;
          }
          const reason = friendlyEmailError(err);
          if (isFatal(err)) fatal = reason;
          failed += chunk.length;
          for (const r of chunk)
            log.push({
              send_id: sendId,
              lead_id: r.id,
              email: r.email,
              status: "failed",
              reason: reason.slice(0, 500),
            });
          break;
        }
      }
    }
    if (log.length) await supabaseAdmin.from("newsletter_recipients").insert(log as never);
  }

  const status = delivered === 0 ? "failed" : failed === 0 ? "sent" : "partial";
  await finish(status, delivered, failed, fatal);
  return {
    ok: delivered > 0,
    sendId,
    subject,
    recipients: recipients.length,
    delivered,
    failed,
    message: fatal ? fatal : `${delivered} e-mails enviados, ${failed} falhas.`,
  };
}

/** Descadastra pelo token do e-mail. */
export async function unsubscribeByToken(token: string) {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return { ok: false as const };
  const { data } = await supabaseAdmin
    .from("leads")
    .select("id, unsubscribed_at")
    .eq("confirm_token", token)
    .maybeSingle();
  if (!data) return { ok: false as const };
  const row = data as { id: string; unsubscribed_at: string | null };
  if (!row.unsubscribed_at) {
    await supabaseAdmin
      .from("leads")
      .update({ is_active: false, unsubscribed_at: new Date().toISOString() } as never)
      .eq("id", row.id);
  }
  return { ok: true as const };
}
