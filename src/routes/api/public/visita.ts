import { createFileRoute } from "@tanstack/react-router";

import { rateLimited } from "@/lib/rate-limit.server";
import { tokenDaVisitaOk } from "@/lib/visita-token.server";

/* Leitura de verdade de cada visita: rolagem máxima, segundos com a página visível e as métricas de
   velocidade (LCP, INP, CLS). Uma visita só conta como pessoa ("humano") depois de rolar 25% da página
   ou ficar 10 segundos nela. Só atualiza visitas das últimas 6 horas, com o token devolvido pelo /track. */

const num = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : null;
};

export const Route = createFileRoute("/api/public/visita")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const limited = await rateLimited(request, "visita", 400, 600);
        if (limited) return limited;
        try {
          const body = JSON.parse(await request.text()) as Record<string, unknown>;
          const id = String(body["id"] ?? "");
          const token = String(body["token"] ?? "");
          if (!/^[0-9a-f-]{36}$/.test(id) || !tokenDaVisitaOk(id, token)) {
            return Response.json({ ok: false }, { status: 400 });
          }
          const scroll = num(body["scroll"], 0, 100);
          const segundos = num(body["segundos"], 0, 7200);
          const humano = (scroll ?? 0) >= 25 || (segundos ?? 0) >= 10;
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { error } = await (
            supabaseAdmin.rpc as unknown as (
              f: string,
              a: Record<string, unknown>,
            ) => Promise<{ error: { message: string } | null }>
          )("site_visita_leitura", {
            p_id: id,
            p_scroll: scroll === null ? null : Math.round(scroll),
            p_segundos: segundos === null ? null : Math.round(segundos),
            p_humano: humano,
            p_lcp: num(body["lcp"], 0, 120000),
            p_inp: num(body["inp"], 0, 60000),
            p_cls: num(body["cls"], 0, 50),
          });
          if (error) console.error("[visita] update", error.message);
          return Response.json({ ok: !error });
        } catch {
          return Response.json({ ok: false }, { status: 400 });
        }
      },
    },
  },
});
