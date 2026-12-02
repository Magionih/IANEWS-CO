import { createFileRoute } from "@tanstack/react-router";

import { tokenOk } from "@/lib/pauta-token.server";
import { rateLimited } from "@/lib/rate-limit.server";

/* Áudio da história gravado no /sua-pauta. Recebe o arquivo (até 15 MB) com o id + token da pauta
   iniciada, guarda no bucket privado "pautas-audio", marca a pauta e deixa no negócio do CRM um link
   para ouvir (válido por 30 dias). */

const TIPOS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
};
const MAX_BYTES = 15 * 1024 * 1024;

export const Route = createFileRoute("/api/public/pauta-audio")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const limited = await rateLimited(request, "pauta-audio", 6, 600);
        if (limited) return limited;
        const url = new URL(request.url);
        const id = url.searchParams.get("id") ?? "";
        const token = url.searchParams.get("token") ?? "";
        if (!/^[0-9a-f-]{36}$/.test(id) || !tokenOk(id, token)) {
          return Response.json({ ok: false, error: "Link inválido." }, { status: 400 });
        }
        const tipo = (request.headers.get("content-type") ?? "")
          .split(";")[0]!
          .trim()
          .toLowerCase();
        const ext = TIPOS[tipo];
        if (!ext)
          return Response.json(
            { ok: false, error: "Formato de áudio não aceito." },
            { status: 415 },
          );
        const buf = new Uint8Array(await request.arrayBuffer());
        if (buf.byteLength < 1000 || buf.byteLength > MAX_BYTES) {
          return Response.json(
            { ok: false, error: "O áudio precisa ter até 15 MB." },
            { status: 413 },
          );
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabelas fora dos tipos gerados
        const db = supabaseAdmin as any;
        const { data: pauta } = await db
          .from("pauta_leads")
          .select("id, status, nome")
          .eq("id", id)
          .maybeSingle();
        if (!pauta)
          return Response.json({ ok: false, error: "Pauta não encontrada." }, { status: 404 });

        const path = `${id}/historia-${Date.now()}.${ext}`;
        const up = await db.storage.from("pautas-audio").upload(path, buf, {
          contentType: tipo,
          upsert: false,
        });
        if (up.error) {
          console.error("[pauta-audio] upload", up.error.message);
          return Response.json(
            { ok: false, error: "Não conseguimos guardar o áudio." },
            { status: 500 },
          );
        }
        await db.from("pauta_leads").update({ audio_path: path }).eq("id", id);

        // Link para a redação ouvir, direto no negócio do CRM.
        try {
          const { data: assinado } = await db.storage
            .from("pautas-audio")
            .createSignedUrl(path, 60 * 60 * 24 * 30);
          const { data: neg } = await db
            .from("crm_negocios")
            .select("id, empresa_id, pessoa_id")
            .eq("pauta_lead_id", id)
            .maybeSingle();
          if (neg && assinado?.signedUrl) {
            await db.from("crm_atividades").insert({
              tipo: "nota",
              canal: "site",
              texto: `Áudio da história gravado no site (link válido por 30 dias): ${assinado.signedUrl}`,
              empresa_id: neg.empresa_id,
              pessoa_id: neg.pessoa_id,
              negocio_id: neg.id,
            });
          }
        } catch (err) {
          console.error("[pauta-audio] crm", err instanceof Error ? err.message : err);
        }
        return Response.json({ ok: true });
      },
    },
  },
});
