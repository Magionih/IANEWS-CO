import { createFileRoute } from "@tanstack/react-router";
import { SinceLastVisit } from "@/components/site/reader-hooks";

import { SiteHeader } from "@/components/site/header";
import { SiteFooter } from "@/components/site/footer";
import {
  HomeBizBand,
  HomeHero,
  HomeRail,
  HomeMaisNoticias,
  HomeNews,
  HomeNewsletter,
  HomeSlimBand,
} from "@/components/portal/home-sections";
import {
  HomeCta,
  HomeDestaques,
  HomeParticipeV2,
  HomeRankingV2,
} from "@/components/portal/home-v2";
import {
  capaBoa,
  listEmAlta,
  listHomeArticles,
  listHomeDestaques,
  listHomeRails,
  type ArticleRow,
  type DestaqueRow,
} from "@/lib/articles.functions";
import { listAiTools, type AiTool } from "@/lib/ai-ranking.functions";
import { FgiaPage, fgiaHead } from "@/components/fgia/fgia-page";
import { isFgiaHost } from "@/lib/fgia";
import { getRequestHostname } from "@/lib/fgia-host";
import { jsonLd } from "@/lib/json-ld";

/* Imagem de compartilhamento usada só quando nenhuma matéria tem capa. */
const FALLBACK_COVERS = [
  "https://images.unsplash.com/photo-1677442136019-21780ecad995?w=1600&q=80&auto=format&fit=crop",
];

export const Route = createFileRoute("/")({
  loader: async () => {
    // O domínio fgiaeducacao.com.br abre a landing da FGIA Educação na raiz.
    const host = await getRequestHostname().catch(() => "");
    if (isFgiaHost(host)) {
      return {
        fgia: true,
        articles: [] as ArticleRow[],
        destaques: [] as DestaqueRow[],
        emAlta: [] as DestaqueRow[],
        tools: [] as AiTool[],
        rails: {} as Record<string, ArticleRow[]>,
      };
    }
    const [articles, destaques, emAlta, tools, rails] = await Promise.all([
      listHomeArticles().catch((err) => {
        console.error("[home] loader failed", err);
        return [] as ArticleRow[];
      }),
      listHomeDestaques().catch(() => [] as DestaqueRow[]),
      listEmAlta().catch(() => [] as DestaqueRow[]),
      listAiTools().catch(() => [] as AiTool[]),
      listHomeRails().catch(() => ({}) as Record<string, ArticleRow[]>),
    ]);
    // Só o que a home mostra vai para a página: o HTML sai bem mais leve.
    const slimTool = (t: AiTool) =>
      ({
        id: t.id,
        slug: t.slug,
        name: t.name,
        maker: t.maker,
        category: t.category,
        website: t.website,
        icon: t.icon,
        brand: t.brand,
        weekly_score: t.weekly_score,
      }) as AiTool;
    const slimRow = <T extends ArticleRow>(a: T): T => {
      const { why_it_matters: _w, source_url: _u, source_name: _n, author: _a, ...rest } = a;
      return rest as T;
    };
    // Faixas por editoria: tira o que já aparece no alto da home e manda só 10 por editoria.
    const noTopo = new Set<string>([
      ...destaques.map((a) => a.id),
      ...emAlta.slice(0, 5).map((a) => a.id),
      ...articles.slice(0, 45).map((a) => a.id),
    ]);
    const faixasProntas: Record<string, ArticleRow[]> = {};
    for (const [cat, list] of Object.entries(rails)) {
      faixasProntas[cat] = list.filter((a) => !noTopo.has(a.id) && capaBoa(a)).slice(0, 10);
    }
    return {
      fgia: false,
      articles,
      destaques: destaques.map(slimRow),
      emAlta: emAlta.map(slimRow),
      tools: tools.map(slimTool),
      rails: faixasProntas,
    };
  },
  head: ({ loaderData }) => {
    if (loaderData?.fgia) return fgiaHead("https://fgiaeducacao.com.br/");
    const items = (loaderData?.articles ?? []).slice(0, 10);
    const title = "IA News: notícias de inteligência artificial e IA nas empresas";
    const description =
      "Notícias diárias de inteligência artificial: OpenAI, Google, Meta e empresas brasileiras que crescem com IA, guias e o Ranking IA. Newsletter grátis às 7h.";
    const cover =
      loaderData?.destaques?.[0]?.cover_image_url ??
      items[0]?.cover_image_url ??
      FALLBACK_COVERS[0];
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
        { property: "og:image", content: cover },
        { name: "twitter:image", content: cover },
        { property: "og:url", content: "https://ianewsbr.com/" },
      ],
      links: [{ rel: "canonical", href: "https://ianewsbr.com/" }],
      scripts: [
        {
          type: "application/ld+json",
          children: jsonLd({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            "@id": "https://ianewsbr.com/#homepage",
            url: "https://ianewsbr.com/",
            name: title,
            description,
            inLanguage: "pt-BR",
            isPartOf: { "@id": "https://ianewsbr.com/#website" },
            publisher: { "@id": "https://ianewsbr.com/#organization" },
            dateModified: items[0]?.published_at ?? undefined,
            mainEntity: {
              "@type": "ItemList",
              name: "Últimas notícias de inteligência artificial",
              itemListElement: items.map((a: ArticleRow, i: number) => ({
                "@type": "ListItem",
                position: i + 1,
                url: `https://ianewsbr.com/materia/${a.slug}`,
                name: a.title,
              })),
            },
          }),
        },
      ],
    };
  },

  // Página pública igual para todos: a CDN guarda por 1 minuto e serve a cópia enquanto atualiza.
  headers: () => ({
    "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=600",
  }),
  component: HomePage,
});

