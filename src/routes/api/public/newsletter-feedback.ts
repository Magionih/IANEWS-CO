import { createFileRoute } from "@tanstack/react-router";

import { rateLimited } from "@/lib/rate-limit.server";

/* "Esta edição foi útil?" da newsletter: um clique no e-mail grava o voto (1 a 3) da edição e
   mostra um agradecimento. O token é o mesmo do descadastro, para ligar o voto ao assinante;
   sem token, o voto entra anônimo. Um voto por assinante por edição (o último vale). */

const page = (titulo: string, texto: string) =>
  new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titulo} · IA News</title></head>
<body style="margin:0;background:#F5F6F8;font-family:Inter,Arial,sans-serif;color:#111418">
<main style="max-width:520px;margin:12vh auto 0;padding:0 20px;text-align:center">
<img src="https://ianewsbr.com/email/ianews-logo.png" alt="IA News" width="140" height="28" style="display:block;margin:0 auto 28px">
<h1 style="font-family:Georgia,serif;font-weight:600;font-size:28px;margin:0 0 10px">${titulo}</h1>
<p style="font-size:16px;line-height:1.55;color:#4A515D;margin:0 0 24px">${texto}</p>
<a href="https://ianewsbr.com/?utm_source=newsletter&utm_medium=email&utm_content=avaliacao" style="display:inline-block;padding:13px 22px;background:#1F5EFF;color:#fff;border-radius:6px;font-weight:600;text-decoration:none">Ir para o site</a>
</main></body></html>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-robots-tag": "noindex",
      },
    },
  );

export const Route = createFileRoute("/api/public/newsletter-feedback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const limited = await rateLimited(request, "newsletter-feedback", 20, 600);
        if (limited) return limited;
        const q = new URL(request.url).searchParams;
        const e = q.get("e") ?? "";
        const f = q.get("f") ?? "";
        const v = Number(q.get("v"));
        const t = (q.get("t") ?? "").trim();
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(e) ||
          !["7h", "decide"].includes(f) ||
          ![1, 2, 3].includes(v)
        ) {
          return page("Link inválido", "Não conseguimos registrar sua avaliação por este link.");
        }
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabela fora dos tipos gerados
          const db = supabaseAdmin as any;
          let leadId: string | null = null;
          if (/^[A-Za-z0-9_-]{16,80}$/.test(t)) {
            const { data } = await db
              .from("leads")
              .select("id")
              .eq("confirm_token", t)
              .maybeSingle();
            leadId = data?.id ?? null;
          }
          if (leadId) {
            await db.from("newsletter_feedback").upsert(
              {
                edition_date: e,
                formato: f,
                voto: v,
                lead_id: leadId,
                created_at: new Date().toISOString(),
              },
              { onConflict: "edition_date,lead_id" },
            );
          } else {
            await db.from("newsletter_feedback").insert({ edition_date: e, formato: f, voto: v });
          }
        } catch (err) {
          console.error("[newsletter-feedback]", err instanceof Error ? err.message : err);
        }
        return page(
          "Obrigado pela avaliação!",
          v === 3
            ? "Que bom que foi útil. Amanhã às 7h tem mais."
            : "Anotado. Vamos usar sua resposta para melhorar as próximas edições.",
        );
      },
    },
  },
});
