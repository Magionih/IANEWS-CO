import { trackCta } from "@/lib/cta-tracking";
import { createFileRoute, Link, notFound, redirect } from "@tanstack/react-router";
import { anchorOf, splitBody } from "@/lib/article-text";

import { SiteHeader } from "@/components/site/header";
import { ReadingTracker } from "@/components/site/reading-tracker";
import { ContentEngagement } from "@/components/site/content-engagement";
import {
  ReadingProgress,
  ReadNextNudge,
  ReadStreak,
  SelectionShare,
} from "@/components/site/reader-hooks";
import { SiteFooter } from "@/components/site/footer";
import { ArticleThumb } from "@/components/portal/article-thumb";
import { ArticleToc, type TocItem } from "@/components/portal/article-toc";
import { ArticleInlineCta, ArticleSidePauta } from "@/components/portal/article-cta";
import { ArticleShare } from "@/components/portal/article-share";
import { EDITOR, isIndexable } from "@/lib/seo-quality";
import { ParticipeCards } from "@/components/site/participe";
import { HUB_LIST } from "@/lib/hubs";
import { COMPANIES } from "@/lib/companies";
import { CATEGORY_SEO } from "@/lib/categories";
import { type CategoryKey, CATEGORY_MAP } from "@/components/site/category-chip";
import {
  getArticleBySlug,
  resolverSlug,
  listMostRead,
  type ArticleRow,
} from "@/lib/articles.functions";
import { jsonLd } from "@/lib/json-ld";

/** Usada só nos metadados (og:image / JSON-LD) quando a matéria não tem capa. */
const FALLBACK_COVER =
  "https://images.unsplash.com/photo-1677442136019-21780ecad995?w=1600&q=80&auto=format&fit=crop";

/** Divide o markdown em duas partes num limite de parágrafo perto do meio. */

