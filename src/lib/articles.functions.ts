import { createServerFn } from "@tanstack/react-start";
import type { Database } from "@/integrations/supabase/types";

async function serverClient() {
  // Import dinâmico: mantém a biblioteca do Supabase fora do JavaScript do navegador.
  const { createClient } = await import("@supabase/supabase-js");
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type ArticleRow = {
  id: string;
  slug: string;
  title: string;
  dek: string | null;
  why_it_matters: string | null;
  category: string;
  cover_image_url: string | null;
  cover_position?: string | null;
  source_name: string | null;
  source_url: string | null;
  author: string | null;
  read_minutes: number | null;
  published_at: string;
  cover_w?: number | null;
  cover_h?: number | null;
};

/** Capa boa para espaços grandes: horizontal e com resolução suficiente (ou ainda não medida). */
export function capaBoa(a: Pick<ArticleRow, "cover_image_url" | "cover_w" | "cover_h">): boolean {
  if (!a.cover_image_url) return false;
  if (!a.cover_w || !a.cover_h) return true;
  return a.cover_w >= 800 && a.cover_w >= a.cover_h * 1.15;
}

export type ArticleFull = ArticleRow & {
  body_top_html?: string;
  body_bottom_html?: string;
  analysis_html?: string;
  updated_at?: string | null;
  body_markdown: string;
  views_count: number;
  seo_title: string | null;
  seo_description: string | null;
  tags: string[] | null;
  analysis_markdown: string | null;
  business_context: string | null;
  editorial_conclusion: string | null;
  business_impacts: string[] | null;
  sources: { name?: string; url?: string; published_at?: string | null }[] | null;
};

export const listRecentArticles = createServerFn({ method: "GET" }).handler(
  async (): Promise<ArticleRow[]> => {
    const supabase = await serverClient();
    const { data, error } = await supabase
      .from("articles")
      .select(
        "id, slug, title, dek, why_it_matters, category, cover_image_url, cover_position, source_name, source_url, author, read_minutes, published_at",
      )
      .order("published_at", { ascending: false })
      .limit(24);
    if (error) {
      console.error("[articles] list error", error);
      return [];
    }
    return (data ?? []) as ArticleRow[];
  },
);

export const getArticleBySlug = createServerFn({ method: "GET" })
  .inputValidator((data: { slug: string }) => data)
  .handler(async ({ data }): Promise<ArticleFull | null> => {
    const supabase = await serverClient();
    const { data: row, error } = await supabase
      .from("articles")
      .select(
        "id, slug, title, dek, why_it_matters, category, cover_image_url, cover_position, source_name, source_url, author, read_minutes, published_at, updated_at, body_markdown, views_count, seo_title, seo_description, tags, analysis_markdown, business_context, editorial_conclusion, business_impacts, sources",
      )
      .eq("slug", data.slug)
      .maybeSingle();
    if (error) {
      console.error("[articles] detail error", error);
      return null;
    }
    if (!row) return null;
    const full = row as unknown as ArticleFull;
    // HTML pronto no servidor: o navegador não precisa do leitor de markdown.
    const { mdToHtml } = await import("@/lib/markdown.server");
    const { splitBody } = await import("@/lib/article-text");
    const [top, bottom] = splitBody(full.body_markdown ?? "");
    return {
      ...full,
      body_top_html: mdToHtml(top),
      body_bottom_html: mdToHtml(bottom),
      analysis_html: mdToHtml(full.analysis_markdown),
    };
  });

/** Link de matéria quebrado (maiúsculas, acento, pontuação ou caractere invisível colados no
 *  WhatsApp, link cortado pela metade): acha a matéria publicada certa para redirecionar. */
export const resolverSlug = createServerFn({ method: "GET" })
  .inputValidator((data: { slug: string }) => data)
  .handler(async ({ data }): Promise<string | null> => {
    let bruto = String(data.slug ?? "");
    try {
      bruto = decodeURIComponent(bruto);
    } catch {
      /* já decodificado */
    }
    const limpo = bruto
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 200);
    if (limpo.length < 8) return null;
    const supabase = await serverClient();
    const agora = new Date().toISOString();
    const base = () =>
      supabase
        .from("articles")
        .select("slug")
        .eq("status", "published")
        .lte("published_at", agora)
        .order("published_at", { ascending: false })
        .limit(1);
    // 1) igual depois de limpar; 2) link cortado (o slug certo começa com o que chegou)
    const exato = await base().eq("slug", limpo);
    if (exato.data?.[0]) return exato.data[0].slug as string;
    const cortado = await base().like("slug", `${limpo.replace(/[%_]/g, "")}%`);
    if (cortado.data?.[0]) return cortado.data[0].slug as string;
    // 3) sobrou texto no fim (ponto, aspas, "-1"): o slug certo é o começo do que chegou
    for (let n = limpo.length - 1; n >= 12; n--) {
      if (limpo[n] !== "-" && n !== limpo.length - 1) continue;
      const tentativa = limpo.slice(0, n).replace(/-+$/, "");
      const r = await base().eq("slug", tentativa);
      if (r.data?.[0]) return r.data[0].slug as string;
    }
    return null;
  });

