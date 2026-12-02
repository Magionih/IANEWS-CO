import { createFileRoute } from "@tanstack/react-router";
import { createHash } from "crypto";

import {
  FATURAMENTOS_PAUTA,
  normalizeInstagram,
  SETORES_PAUTA,
  USOS_IA,
  validatePauta,
  validatePautaInicio,
  type PautaInput,
} from "@/lib/pauta-validate";
import { tokenDe, tokenOk } from "@/lib/pauta-token.server";
import { rateLimited } from "@/lib/rate-limit.server";

/* Recebe o formulário da página /pauta, em dois passos:
   1) etapa "inicio": nome, WhatsApp e empresa. Grava em pauta_leads com status "parcial"; o banco já abre o
      negócio no CRM com a tarefa de chamar no WhatsApp em até 24h. Devolve id + token (assinado aqui).
   2) conclusão: com id + token, completa a mesma linha (status "novo"); o CRM recebe a história e o
      comercial é avisado. Sem id (ou com token inválido), grava uma pauta completa nova, como antes.
   Revalida tudo, descarta robôs (campo isca) e limita envios por hora por IP ou e-mail. */


const NOTIFY_TO = ["ianewscomercial@gmail.com"];
const LIMIT_PER_HOUR = 3;

const str = (v: unknown, max = 1000) => (typeof v === "string" ? v.slice(0, max) : "");
const optional = (v: unknown, max = 300) => {
  const t = str(v, max).trim();
  return t ? t : null;
};