/** Intertítulos "## ..." do corpo, em texto puro, na ordem em que aparecem. */
function headingsOf(markdown: string): TocItem[] {
  const out: TocItem[] = [];
  for (const line of markdown.split("\n")) {
    const m = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const label = m[1]!
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`~]/g, "")
      .trim();
    if (label) out.push({ id: anchorOf(label), label });
  }
  return out;
}

/** Corpo já convertido em HTML (e sanitizado) no servidor. */
/** O crédito da foto só vira link quando aponta para a página de origem (veículo, site da empresa).
 *  Arquivo de imagem, nuvem ou armazenamento interno ficam só como texto. */
function creditoComLink(url?: string | null): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  if (/\.(jpe?g|png|webp|avif|gif)(\?|$)/i.test(url)) return false;
  return !/(githubusercontent|googleusercontent|drive\.google|weserv|supabase\.co\/storage|cdninstagram|fbcdn)/i.test(
    url,
  );
}

/** Parte o HTML depois do 2º parágrafo, para encaixar o "Leia também" dentro do texto. */
function depoisDoSegundoParagrafo(html?: string): [string, string] {
  if (!html) return ["", ""];
  let pos = -1;
  for (let i = 0; i < 2; i++) {
    const at = html.indexOf("</p>", pos + 1);
    if (at < 0) return [html, ""];
    pos = at;
  }
  return [html.slice(0, pos + 4), html.slice(pos + 4)];
}

function Html({ html }: { html?: string }) {
  if (!html) return null;
  return <div style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: html }} />;
}

export const Route = createFileRoute("/materia/$slug")({
  loader: async ({ params }) => {
    const [article, mostRead] = await Promise.all([
      getArticleBySlug({ data: { slug: params.slug } }),
      listMostRead().catch(() => [] as ArticleRow[]),
    ]);
    if (!article) {
      // Link quebrado (maiúscula, acento, pontuação, caractere invisível, link cortado): vai para a matéria certa.
      const certo = await resolverSlug({ data: { slug: params.slug } }).catch(() => null);
      if (certo && certo !== params.slug) {
        throw redirect({ to: "/materia/$slug", params: { slug: certo }, statusCode: 301 });
      }
      throw notFound();
    }
    return { article, mostRead };
  },
  // Matéria pública igual para todos: a CDN guarda por 1 minuto e serve a cópia enquanto atualiza.
  headers: () => ({ "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=600" }),
  head: ({ loaderData }) => {
    if (!loaderData) {
      return {
        meta: [{ title: "Matéria indisponível — IA News" }, { name: "robots", content: "noindex" }],
      };
    }
    const a = loaderData.article;
    const desc = a.seo_description ?? a.dek ?? "Análise do IA News sobre inteligência artificial.";
    const seoTitle = a.seo_title ?? a.title;
    const img = a.cover_image_url ?? FALLBACK_COVER;
    const modified =
      a.updated_at && new Date(a.updated_at).getTime() > new Date(a.published_at).getTime()
        ? a.updated_at
        : a.published_at;
    const section = CATEGORY_MAP[catOf(a.category)].label;
    const isNewsroom = !a.author || /reda[cç][aã]o/i.test(a.author);
    return {
      meta: [
        { title: seoTitle.length > 56 ? seoTitle : `${seoTitle} — IA News` },
        ...(isIndexable(a.body_markdown) ? [] : [{ name: "robots", content: "noindex, follow" }]),
        { name: "description", content: desc.slice(0, 155) },
        { property: "og:title", content: seoTitle },
        { property: "og:description", content: desc.slice(0, 155) },
        { property: "og:type", content: "article" },
        { property: "article:published_time", content: a.published_at },
        { property: "article:modified_time", content: modified },
        { property: "article:section", content: section },
        { name: "twitter:card", content: "summary_large_image" },
        ...(a.tags && a.tags.length ? [{ name: "keywords", content: a.tags.join(", ") }] : []),
        ...(img.startsWith("https://")
          ? [
              { property: "og:image", content: img },
              { name: "twitter:image", content: img },
            ]
          : []),
        { property: "og:url", content: `https://ianewsbr.com/materia/${a.slug}` },
      ],
      links: [{ rel: "canonical", href: `https://ianewsbr.com/materia/${a.slug}` }],
      scripts: [
        {
          type: "application/ld+json",
          children: jsonLd({
            "@context": "https://schema.org",
            "@type": "NewsArticle",
            headline: a.title.slice(0, 110),
            description: desc.slice(0, 300),
            image: [img],
            datePublished: a.published_at,
            dateModified: modified,
            articleSection: CATEGORY_MAP[catOf(a.category)].label,
            isAccessibleForFree: true,
            author: isNewsroom
              ? {
                  "@type": "Organization",
                  name: "Redação IA News",
                  url: "https://ianewsbr.com/sobre",
                }
              : { "@type": "Person", name: a.author },
            editor: { "@type": "Person", "@id": EDITOR.id, name: EDITOR.name, url: EDITOR.url },
            publisher: {
              "@type": "NewsMediaOrganization",
              "@id": "https://ianewsbr.com/#organization",
              name: "IA News",
              url: "https://ianewsbr.com",
              logo: {
                "@type": "ImageObject",
                url: "https://ianewsbr.com/icon-512.png",
                width: 512,
                height: 512,
              },
            },
            mainEntityOfPage: {
              "@type": "WebPage",
              "@id": `https://ianewsbr.com/materia/${a.slug}`,
            },
            ...(a.tags && a.tags.length
              ? {
                  keywords: a.tags.join(", "),
                  about: a.tags.slice(0, 6).map((t) => ({ "@type": "Thing", name: t })),
                }
              : {}),
            ...(companiesFor(a).length
              ? {
                  mentions: companiesFor(a).map((c) => ({
                    "@type": "Organization",
                    name: c.name,
                    url: c.website,
                    sameAs: [c.wikipedia, `https://ianewsbr.com/empresas-de-ia/${c.slug}`],
                  })),
                }
              : {}),
            speakable: {
              "@type": "SpeakableSpecification",
              cssSelector: ["h1", ".dek", ".why-box .t"],
            },
            ...(a.source_url ? { citation: a.source_url } : {}),
            inLanguage: "pt-BR",
          }),
        },
        {
          type: "application/ld+json",
          children: jsonLd({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: "https://ianewsbr.com/" },
              {
                "@type": "ListItem",
                position: 2,
                name: section,
                item: `https://ianewsbr.com/categoria/${catOf(a.category)}`,
              },
              {
                "@type": "ListItem",
                position: 3,
                name: a.title,
                item: `https://ianewsbr.com/materia/${a.slug}`,
              },
            ],
          }),
        },
      ],
    };
  },
  errorComponent: () => <ArticleFallback title="Não foi possível carregar a matéria" />,
  notFoundComponent: () => <ArticleFallback title="Matéria não encontrada" />,
  component: ArticlePage,
});

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "8 out 2026", no fuso de São Paulo (como no protótipo). */
function shortDate(iso: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const month = MONTHS[Number(get("month")) - 1] ?? "";
  return `${get("day")} ${month} ${get("year")}`;
}