const RAILS: { cat: string; title: string; more: string }[] = [
  { cat: "brasil", title: "IA no Brasil", more: "Mais de Brasil" },
  { cat: "startup", title: "Startups", more: "Mais de Startups" },
  { cat: "bigtech", title: "Big Tech", more: "Mais de Big Tech" },
  { cat: "mercado", title: "Mercado", more: "Mais de Mercado" },
  { cat: "generativa", title: "IA Generativa", more: "Mais de IA Generativa" },
  { cat: "global", title: "Global", more: "Mais de Global" },
];

const WEEK_MS = 7 * 24 * 3_600_000;

function HomePage() {
  const { fgia } = Route.useLoaderData();
  return fgia ? <FgiaPage /> : <PortalHome />;
}

function PortalHome() {
  const { articles, destaques, emAlta, tools, rails } = Route.useLoaderData();
  const used = new Set<string>(destaques.map((a) => a.id));
  const take = (list: ArticleRow[], n: number, filter?: (a: ArticleRow) => boolean) => {
    const out: ArticleRow[] = [];
    for (const a of list) {
      if (out.length >= n) break;
      if (used.has(a.id) || (filter && !filter(a))) continue;
      used.add(a.id);
      out.push(a);
    }
    return out;
  };

  // "Em alta" pode repetir um destaque; tira os que já estão no carrossel quando sobra opção.
  const altaFresh = emAlta.filter((a) => !used.has(a.id));
  const alta = altaFresh.length >= 5 ? altaFresh : emAlta;
  alta.slice(0, 5).forEach((a) => used.add(a.id));

  // Últimas: 5 mais recentes e, ao lado, as que acabaram de sair com foto boa (horizontal e nítida).
  const latest = take(articles, 5);
  const featured = take(articles, 5, capaBoa);
  const news = take(articles, 9, capaBoa);

  const mais = take(articles, 8, capaBoa);
  // Faixas por editoria: sem repetir o que já apareceu acima; precisa de 4 para valer a faixa.
  const faixas = RAILS.map((r) => ({ ...r, items: take(rails[r.cat] ?? [], 10, capaBoa) })).filter(
    (r) => r.items.length >= 4,
  );
  const rail = (r: (typeof faixas)[number]) => (
    <HomeRail key={r.cat} title={r.title} cat={r.cat} more={r.more} items={r.items} />
  );

  const now = Date.now();
  const thisWeek = articles.filter((a) => now - new Date(a.published_at).getTime() <= WEEK_MS);
  const week = (thisWeek.length >= 3 ? thisWeek : articles).slice(0, 3);

  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="wrap">
          <HomeDestaques items={destaques} emAlta={alta} />
          <SinceLastVisit dates={articles.map((a) => a.published_at)} />
          <HomeSlimBand />
          <HomeParticipeV2 />
          <HomeHero featured={featured} latest={latest} />
          <HomeCta kind="pauta" />
          <HomeNews items={news} />
          <HomeRankingV2 tools={tools} />
          {faixas.slice(0, 2).map(rail)}
          <HomeCta kind="protagonistas" />
          {faixas.slice(2).map(rail)}
          <HomeMaisNoticias items={mais} />
          <HomeCta kind="anuncie" />
          <HomeBizBand />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
