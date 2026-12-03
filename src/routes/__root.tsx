import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { SubscribeDialog } from "@/components/site/subscribe-dialog";
import { VisitTracker } from "@/components/site/visit-tracker";
import { SmartPopup } from "@/components/site/smart-popup";
import { PwaManager } from "@/components/site/pwa";
import { ConsentBanner } from "@/components/site/consent-banner";
import { RouteProgress, ScrollToTop } from "@/components/site/scroll-to-top";
import { hasStoredSession, loadSupabase } from "@/integrations/supabase/lazy";
import { pixel } from "@/lib/pixel";
import { jsonLd } from "@/lib/json-ld";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      { name: "author", content: "IA News" },
      { name: "publisher", content: "IA News" },
      {
        name: "google-site-verification",
        content: "GksoToN9kvrTUh3RAFnEofLqCJ9BjNoq_MexBio_qu8",
      },
      // Verificação do domínio na Meta (Gerenciador de Negócios > Segurança da marca > Domínios):
      // o código vai na variável VITE_META_DOMAIN_VERIFICATION da Vercel (vale no próximo deploy).
      ...(import.meta.env.VITE_META_DOMAIN_VERIFICATION
        ? [{ name: "facebook-domain-verification", content: String(import.meta.env.VITE_META_DOMAIN_VERIFICATION) }]
        : []),
      { name: "theme-color", content: "#000000" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "IA News" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "mobile-web-app-capable", content: "yes" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "IA News" },
      { property: "og:locale", content: "pt_BR" },
      { property: "og:image", content: "https://ianewsbr.com/og-ianews.png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "IA News: inteligência artificial para quem decide" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@ianews" },
      { name: "twitter:image", content: "https://ianewsbr.com/og-ianews.png" },
      {
        name: "robots",
        content: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
      },
    ],

    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700;900&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400&family=Roboto+Mono:wght@500&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/icon-192.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      {
        rel: "alternate",
        type: "application/rss+xml",
        title: "IA News",
        href: "https://ianewsbr.com/feed.xml",
      },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: jsonLd({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "NewsMediaOrganization",
              "@id": "https://ianewsbr.com/#organization",
              name: "IA News",
              alternateName: "IANews",
              url: "https://ianewsbr.com",
              logo: {
                "@type": "ImageObject",
                url: "https://ianewsbr.com/icon-512.png",
                width: 512,
                height: 512,
              },
              description:
                "Veículo brasileiro de jornalismo sobre inteligência artificial: notícias diárias, análises editoriais e o Ranking IA das melhores ferramentas de IA.",
              foundingDate: "2025",
              areaServed: "BR",
              knowsLanguage: "pt-BR",
              knowsAbout: [
                "Inteligência artificial",
                "IA generativa",
                "Regulamentação da IA no Brasil",
                "IA para empresas",
                "Ferramentas de IA",
                "Agentes de IA",
                "Startups de IA no Brasil",
                "Líderes de IA no Brasil",
              ],
              publishingPrinciples: "https://ianewsbr.com/sobre",
              founder: {
                "@type": "Person",
                "@id": "https://ianewsbr.com/#henrique-magioni",
                name: "Henrique Magioni",
                jobTitle: "Fundador e CEO da IA News",
                url: "https://ianewsbr.com/autor/henrique-magioni",
              },
              sameAs: ["https://www.instagram.com/ianews.co/"],
            },
            {
              "@type": "WebSite",
              "@id": "https://ianewsbr.com/#website",
              url: "https://ianewsbr.com",
              name: "IA News",
              inLanguage: "pt-BR",
              publisher: { "@id": "https://ianewsbr.com/#organization" },
              potentialAction: {
                "@type": "SearchAction",
                target: {
                  "@type": "EntryPoint",
                  urlTemplate: "https://ianewsbr.com/noticias?q={search_term_string}",
                },
                "query-input": "required name=search_term_string",
              },
            },
          ],
        }),
      },
      {
        type: "application/ld+json",
        children: jsonLd(
          [
            { name: "Notícias de IA", url: "https://ianewsbr.com/noticias" },
            { name: "Ranking IA", url: "https://ianewsbr.com/ranking" },
            { name: "Big Techs", url: "https://ianewsbr.com/categoria/bigtech" },
            { name: "IA no Brasil", url: "https://ianewsbr.com/categoria/brasil" },
            { name: "Regulação da IA", url: "https://ianewsbr.com/categoria/regulacao" },
            { name: "Ferramentas de IA", url: "https://ianewsbr.com/categoria/ferramentas" },
            {
              name: "IA para empresas",
              url: "https://ianewsbr.com/artigos/inteligencia-artificial-nas-empresas",
            },
            { name: "Newsletter", url: "https://ianewsbr.com/newsletter" },
            { name: "Sobre o IA News", url: "https://ianewsbr.com/sobre" },
          ].map((item, i) => ({
            "@context": "https://schema.org",
            "@type": "SiteNavigationElement",
            position: i + 1,
            name: item.name,
            url: item.url,
          })),
        ),
      },
      // Pixel da Meta (só quando VITE_META_PIXEL_ID estiver definido na Vercel)
      ...(import.meta.env.VITE_META_PIXEL_ID
        ? [
            {
              children: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');try{if(localStorage.getItem('ianews-consent-v1')!=='all')fbq('consent','revoke')}catch(e){fbq('consent','revoke')}fbq('init','${String(import.meta.env.VITE_META_PIXEL_ID).replace(/[^0-9]/g, "")}');fbq('track','PageView');`,
            },
          ]
        : []),
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const lastUser = useRef<string | null | undefined>(undefined);
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  // Só escuta o login quando há sessão salva ou numa tela que usa login:
  // leitores comuns não baixam a biblioteca de autenticação.
  const [authArmed, setAuthArmed] = useState(false);
  useEffect(() => {
    if (authArmed) return;
    if (hasStoredSession() || /^\/(auth|cadastro|admin|habitos|crm|briefing|previa)/.test(pathname))
      setAuthArmed(true);
  }, [pathname, authArmed]);
  useEffect(() => {
    if (!authArmed) return;
    let unsub: (() => void) | undefined;
    let alive = true;
    loadSupabase().then((supabase) => {
      if (!alive) return;
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event, session) => {
        const uid = session?.user?.id ?? null;
        const prev = lastUser.current;
        lastUser.current = uid;
        if (event === "INITIAL_SESSION") return;
        // O Supabase repete SIGNED_IN ao voltar para a aba: só recarrega se a pessoa mudou.
        if (event === "SIGNED_IN" && prev === uid) return;
        if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
        router.invalidate();
        if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
      });
      unsub = () => subscription.unsubscribe();
    });
    return () => {
      alive = false;
      unsub?.();
    };
  }, [authArmed, router, queryClient]);

  // Pixel da Meta: o script conta a 1ª página; aqui contam as trocas de página dentro do site.
  useEffect(
    () =>
      router.subscribe("onResolved", (e) => {
        if (e.pathChanged && e.fromLocation) pixel("PageView");
      }),
    [router],
  );

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <div className="app-shell">
        <Outlet />
      </div>
      <ScrollToTop />
      <RouteProgress />
      <VisitTracker />
      <SubscribeDialog />
      <ConsentBanner />
      <SmartPopup />
      <PwaManager />

      <Toaster />
    </QueryClientProvider>
  );
}