/** Guia mais próximo da matéria: conta os termos de cada guia no título, linha fina e tags. */
function hubFor(a: { title: string; dek?: string | null; tags?: string[] | null }) {
  const text = `${a.title} ${a.dek ?? ""} ${(a.tags ?? []).join(" ")}`.toLowerCase();
  let best: (typeof HUB_LIST)[number] | null = null;
  let bestScore = 1;
  for (const h of HUB_LIST) {
    const score = h.themes
      .flatMap((t) => t.terms)
      .reduce((n, term) => (text.includes(term.toLowerCase()) ? n + 1 : n), 0);
    if (score > bestScore) {
      best = h;
      bestScore = score;
    }
  }
  return best;
}

/** Empresas de IA citadas na matéria (para links internos às páginas de empresa). */
function companiesFor(a: { title: string; dek?: string | null; tags?: string[] | null }) {
  const text = `${a.title} ${a.dek ?? ""} ${(a.tags ?? []).join(" ")}`.toLowerCase();
  return COMPANIES.filter((c) => c.terms.some((t) => text.includes(t))).slice(0, 3);
}

function catOf(value: string): CategoryKey {
  return (Object.keys(CATEGORY_MAP).includes(value) ? value : "generativa") as CategoryKey;
}

function labelOf(category: string): string {
  return CATEGORY_MAP[catOf(category)].label;
}