export const Route = createFileRoute("/api/public/pauta")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const limited = await rateLimited(request, "pauta", 5, 600);
        if (limited) return limited;
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return Response.json({ ok: false, error: "Envio inválido." }, { status: 400 });
        }

        // Campo isca: robô preenche, pessoa não vê. Responde sucesso e não grava.
        if (str(body["empresa_site"]).trim()) return Response.json({ ok: true });

        // Funil do Instagram (/sua-pauta): empresa vem no 2º passo, sem e-mail obrigatório.
        const ig = body["fluxo"] === "instagram";
        const escolha = (v: unknown, opcoes: string[]) => {
          const t = str(v, 80).trim();
          return opcoes.includes(t) ? t : null;
        };
        const extrasIg = ig
          ? {
              setor: escolha(body["setor"], SETORES_PAUTA),
              faturamento: escolha(body["faturamento"], FATURAMENTOS_PAUTA),
              uso_ia: escolha(body["uso_ia"], USOS_IA),
              newsletter: body["newsletter"] === true,
              fluxo: "instagram",
            }
          : {};

        if (body["etapa"] === "empresa") {
          // 2º passo do funil: grava empresa, setor, faturamento e uso de IA na pauta iniciada.
          const id = str(body["id"], 60);
          const tok = str(body["token"], 80);
          const empresa = str(body["empresa"], 160).trim();
          if (!/^[0-9a-f-]{36}$/.test(id) || !tok || !tokenOk(id, tok)) {
            return Response.json({ ok: false }, { status: 400 });
          }
          if (!empresa) {
            return Response.json(
              { ok: false, errors: { empresa: "Preencha este campo." } },
              { status: 422 },
            );
          }
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabela fora dos tipos gerados
          const { error } = await (supabaseAdmin as any)
            .from("pauta_leads")
            .update({ empresa, ...extrasIg })
            .eq("id", id)
            .eq("status", "parcial");
          if (error) console.error("[pauta] empresa update", error.message);
          return Response.json({ ok: !error });
        }

        if (body["etapa"] === "inicio") {
          const { errors, clean } = validatePautaInicio(
            {
              nome: str(body["nome"], 200),
              whatsapp: str(body["whatsapp"], 40),
              empresa: str(body["empresa"], 200),
            },
            { exigeEmpresa: !ig },
          );
          const insta = normalizeInstagram(str(body["instagram"], 300));
          if (insta === null) errors.instagram = "Use o @ do perfil.";
          if (Object.keys(errors).length) {
            return Response.json({ ok: false, errors }, { status: 422 });
          }
          const ua0 = request.headers.get("user-agent") ?? "";
          const ip0 =
            request.headers.get("x-real-ip") ??
            request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
            "sem-ip";
          const slug0 = optional(body["article_slug"], 200);
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabela fora dos tipos gerados
          const { data, error } = await (supabaseAdmin as any)
            .from("pauta_leads")
            .insert({
              nome: clean.nome,
              cargo: "",
              empresa: clean.empresa,
              whatsapp: clean.whatsapp,
              instagram: insta || null,
              ...(ig ? { fluxo: "instagram" } : {}),
              email: "",
              descricao: "",
              consentimento: true,
              status: "parcial",
              origem_path: optional(body["origem_path"], 300),
              article_slug: slug0 && /^[a-z0-9-]{3,200}$/.test(slug0) ? slug0 : null,
              utm_source: optional(body["utm_source"], 80),
              utm_medium: optional(body["utm_medium"], 80),
              utm_campaign: optional(body["utm_campaign"], 120),
              device: /mobi|android|iphone|ipad/i.test(ua0) ? "celular" : "computador",
              ip_hash: createHash("sha256")
                .update(`${ip0}|ianews-pauta`)
                .digest("hex")
                .slice(0, 40),
            })
            .select("id")
            .single();
          if (error || !data) {
            console.error("[pauta] inicio insert error", error?.message);
            return Response.json(
              { ok: false, error: "Não conseguimos guardar agora. Tente de novo em instantes." },
              { status: 500 },
            );
          }
          return Response.json({ ok: true, id: data.id, token: tokenDe(data.id) });
        }

        const input: PautaInput = {
          nome: str(body["nome"], 200),
          cargo: str(body["cargo"], 200),
          empresa: str(body["empresa"], 200),
          site: str(body["site"], 300),
          instagram: str(body["instagram"], 300),
          linkedin: str(body["linkedin"], 300),
          whatsapp: str(body["whatsapp"], 40),
          email: str(body["email"], 300),
          descricao: str(body["descricao"], 2000),
          link_noticia: str(body["link_noticia"], 300),
          consentimento: body["consentimento"] === true,
        };
        const { errors, clean } = validatePauta(input, {
          audio: body["audio"] === true,
          semEmail: ig,
        });
        if (Object.keys(errors).length) {
          return Response.json({ ok: false, errors }, { status: 422 });
        }

        const ua = request.headers.get("user-agent") ?? "";
        const ip =
          request.headers.get("x-real-ip") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "sem-ip";
        const ipHash = createHash("sha256").update(`${ip}|ianews-pauta`).digest("hex").slice(0, 40);

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const db = supabaseAdmin as any;

        const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const recent = (col: "ip_hash" | "email", value: string) =>
          db
            .from("pauta_leads")
            .select("id", { count: "exact", head: true })
            .gte("created_at", since)
            .eq(col, value);
        const [byIp, byEmail] = await Promise.all([
          recent("ip_hash", ipHash),
          clean.email ? recent("email", clean.email) : Promise.resolve({ count: 0 }),
        ]);
        if (Math.max(byIp.count ?? 0, byEmail.count ?? 0) >= LIMIT_PER_HOUR) {
          return Response.json(
            {
              ok: false,
              error:
                "Recebemos várias pautas suas na última hora. Tente de novo mais tarde ou escreva para ianewscomercial@gmail.com.",
            },
            { status: 429 },
          );
        }

        const origemPath = optional(body["origem_path"], 300);
        const articleSlug = optional(body["article_slug"], 200);
        const device = /mobi|android|iphone|ipad/i.test(ua) ? "celular" : "computador";

        const row = {
          nome: clean.nome,
          cargo: clean.cargo,
          empresa: clean.empresa,
          site: clean.site || null,
          instagram: clean.instagram || null,
          linkedin: clean.linkedin || null,
          whatsapp: clean.whatsapp,
          email: clean.email,
          descricao: clean.descricao,
          link_noticia: clean.link_noticia || null,
          consentimento: true,
          origem_path: origemPath,
          article_slug: articleSlug && /^[a-z0-9-]{3,200}$/.test(articleSlug) ? articleSlug : null,
          utm_source: optional(body["utm_source"], 80),
          utm_medium: optional(body["utm_medium"], 80),
          utm_campaign: optional(body["utm_campaign"], 120),
          device,
          ip_hash: ipHash,
          ...extrasIg,
        };

        const idInicio = str(body["id"], 60);
        const tokInicio = str(body["token"], 80);
        let error: { message: string } | null = null;
        if (/^[0-9a-f-]{36}$/.test(idInicio) && tokInicio && tokenOk(idInicio, tokInicio)) {
          // Conclui a pauta iniciada no passo 1 (mesma linha: o CRM recebe a história).
          const { data: upd, error: e1 } = await db
            .from("pauta_leads")
            .update({ ...row, status: "novo" })
            .eq("id", idInicio)
            .eq("status", "parcial")
            .select("id");
          error = e1;
          if (!e1 && !(upd ?? []).length) error = (await db.from("pauta_leads").insert(row)).error;
        } else {
          error = (await db.from("pauta_leads").insert(row)).error;
        }
        if (error) {
          console.error("[pauta] insert error", error.message);
          return Response.json(
            {
              ok: false,
              error:
                "Não conseguimos enviar agora. Tente de novo ou escreva para ianewscomercial@gmail.com.",
            },
            { status: 500 },
          );
        }

        // Avisos por e-mail: não bloqueiam a resposta se o envio falhar.
        try {
          const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
          await Promise.allSettled([
            ...NOTIFY_TO.map((to) =>
              sendTemplateEmail("pauta-notification", to, {
                templateData: row,
                replyTo: row.email || undefined,
              }),
            ),
            row.email &&
              sendTemplateEmail("pauta-confirmation", row.email, {
                templateData: { nome: row.nome, empresa: row.empresa },
              replyTo: "ianewscomercial@gmail.com",
            }),
          ]);
        } catch (err) {
          console.error("[pauta] notify failed", err instanceof Error ? err.message : err);
        }

        return Response.json({ ok: true });
      },
    },
  },
});
