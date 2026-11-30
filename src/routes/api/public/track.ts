import { createFileRoute } from "@tanstack/react-router";
import { createHash } from "crypto";
import { tokenDaVisita } from "@/lib/visita-token.server";
import { rateLimited } from "@/lib/rate-limit.server";

function parseUA(ua: string) {
  const u = ua.toLowerCase();
  const device = /ipad|tablet/.test(u)
    ? "tablet"
    : /mobi|iphone|android/.test(u)
      ? "mobile"
      : "desktop";
  const os = /iphone|ipad|ios/.test(u)
    ? "iOS"
    : /android/.test(u)
      ? "Android"
      : /windows/.test(u)
        ? "Windows"
        : /mac os/.test(u)
          ? "macOS"
          : /linux/.test(u)
            ? "Linux"
            : "desconhecido";
  const browser = /instagram/.test(u)
    ? "Instagram"
    : /fban|fbav/.test(u)
      ? "Facebook"
      : /edg\//.test(u)
        ? "Edge"
        : /chrome|crios/.test(u)
          ? "Chrome"
          : /firefox|fxios/.test(u)
            ? "Firefox"
            : /safari/.test(u)
              ? "Safari"
              : "desconhecido";
  return { device, os, browser };
}

const isBot = (ua: string) =>
  /bot|crawler|spider|crawling|preview|lighthouse|headless|pingdom|slurp/i.test(ua);

export const Route = createFileRoute("/api/public/track")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const limited = await rateLimited(request, "track", 300, 600);
        if (limited) return limited;
        try {
          const ua = request.headers.get("user-agent") ?? "";
          if (isBot(ua)) return Response.json({ ok: true, skipped: "bot" });

          const body = (await request.json()) as {
            path?: string;
            title?: string;
            referrer?: string;
            sessionId?: string;
            userId?: string | null;
          };
          const path = (body.path ?? "/").slice(0, 300);
          if (!path.startsWith("/") || path.startsWith("/api")) {
            return Response.json({ ok: true, skipped: "path" });
          }

          const ip =
            request.headers.get("cf-connecting-ip") ??
            request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
            "";
          const country =
            request.headers.get("cf-ipcountry") ??
            request.headers.get("x-vercel-ip-country") ??
            null;
          const visitorHash = createHash("sha256")
            .update(`${ip}|${ua}|ianews-visits`)
            .digest("hex")
            .slice(0, 40);
          const { device, os, browser } = parseUA(ua);

          let referrerHost: string | null = null;
          let utm: Record<string, string | null> = {
            utm_source: null,
            utm_medium: null,
            utm_campaign: null,
            utm_content: null,
            utm_term: null,
          };
          if (body.referrer) {
            try {
              referrerHost = new URL(body.referrer).hostname;
            } catch {
              referrerHost = null;
            }
          }
          try {
            const full = new URL(path, "https://ianewsbr.com");
            utm = {
              utm_source: full.searchParams.get("utm_source"),
              utm_medium: full.searchParams.get("utm_medium"),
              utm_campaign: full.searchParams.get("utm_campaign"),
              utm_content: full.searchParams.get("utm_content")?.slice(0, 120) ?? null,
              utm_term: full.searchParams.get("utm_term")?.slice(0, 120) ?? null,
            };
          } catch {
            /* ignore */
          }

          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

          const { count } = await supabaseAdmin
            .from("site_visits")
            .select("id", { count: "exact", head: true })
            .eq("visitor_hash", visitorHash);

          const { data: nova, error } = await supabaseAdmin
            .from("site_visits")
            .insert({
              path: path.split("?")[0]!.slice(0, 300),
              title: (body.title ?? "").slice(0, 300) || null,
              referrer: (body.referrer ?? "").slice(0, 500) || null,
              referrer_host: referrerHost,
              utm_source: utm["utm_source"],
              utm_medium: utm["utm_medium"],
              utm_campaign: utm["utm_campaign"],
              utm_content: utm["utm_content"],
              utm_term: utm["utm_term"],
              visitor_hash: visitorHash,
              session_id: (body.sessionId ?? "").slice(0, 60),
              user_id:
                typeof body.userId === "string" && /^[0-9a-f-]{36}$/i.test(body.userId)
                  ? body.userId
                  : null,
              device,
              os,
              browser,
              country,
              is_new_visitor: (count ?? 0) === 0,
            } as never)
            .select("id")
            .single();
          if (error) console.error("[track] insert", error.message);
          // Leituras por matéria (views_count), para o painel e o ranking de mais lidas
          const m = path.split("?")[0]!.match(/^\/materia\/([a-z0-9-]+)\/?$/);
          if (m) {
            const { error: e2 } = await supabaseAdmin.rpc(
              "article_view" as never,
              { p_slug: m[1] } as never,
            );
            if (e2) console.error("[track] view", e2.message);
          }
          const id = (nova as { id?: string } | null)?.id;
          // id + token: o navegador manda depois a rolagem, o tempo e a velocidade desta visita.
          return Response.json({
            ok: !error,
            id: id ?? null,
            token: id ? tokenDaVisita(id) : null,
          });
        } catch (err) {
          console.error("[track] failed", err instanceof Error ? err.message : String(err));
          return Response.json({ ok: false });
        }
      },
    },
  },
});