function ArticleFallback({ title }: { title: string }) {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="wrap art-fallback">
          <p className="kick">IANews</p>
          <h1>{title}</h1>
          <p>Talvez ela tenha sido removida ou o endereço esteja incorreto.</p>
          <div className="art-fallback-actions">
            <Link to="/" className="btn blue">
              Voltar para o início
            </Link>
            <Link to="/noticias" search={{}} className="btn line">
              Ver todas as notícias
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

function ArticleCard({ a }: { a: ArticleRow }) {
  const label = labelOf(a.category);
  return (
    <Link to="/materia/$slug" params={{ slug: a.slug }} className="card sm">
      <ArticleThumb
        src={a.cover_image_url}
        alt={a.title}
        label={label}
        position={a.cover_position}
      />
      <span className="kick">
        <span>{label}</span>
      </span>
      <h3>{a.title}</h3>
      <span className="when">
        {shortDate(a.published_at)} · {a.read_minutes ?? 4} min de leitura
      </span>
    </Link>
  );
}

function ArticlePage() {
  const { article, mostRead } = Route.useLoaderData();
  const categoryLabel = labelOf(article.category);
  const categorySeo = CATEGORY_SEO[article.category];
  const minutes = article.read_minutes ?? 4;
  const [, bodyBottom] = splitBody(article.body_markdown);
  const url = `https://ianewsbr.com/materia/${article.slug}`;

  type Src = { name?: string | null; url?: string | null; kind?: string | null };
  const allSources = (article.sources ?? []) as Src[];
  // Crédito da foto de capa fica guardado em sources com kind "foto"; não entra na lista de fontes.
  const photoCredit = allSources.find((s) => s.kind === "foto") ?? null;
  const textSources = allSources.filter((s) => s.kind !== "foto");
  const sources: Src[] = textSources.length
    ? textSources
    : article.source_url
      ? [{ name: article.source_name ?? "Fonte original", url: article.source_url }]
      : [];
  const impacts = (article.business_impacts ?? []) as string[];

  const others: ArticleRow[] = mostRead.filter((a: ArticleRow) => a.slug !== article.slug);
  const next = others.find((a) => a.category === article.category) ?? others[0] ?? null;
  // 2 links "Leia também" dentro do texto: primeiro o mesmo tema, depois as mais lidas.
  const inText = [
    ...others.filter((a) => a.category === article.category && a.slug !== next?.slug),
    ...others.filter((a) => a.category !== article.category && a.slug !== next?.slug),
  ].slice(0, 2);
  const readAlso = others
    .filter((a) => a.slug !== next?.slug && !inText.some((b) => b.slug === a.slug))
    .slice(0, 3);
  const [topA, topB] = depoisDoSegundoParagrafo(article.body_top_html);
  // A caixa "Por que isso importa" sai quando o texto já tem a seção "Por que importa".
  const whyNoTexto = /^#{1,4}\s*por que (isso )?importa/im.test(article.body_markdown ?? "");
  const mostrarWhy = !!article.why_it_matters && !whyNoTexto;
  const topRead = others.slice(0, 5);

  // Índice "Nesta matéria": intertítulos do corpo + blocos editoriais que existirem.
  const toc: TocItem[] = [];
  const seen = new Set<string>();
  const addToc = (item: TocItem) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    toc.push(item);
  };
  headingsOf(article.body_markdown).forEach(addToc);
  if (mostrarWhy) addToc({ id: "s-porque", label: "Por que isso importa" });
  if (article.analysis_markdown) addToc({ id: "s-analise", label: "Análise IA News" });
  if (article.business_context) addToc({ id: "s-contexto", label: "Contexto para empresas" });
  if (impacts.length) addToc({ id: "s-impactos", label: "Impactos para empresas" });
  if (article.editorial_conclusion) addToc({ id: "s-conclusao", label: "Conclusão editorial" });
  if (sources.length) addToc({ id: "s-fontes", label: "Fontes" });

  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="wrap">
          <nav className="crumbs" aria-label="Você está em">
            <Link to="/">Início</Link>
            <span>/</span>
            <Link to="/noticias" search={{}}>
              Notícias
            </Link>
            <span>/</span>
            {categorySeo ? (
              <Link to="/categoria/$cat" params={{ cat: categorySeo.slug }}>
                {categoryLabel}
              </Link>
            ) : (
              <span>{categoryLabel}</span>
            )}
          </nav>

          <div className="art">
            <article className="art-main">
              <span className="kick">
                <span>{categoryLabel}</span>
              </span>
              <h1>{article.title}</h1>
              {article.dek ? <p className="dek">{article.dek}</p> : null}

              <ReadStreak articleSlug={article.slug} />

              <figure className="cover">
                <ArticleThumb
                  src={article.cover_image_url}
                  alt={article.title}
                  label={categoryLabel}
                  eager
                  position={article.cover_position}
                />
                {article.cover_image_url ? (
                  <figcaption className="cap">
                    {photoCredit?.name ? (
                      creditoComLink(photoCredit.url) ? (
                        <a href={photoCredit.url!} target="_blank" rel="noopener noreferrer">
                          {photoCredit.name}
                        </a>
                      ) : (
                        photoCredit.name
                      )
                    ) : (
                      "Imagem: reprodução"
                    )}
                  </figcaption>
                ) : null}
              </figure>

              <div className="byline">
                <span>
                  Por <b>{article.author ?? "Redação IA News"}</b> · Edição{" "}
                  <Link to="/autor/henrique-magioni">{EDITOR.name}</Link>
                </span>
                <time dateTime={article.published_at}>{shortDate(article.published_at)}</time>
                <span>{minutes} min de leitura</span>
                {sources.length ? (
                  <span>{sources.length === 1 ? "1 fonte" : `${sources.length} fontes`}</span>
                ) : null}
                <span>Análise própria IA News</span>
              </div>

              <ReadingProgress />
              <ReadNextNudge
                next={next}
                currentSlug={article.slug}
                label={next ? labelOf(next.category) : ""}
              />
              <SelectionShare url={url} title={article.title} articleSlug={article.slug} />

              <ContentEngagement
                slug={article.slug}
                title={article.title}
                category={article.category}
              />

              <ReadingTracker
                slug={article.slug}
                title={article.title}
                category={article.category}
                minutes={minutes}
              />

              <div className="prose">
                <Html html={topA} />
                {inText.length ? (
                  <aside className="art-also" aria-label="Leia também">
                    <span className="art-also-k">Leia também</span>
                    {inText.map((a) => (
                      <Link
                        key={a.slug}
                        to="/materia/$slug"
                        params={{ slug: a.slug }}
                        onClick={() =>
                          trackCta({
                            event: "click",
                            placement: "materia-leia-tambem-texto",
                            variant: a.slug,
                            articleSlug: article.slug,
                          })
                        }
                      >
                        {a.title}
                      </Link>
                    ))}
                  </aside>
                ) : null}
                <Html html={topB} />
                <ArticleInlineCta articleSlug={article.slug} />
                {bodyBottom ? <Html html={article.body_bottom_html} /> : null}
              </div>

              {mostrarWhy ? (
                <section className="why-box">
                  <h2 id="s-porque">Por que isso importa</h2>
                  <p className="by">Análise IA News · a leitura da nossa redação</p>
                  <p className="t">{article.why_it_matters}</p>
                </section>
              ) : null}

              {(() => {
                const hub = hubFor(article);
                return hub ? (
                  <aside className="art-guia" aria-label="Guia relacionado">
                    <span className="art-guia-k">Guia IA News</span>
                    <Link to="/guias/$hub" params={{ hub: hub.slug }} search={{}}>
                      {hub.title}
                    </Link>
                    <small>{hub.description}</small>
                  </aside>
                ) : null;
              })()}

              {(() => {
                const cos = companiesFor(article);
                return cos.length ? (
                  <nav className="art-cos" aria-label="Empresas citadas">
                    <span>Mais sobre</span>
                    {cos.map((c) => (
                      <Link key={c.slug} to="/empresas-de-ia/$empresa" params={{ empresa: c.slug }}>
                        {c.name}
                      </Link>
                    ))}
                  </nav>
                ) : null;
              })()}

              <section className="art-part" aria-label="Participe da IA News">
                <h2 className="art-part-h">Participe da IA News</h2>
                <ParticipeCards placement="materia-participe" />
              </section>

              <p className="art-selo">
                Esta matéria é sobre a sua empresa?{" "}
                <Link to="/selo" search={{ materia: article.slug }}>
                  Coloque o selo Destaque na IA News no seu site
                </Link>
                .
              </p>

              <aside className="art-pauta art-projeto" aria-label="Balcão de Projetos IA News">
                <p>
                  Quer fazer isso na sua empresa?
                  <small>
                    Conte o que você quer resolver. A IA News apresenta especialistas que já fizeram
                    projetos parecidos, sem custo para você.
                  </small>
                </p>
                <Link
                  className="btn blue"
                  to="/projetos"
                  search={{ materia: article.slug }}
                  onClick={() =>
                    trackCta({
                      event: "click",
                      placement: "materia-projeto",
                      articleSlug: article.slug,
                    })
                  }
                >
                  Quero fazer isso
                </Link>
              </aside>

              {article.analysis_markdown ? (
                <section className="art-block">
                  <h2 className="h-sm" id="s-analise">
                    Análise IA News
                  </h2>
                  <p className="art-block-sub">A leitura da nossa redação</p>
                  <div className="prose">
                    <Html html={article.analysis_html} />
                  </div>
                </section>
              ) : null}

              {article.business_context ? (
                <section className="art-block">
                  <h2 className="h-sm" id="s-contexto">
                    Contexto para empresários e decisores
                  </h2>
                  <div className="prose">
                    <p>{article.business_context}</p>
                  </div>
                </section>
              ) : null}

              {impacts.length ? (
                <section className="art-block">
                  <h2 className="h-sm" id="s-impactos">
                    Impactos para empresas
                  </h2>
                  <ol className="art-impacts">
                    {impacts.map((impact, i) => (
                      <li key={i}>{impact}</li>
                    ))}
                  </ol>
                </section>
              ) : null}

              {article.editorial_conclusion ? (
                <section className="art-concl">
                  <h2 className="h-sm" id="s-conclusao">
                    Conclusão editorial
                  </h2>
                  <p className="t">{article.editorial_conclusion}</p>
                  <p className="by">Redação IA News</p>
                </section>
              ) : null}

              {sources.length ? (
                <>
                  <h2 className="h-sm" id="s-fontes">
                    Fontes
                  </h2>
                  <ul className="srcs">
                    {sources.map((s, i) => (
                      <li key={i}>
                        {s.url ? (
                          <a href={s.url} target="_blank" rel="noopener noreferrer">
                            {s.name ?? s.url}
                          </a>
                        ) : (
                          <span>{s.name}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}

              {article.source_url ? (
                <a
                  className="btn line s art-src-btn"
                  href={article.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Ler na fonte{article.source_name ? ` (${article.source_name})` : ""} ↗
                </a>
              ) : null}

              {article.tags && article.tags.length ? (
                <div className="tags">
                  {article.tags.map((t: string) => (
                    <span key={t} className="tag l">
                      {t}
                    </span>
                  ))}
                </div>
              ) : null}

              <p className="fine art-note">
                Apuração, análise e conclusão editorial produzidas pela redação do IA News a partir
                das fontes acima. O conteúdo não reproduz o texto original.
              </p>

              {next ? (
                <Link to="/materia/$slug" params={{ slug: next.slug }} className="next-art">
                  <span className="next-txt">
                    <span className="kick">Próxima matéria</span>
                    <b>{next.title}</b>
                    <span className="when">
                      {labelOf(next.category)} · {next.read_minutes ?? 4} min de leitura
                    </span>
                  </span>
                  <ArticleThumb
                    src={next.cover_image_url}
                    alt={next.title}
                    label={labelOf(next.category)}
                    className="r43"
                    position={next.cover_position}
                  />
                </Link>
              ) : null}

              {readAlso.length ? (
                <>
                  <h2 className="h-sm">Leia também</h2>
                  <div className="grid-3 compact-m">
                    {readAlso.map((a) => (
                      <ArticleCard key={a.slug} a={a} />
                    ))}
                  </div>
                </>
              ) : null}
            </article>

            <aside className="art-side art-side-flow" aria-label="Mais da IANews">
              <ArticleToc items={toc} />
              <ArticleSidePauta articleSlug={article.slug} />
              <ArticleShare url={url} title={article.title} />

              <div className="box">
                <h3>Mais lidas</h3>
                {topRead.length ? (
                  <ol className="art-rank">
                    {topRead.map((s, i) => (
                      <li key={s.slug}>
                        <Link to="/materia/$slug" params={{ slug: s.slug }}>
                          <span className="n">{i + 1}</span>
                          <span>
                            <b>{s.title}</b>
                            <span className="when">{shortDate(s.published_at)}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="fine">Nenhuma outra matéria por enquanto.</p>
                )}
              </div>

              <div className="box">
                <h3>Guias da IANews</h3>
                <ul className="art-links">
                  <li>
                    <Link to="/artigos/inteligencia-artificial-nas-empresas">
                      IA para empresas: guia prático de implementação
                    </Link>
                  </li>
                  {HUB_LIST.map((h) => (
                    <li key={h.slug}>
                      <Link to="/guias/$hub" params={{ hub: h.slug }} search={{}}>
                        {h.h1}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
