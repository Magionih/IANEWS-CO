import { createFileRoute } from "@tanstack/react-router";

import { cronUnauthorized, readJson } from "@/lib/cron-auth.server";

/** Upload com uma repetição: o storage às vezes falha sem mensagem. */
async function subir(db: any, dest: string, png: Buffer): Promise<void> {
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const { error } = await db.storage
      .from("producoes")
      .upload(dest, png, { contentType: "image/png", upsert: true });
    if (!error) return;
    if (tentativa === 2) throw new Error(error.message || "falha no envio da imagem");
    await new Promise((r) => setTimeout(r, 1500));
  }
}

/** Gera o PDF da prévia a partir do que está gravado (matéria, telas, fotos, collabs) e grava em
 *  auto_producoes.previa_pdf. Gravar o PDF reaciona o aviso da prévia: ele vai para Aprovações já com o
 *  PDF anexado. Usada logo depois da produção e, se falhar, de novo na rodada seguinte. */
async function gravarPreviaPdf(db: any, producaoId: string): Promise<string> {
  const { gerarPreviaPdf } = await import("@/lib/automacao/previa-pdf.server");
  const { numeroOficial } = await import("@/lib/whatsapp/ycloud.server");
  const { data: pr, error } = await db
    .from("auto_producoes")
    .select("id, versao, conteudo, telas, fotos, collabs, article_id, briefing_id, pessoa_id, empresa_id")
    .eq("id", producaoId)
    .single();
  if (error || !pr) throw new Error(`PDF da prévia: produção não encontrada (${error?.message ?? ""})`);
  const [{ data: b }, { data: art }, { data: pes }, { data: emp }] = await Promise.all([
    db.from("auto_briefings").select("dados").eq("id", pr.briefing_id).maybeSingle(),
    pr.article_id ? db.from("articles").select("slug").eq("id", pr.article_id).maybeSingle() : Promise.resolve({ data: null }),
    pr.pessoa_id ? db.from("crm_pessoas").select("nome").eq("id", pr.pessoa_id).maybeSingle() : Promise.resolve({ data: null }),
    pr.empresa_id ? db.from("crm_empresas").select("nome").eq("id", pr.empresa_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const dados = (b?.dados ?? {}) as Record<string, unknown>;
  const c = (pr.conteudo ?? {}) as Record<string, string>;
  const nome = String(dados.nome ?? pes?.nome ?? "");
  const cargo = String(dados.cargo ?? "");
  const empresa = String(dados.empresa ?? emp?.nome ?? "");
  const foto = ((pr.fotos ?? []) as string[])[0] ?? null;
  const pdf = await gerarPreviaPdf({
    titulo: c.titulo ?? "",
    dek: c.dek ?? "",
    body_markdown: c.body_markdown ?? "",
    category: c.category ?? "",
    legenda: c.legenda ?? "",
    slug: art?.slug ?? null,
    telas: (pr.telas ?? []) as string[],
    foto,
    legendaFoto: foto
      ? `${[nome, cargo && empresa ? `${cargo} da ${empresa}` : cargo || empresa].filter(Boolean).join(", ")}. Foto: divulgação${empresa ? `/${empresa}` : ""}`
      : null,
    collabs: ((pr.collabs ?? []) as string[]).filter(Boolean),
    nome,
    whatsapp: numeroOficial(),
  });
  const base = (empresa || nome).normalize("NFD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "destaque";
  const arquivo = `${producaoId}/Previa-IA-News-${base}-v${pr.versao}.pdf`;
  let e5: { message?: string } | null = null;
  for (let t = 0; t < 3; t++) {
    ({ error: e5 } = await db.storage.from("producoes").upload(arquivo, pdf, { contentType: "application/pdf", upsert: true }));
    if (!e5) break;
    await new Promise((r) => setTimeout(r, 1500));
  }
  if (e5) throw new Error(`PDF da prévia: ${e5.message || "falha no envio"}`);
  const url = db.storage.from("producoes").getPublicUrl(arquivo).data.publicUrl as string;
  const { error: e6 } = await db.from("auto_producoes").update({ previa_pdf: url, erro: null }).eq("id", producaoId);
  if (e6) throw new Error(`PDF da prévia: ${e6.message}`);
  return url;
}

/* Esteira de produção do destaque: para cada briefing enviado (ou com ajuste pedido), a IA escreve a
   matéria, a legenda e as telas; as fotos do briefing viram capa e imagens públicas; as telas viram PNG;
   o banco grava a prévia e avisa o lead. Depois, envia pelo WhatsApp os avisos automáticos pendentes. */

const SITE = process.env.NEWSLETTER_SITE_URL?.trim() || "https://ianewsbr.com";

/* Fotos do briefing → JPG público. O logo (PNG/SVG com transparência ou com "logo" no nome) não vira
   foto: em JPG o fundo transparente fica preto e a capa saía com o logo apagado. A capa usa a primeira
   foto vertical (as telas são 1080x1350); as outras seguem a ordem enviada. */
async function copiarFotos(db: any, producaoId: string, paths: string[]): Promise<string[]> {
  const fotos: { url: string; vertical: boolean }[] = [];
  for (const [i, path] of paths.slice(0, 6).entries()) {
    try {
      const { data, error } = await db.storage.from("briefings").download(path);
      if (error || !data) continue;
      const { default: sharp } = await import("sharp");
      const bruto = Buffer.from(await data.arrayBuffer());
      const meta = await sharp(bruto).metadata();
      if (/logo/i.test(path) || meta.format === "svg" || (meta.hasAlpha && (await temTransparencia(sharp, bruto)))) continue;
      const jpg = await sharp(bruto)
        .rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 86 })
        .toBuffer();
      const dest = `${producaoId}/foto-${i + 1}.jpg`;
      const { error: e2 } = await db.storage
        .from("producoes")
        .upload(dest, jpg, { contentType: "image/jpeg", upsert: true });
      if (e2) continue;
      const largura = (meta.orientation ?? 1) >= 5 ? meta.height : meta.width;
      const altura = (meta.orientation ?? 1) >= 5 ? meta.width : meta.height;
      fotos.push({
        url: db.storage.from("producoes").getPublicUrl(dest).data.publicUrl,
        vertical: (altura ?? 0) > (largura ?? 0),
      });
    } catch {
      /* foto com problema não derruba a produção */
    }
  }
  const capa = fotos.findIndex((f) => f.vertical);
  if (capa > 0) fotos.unshift(...fotos.splice(capa, 1));
  return fotos.slice(0, 5).map((f) => f.url);
}

/** Imagem com canal alfa que de fato usa transparência (mais de 2% dos pixels). */
async function temTransparencia(sharp: any, bruto: Buffer): Promise<boolean> {
  const { data, info } = await sharp(bruto).resize({ width: 200, height: 200, fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let transparentes = 0;
  for (let k = info.channels - 1; k < data.length; k += info.channels) if (data[k] < 250) transparentes++;
  return transparentes / (info.width * info.height) > 0.02;
}

async function handle(request: Request) {
  const denied = await cronUnauthorized(request);
  if (denied) return denied;
  try {
    const body = await readJson<{ limite: number }>(request);
    const limite = Math.min(Math.max(Number(body.limite ?? 2) || 2, 1), 5);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { redigirDestaque } = await import("@/lib/automacao/ia.server");
    const { renderTelaPng } = await import("@/lib/automacao/telas.server");
    const { enviarWhatsApp, whatsappConfigurado } = await import("@/lib/automacao/meta.server");

    const { data: pendentes, error } = await db.rpc("auto_producoes_pendentes", {
      p_limite: limite,
    });
    if (error) throw new Error(error.message);
    type Pendente = {
      briefing_id: string;
      token: string;
      tipo: "pago" | "cortesia";
      dados: Record<string, unknown>;
      fotos: string[] | null;
      ajuste: string | null;
      empresa: string | null;
      pessoa: string | null;
      producao_id: string | null;
      conteudo_anterior: Record<string, unknown> | null;
      versao: number;
    };
    const resultado: unknown[] = [];
    for (const p of (pendentes ?? []) as Pendente[]) {
      const { data: producaoId, error: e1 } = await db.rpc("auto_producao_iniciar", {
        p_briefing: p.briefing_id,
      });
      if (e1) throw new Error(e1.message);
      // Versão nova: o PDF anterior deixa de valer até o novo ficar pronto
      await db.from("auto_producoes").update({ previa_pdf: null }).eq("id", producaoId);
      try {
        const conteudo = await redigirDestaque({
          dados: p.dados ?? {},
          empresa: p.empresa,
          pessoa: p.pessoa,
          tipo: p.tipo,
          ajuste: p.ajuste,
          anterior: (p.conteudo_anterior as never) ?? null,
        });
        if (!conteudo)
          return Response.json(
            { ok: false, error: "AI_API_KEY não configurada." },
            { status: 500 },
          );

        const fotos = await copiarFotos(db, producaoId, p.fotos ?? []);
        const foto = fotos[0] ?? null;
        const nome = String(p.dados?.nome ?? p.pessoa ?? "");
        const cargo = String(p.dados?.cargo ?? "");
        const empresa = String(p.dados?.empresa ?? p.empresa ?? "");
        const telas = [
          {
            tipo: "capa" as const,
            kicker: "Destaque · IA News",
            titulo: conteudo.capa.titulo,
            destaque: conteudo.capa.destaque || nome,
            subtitulo: conteudo.capa.subtitulo,
            foto,
            credito: null,
          },
          {
            tipo: "texto" as const,
            eyebrow: conteudo.texto.eyebrow || "O que mudou com IA",
            titulo: conteudo.texto.titulo,
            paragrafos: conteudo.texto.paragrafos,
            foto: fotos[1] ?? null,
          },
          ...(conteudo.numeros.length
            ? [
                {
                  tipo: "numeros" as const,
                  eyebrow: "Em números",
                  titulo: `${empresa || nome} em números`,
                  numeros: conteudo.numeros,
                },
              ]
            : []),
          ...(conteudo.frase
            ? [
                {
                  tipo: "frase" as const,
                  frase: conteudo.frase.frase,
                  quem: conteudo.frase.quem || nome,
                  cargo: conteudo.frase.cargo || cargo || null,
                  foto: fotos[2] ?? fotos[0] ?? null,
                },
              ]
            : []),
          {
            tipo: "final" as const,
            titulo: conteudo.final.titulo,
            texto: conteudo.final.texto,
            collabs: [] as string[],
          },
        ];
        const urls: string[] = [];
        for (const [i, t] of telas.entries()) {
          const png = await renderTelaPng(t);
          const dest = `${producaoId}/v${p.versao + 1}-tela-${i + 1}.png`;
          await subir(db, dest, png).catch((e) => {
            throw new Error(`Tela ${i + 1}: ${e instanceof Error ? e.message : e}`);
          });
          urls.push(db.storage.from("producoes").getPublicUrl(dest).data.publicUrl);
        }
        const { data: salvo, error: e4 } = await db.rpc("auto_producao_salvar", {
          p_producao: producaoId,
          p_conteudo: conteudo,
          p_telas: urls,
          p_fotos: fotos,
          p_capa: foto,
          p_erro: null,
        });
        if (e4) throw new Error(e4.message);

        // Prévia em PDF (padrão IA News, 2 páginas): é ela que vai para o cliente, nunca a página do site.
        if ((salvo as { ok?: boolean } | null)?.ok) {
          try {
            (salvo as Record<string, unknown>).previa_pdf = await gravarPreviaPdf(db, producaoId);
          } catch (errPdf) {
            // A matéria já está salva: só o PDF falhou. Fica marcado e a rodada seguinte gera de novo.
            const m = errPdf instanceof Error ? errPdf.message : String(errPdf);
            await db.from("auto_producoes").update({ erro: m }).eq("id", producaoId);
            (salvo as Record<string, unknown>).erro_pdf = m;
          }
        }
        resultado.push(salvo);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await db.rpc("auto_producao_salvar", {
          p_producao: producaoId,
          p_conteudo: {},
          p_telas: [],
          p_fotos: [],
          p_capa: null,
          p_erro: msg,
        });
        resultado.push({ briefing: p.briefing_id, erro: msg });
      }
    }

    // Prévias sem PDF (o PDF falhou na rodada anterior, ou a prévia é do formato antigo): gera agora.
    const { data: semPdf } = await db
      .from("auto_producoes_painel")
      .select("id")
      .eq("status", "previa")
      .eq("briefing_status", "previa")
      .is("previa_pdf", null)
      .limit(2);
    for (const r of (semPdf ?? []) as { id: string }[]) {
      try {
        resultado.push({ producao: r.id, previa_pdf: await gravarPreviaPdf(db, r.id) });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await db.from("auto_producoes").update({ erro: msg }).eq("id", r.id);
        resultado.push({ producao: r.id, erro: msg });
      }
    }

    // Avisos automáticos pela API antiga da Meta (data marcada, publicado). A prévia não sai por aqui:
    // ela vai com o PDF anexado, por Aprovações (WhatsApp oficial). Nada sai antes da ativação oficial.
    const avisos: unknown[] = [];
    const { operacaoComercial } = await import("@/lib/agentes/fila.server");
    const op = await operacaoComercial(db);
    if (whatsappConfigurado() && op.modo !== "desligada") {
      const { data: fila } = await db
        .from("auto_fila")
        .select("id, destino, mensagem, negocio_id, pessoa_id")
        .eq("canal", "whatsapp")
        .eq("status", "pendente")
        .eq("automatico", true)
        .in("passo", ["data", "publicado"])
        .limit(10);
      for (const f of (fila ?? []) as {
        id: string;
        destino: string;
        mensagem: string;
        negocio_id: string;
        pessoa_id: string | null;
      }[]) {
        if (!op.permite(f.pessoa_id)) continue;
        try {
          await enviarWhatsApp(f.destino, f.mensagem);
          await db
            .from("auto_fila")
            .update({ status: "enviado", enviado_em: new Date().toISOString() })
            .eq("id", f.id);
          await db.rpc("auto_whatsapp_enviado", {
            p_negocio: f.negocio_id,
            p_pessoa: f.pessoa_id,
            p_texto: f.mensagem,
          });
          avisos.push({ id: f.id, ok: true });
        } catch (err) {
          // Fora da janela de 24 h o WhatsApp recusa texto livre: fica na fila para a Renata enviar
          await db
            .from("auto_fila")
            .update({
              automatico: false,
              motivo: `WhatsApp: ${err instanceof Error ? err.message.slice(0, 200) : "falhou"}`,
            })
            .eq("id", f.id);
          avisos.push({ id: f.id, ok: false });
        }
      }
    }
    return Response.json({ ok: true, producoes: resultado.length, resultado, avisos, site: SITE });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[producao] falhou", message);
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/public/hooks/producao")({
  server: {
    handlers: { GET: ({ request }) => handle(request), POST: ({ request }) => handle(request) },
  },
});
