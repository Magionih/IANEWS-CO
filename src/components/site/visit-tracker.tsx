import { useEffect, useRef } from "react";
import { useRouterState } from "@tanstack/react-router";

import { hasStoredSession, loadSupabase } from "@/integrations/supabase/lazy";
import { trackCta } from "@/lib/cta-tracking";

function getSessionId() {
  try {
    const key = "ianews_sid";
    let sid = sessionStorage.getItem(key);
    if (!sid) {
      sid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem(key, sid);
    }
    return sid;
  } catch {
    return "";
  }
}

type Leitura = {
  id: string;
  token: string;
  inicio: number;
  visivelMs: number;
  desde: number | null;
  scroll: number;
  humanoEnviado: boolean;
};

/* Métricas de velocidade dos leitores (LCP, INP, CLS), medidas uma vez por carregamento de página. */
const vitais = { lcp: 0, inp: 0, cls: 0, iniciado: false };
function medirVitais() {
  if (vitais.iniciado || typeof PerformanceObserver === "undefined") return;
  vitais.iniciado = true;
  const observar = (type: string, fn: (e: PerformanceEntry) => void, extra = {}) => {
    try {
      new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({
        type,
        buffered: true,
        ...extra,
      } as PerformanceObserverInit);
    } catch {
      /* navegador sem suporte a este tipo */
    }
  };
  observar("largest-contentful-paint", (e) => {
    vitais.lcp = Math.round(e.startTime);
  });
  observar("layout-shift", (e) => {
    const ls = e as PerformanceEntry & { value: number; hadRecentInput: boolean };
    if (!ls.hadRecentInput) vitais.cls = Math.round((vitais.cls + ls.value) * 1000) / 1000;
  });
  observar(
    "event",
    (e) => {
      const ev = e as PerformanceEntry & { interactionId?: number };
      if (ev.interactionId) vitais.inp = Math.max(vitais.inp, Math.round(e.duration));
    },
    { durationThreshold: 40 },
  );
}

function scrollPct() {
  const h = document.documentElement.scrollHeight - window.innerHeight;
  if (h <= 0) return 100;
  return Math.min(100, Math.round((window.scrollY / h) * 100));
}

function enviarLeitura(l: Leitura) {
  const agora = Date.now();
  const ms = l.visivelMs + (l.desde ? agora - l.desde : 0);
  const payload = JSON.stringify({
    id: l.id,
    token: l.token,
    scroll: l.scroll,
    segundos: Math.round(ms / 1000),
    inp: vitais.inp || null,
    lcp: vitais.lcp || null,
    cls: vitais.cls,
  });
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/public/visita", new Blob([payload], { type: "text/plain" }));
      return;
    }
  } catch {
    /* fallback abaixo */
  }
  void fetch("/api/public/visita", { method: "POST", body: payload, keepalive: true }).catch(
    () => undefined,
  );
}

/** Registra um pageview por navegação, sem bloquear a renderização. Depois, manda a leitura
 *  (rolagem, tempo visível, velocidade) e marca a visita como pessoa quando ela rola 25% ou fica 10 s. */
export function VisitTracker() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const last = useRef<string>("");
  const leitura = useRef<Leitura | null>(null);

  // Cliques em qualquer chamada que registra exibição (data-cta): mede taxa de clique por chamada.
  useEffect(() => {
    medirVitais();
    const onClick = (e: MouseEvent) => {
      const alvo = (e.target as Element | null)?.closest?.("a,button");
      const bloco = alvo?.closest?.("[data-cta]") as HTMLElement | null;
      if (!alvo || !bloco) return;
      trackCta({
        event: "click",
        placement: bloco.dataset.cta ?? "desconhecido",
        variant: bloco.dataset.ctaVariant ?? "default",
        articleSlug: bloco.dataset.ctaSlug ?? null,
      });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // Leitura da visita atual: rolagem e tempo com a página visível.
  useEffect(() => {
    const onScroll = () => {
      const l = leitura.current;
      if (!l) return;
      l.scroll = Math.max(l.scroll, scrollPct());
      if (!l.humanoEnviado && l.scroll >= 25) {
        l.humanoEnviado = true;
        enviarLeitura(l);
      }
    };
    const onVis = () => {
      const l = leitura.current;
      if (!l) return;
      if (document.visibilityState === "hidden") {
        if (l.desde) l.visivelMs += Date.now() - l.desde;
        l.desde = null;
        enviarLeitura(l);
      } else l.desde = Date.now();
    };
    const tick = window.setInterval(() => {
      const l = leitura.current;
      if (!l || l.humanoEnviado || !l.desde) return;
      if (l.visivelMs + Date.now() - l.desde >= 10_000) {
        l.humanoEnviado = true;
        enviarLeitura(l);
      }
    }, 2000);
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onVis);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onVis);
    };
  }, []);

  useEffect(() => {
    const full = `${pathname}${search ?? ""}`;
    if (!full || last.current === full) return;
    last.current = full;
    const anterior = leitura.current;
    if (anterior) {
      if (anterior.desde) anterior.visivelMs += Date.now() - anterior.desde;
      anterior.desde = null;
      enviarLeitura(anterior);
      leitura.current = null;
    }
    const inicio = Date.now();

    const send = async () => {
      let userId: string | null = null;
      try {
        if (hasStoredSession()) {
          const { data } = await (await loadSupabase()).auth.getSession();
          userId = data.session?.user.id ?? null;
        }
      } catch {
        userId = null;
      }
      try {
        const res = await fetch("/api/public/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            path: full,
            title: document.title,
            referrer: document.referrer || null,
            sessionId: getSessionId(),
            userId,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { id?: string; token?: string };
        if (json.id && json.token && last.current === full) {
          const l: Leitura = {
            id: json.id,
            token: json.token,
            inicio,
            visivelMs: 0,
            desde: document.visibilityState === "visible" ? inicio : null,
            scroll: scrollPct(),
            humanoEnviado: false,
          };
          leitura.current = l;
        }
      } catch {
        /* tracking nunca quebra a página */
      }
    };

    const t = window.setTimeout(() => void send(), 700);
    return () => window.clearTimeout(t);
  }, [pathname, search]);

  return null;
}