export const listMostRead = createServerFn({ method: "GET" }).handler(
  async (): Promise<ArticleRow[]> => {
    const supabase = await serverClient();
    const { data, error } = await supabase
      .from("articles")
      .select(
        "id, slug, title, dek, why_it_matters, category, cover_image_url, cover_position, source_name, source_url, author, read_minutes, published_at",
      )
      .order("views_count", { ascending: false })
      .order("published_at", { ascending: false })
      .limit(6);
    if (error) {
      console.error("[articles] most read error", error);
      return [];
    }
    return (data ?? []) as ArticleRow[];
  },
);
export const listArticlesFiltered = createServerFn({ method: "GET" })
  .inputValidator((data: { q?: string; category?: string }) => data)
  .handler(async ({ data }): Promise<ArticleRow[]> => {
    const supabase = await serverClient();
    let query = supabase
      .from("articles")
      .select(
        "id, slug, title, dek, why_it_matters, category, cover_image_url, cover_position, source_name, source_url, author, read_minutes, published_at",
      )
      .order("published_at", { ascending: false })
      .limit(60);
    if (data.category && data.category !== "all") {
      query = query.eq("category", data.category);
    }
    const term = (data.q ?? "").trim();
    if (term) {
      const safe = term.replace(/[%,()]/g, " ");
      query = query.or(`title.ilike.%${safe}%,dek.ilike.%${safe}%`);
    }
    const { data: rows, error } = await query;
    if (error) {
      console.error("[articles] filtered error", error);
      return [];
    }
    return (rows ?? []) as ArticleRow[];
  });

/**
 * Retorna matérias relevantes para uma página-hub, filtrando por termos-chave
 * em título, resumo, tags e categoria.
 */
export const listArticlesForHub = createServerFn({ method: "GET" })
  .inputValidator((data: { terms: string[]; limit?: number }) => data)
  .handler(async ({ data }): Promise<ArticleRow[]> => {
    const supabase = await serverClient();
    const { data: rows, error } = await supabase
      .from("articles")
      .select(
        "id, slug, title, dek, why_it_matters, category, cover_image_url, cover_position, source_name, source_url, author, read_minutes, published_at, tags",
      )
      .eq("status", "published")
      .lte("published_at", new Date().toISOString())
      .order("published_at", { ascending: false })
      .limit(500);
    if (error) {
      console.error("[articles] hub error", error);
      return [];
    }
    const terms = (data.terms ?? []).map((t) => t.toLowerCase()).filter(Boolean);
    const limit = data.limit ?? 24;
    const matched = ((rows ?? []) as (ArticleRow & { tags?: string[] | null })[]).filter((row) => {
      const haystack = [
        row.title,
        row.dek ?? "",
        row.why_it_matters ?? "",
        row.category,
        (row.tags ?? []).join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return terms.some((t) => haystack.includes(t));
    });
    return matched.slice(0, limit) as ArticleRow[];
  });

const HOME_COLS =
  "id, slug, title, dek, why_it_matters, category, cover_image_url, cover_position, source_name, source_url, author, read_minutes, published_at";

/** Colunas que a home realmente mostra: sem textos longos, para o HTML sair leve. */
const HOME_LIGHT =
  "id, slug, title, dek, category, cover_image_url, cover_position, read_minutes, published_at, cover_w, cover_h";

/** Editorias que aparecem na home em faixas horizontais. */
export const HOME_RAIL_CATS = [
  "brasil",
  "startup",
  "bigtech",
  "mercado",
  "generativa",
  "global",
] as const;

/** Faixas por editoria da home numa consulta só: as 40 mais recentes de cada uma (a home escolhe 10). */
export const listHomeRails = createServerFn({ method: "GET" }).handler(
  async (): Promise<Record<string, ArticleRow[]>> => {
    const supabase = await serverClient();
    const out: Record<string, ArticleRow[]> = {};
    for (const c of HOME_RAIL_CATS) out[c] = [];
    const { data, error } = await supabase
      .from("articles")
      .select(
        "id, slug, title, category, cover_image_url, cover_position, read_minutes, published_at, cover_w, cover_h",
      )
      .in("category", HOME_RAIL_CATS as unknown as string[])
      .order("published_at", { ascending: false })
      .limit(400);
    if (error) {
      console.error("[articles] rails error", error);
      return out;
    }
    for (const row of (data ?? []) as ArticleRow[]) {
      const list = out[row.category];
      if (list && list.length < 40) list.push(row);
    }
    return out;
  },
);

export type DestaqueRow = ArticleRow & {
  leitores_7d?: number;
  fixado?: boolean;
  destaque_pessoa?: string | null;
};

/** Destaques da home: pessoas e empresas mais relevantes (peso editorial + leitores + novidade). */
export const listHomeDestaques = createServerFn({ method: "GET" }).handler(
  async (): Promise<DestaqueRow[]> => {
    const supabase = await serverClient();
    const { data, error } = await supabase.rpc("home_destaques" as never, { p_limit: 7 } as never);
    if (error) {
      console.error("[articles] destaques error", error);
      return [];
    }
    return ((data ?? []) as DestaqueRow[]).map((a) => ({ ...a }));
  },
);

/** Em alta: matérias com mais leitores únicos nos últimos 7 dias (com reserva das mais lidas). */
export const listEmAlta = createServerFn({ method: "GET" }).handler(
  async (): Promise<DestaqueRow[]> => {
    const supabase = await serverClient();
    const { data, error } = await supabase.rpc("home_em_alta" as never, { p_limit: 10 } as never);
    if (error || !data || (data as unknown[]).length < 3) {
      if (error) console.error("[articles] em alta error", error);
      const { data: most } = await supabase
        .from("articles")
        .select(HOME_COLS)
        .order("views_count", { ascending: false })
        .limit(10);
      return (most ?? []) as DestaqueRow[];
    }
    return data as DestaqueRow[];
  },
);

/** Matérias recentes para a home (mais itens e com as medidas da capa). */
export const listHomeArticles = createServerFn({ method: "GET" }).handler(
  async (): Promise<ArticleRow[]> => {
    const supabase = await serverClient();
    const { data, error } = await supabase
      .from("articles")
      .select(HOME_LIGHT)
      .order("published_at", { ascending: false })
      .limit(60);
    if (error) {
      console.error("[articles] home list error", error);
      return [];
    }
    return (data ?? []) as ArticleRow[];
  },
);
