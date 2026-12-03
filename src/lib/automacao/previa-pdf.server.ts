// Somente servidor. PDF de prévia do destaque, no padrão que a IA News envia aos clientes:
// sempre 2 páginas A4 — 1) a matéria como sai no portal; 2) o post no Instagram (telas, legenda e o
// pedido de OK). Sem "Por que importa" e sem capa escura (regras do Henrique). As páginas são
// desenhadas com satori (mesmas fontes das telas) e montadas em PDF com pdf-lib.

import { col, el, fonts, row, txt, type Node } from "./telas.server";

const W = 1190; // 2x A4 (595 pt)
const H = 1684; // 2x A4 (842 pt)
const M = 64;
const INK = "#0E1226";
const MUTED = "#5D6377";
const BLUE = "#1B6DFF";
const NAVY = "#070B18";
const LINHA = "#E4E6EC";

const CATEGORIAS: Record<string, string> = {
  brasil: "Brasil",
  startup: "Startups",
  mercado: "Mercado",
  ferramentas: "Ferramentas",
  generativa: "IA Generativa",
  global: "Global",
  pesquisa: "Pesquisa",
  regulacao: "Regulação",
  bigtech: "Big Tech",
};

export type DadosPrevia = {
  titulo: string;
  dek: string;
  body_markdown: string;
  category: string | null;
  legenda: string;
  slug: string | null;
  telas: string[];
  foto: string | null;
  legendaFoto: string | null;
  collabs: string[];
  nome: string;
  /** WhatsApp da IA News para o botão "Responder por aqui" (E.164). */
  whatsapp: string | null;
};

type Bloco = { tipo: "h2" | "p" | "li"; texto: string };

/** Markdown da matéria → blocos simples, sem a seção "Por que importa" e sem marcação. */
export function blocosDaMateria(md: string): Bloco[] {
  const limpo = (s: string) =>
    s
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/(^|\s)\*([^*]+)\*/g, "$1$2")
      .replace(/`([^`]+)`/g, "$1")
      .trim();
  const out: Bloco[] = [];
  let pulando = false;
  let paragrafo: string[] = [];
  const fecha = () => {
    if (paragrafo.length) out.push({ tipo: "p", texto: limpo(paragrafo.join(" ")) });
    paragrafo = [];
  };
  for (const linha of (md ?? "").split(/\r?\n/)) {
    const l = linha.trim();
    const h = l.match(/^#{1,4}\s+(.*)$/);
    if (h) {
      fecha();
      pulando = /^por que importa/i.test(h[1].trim());
      if (!pulando) out.push({ tipo: "h2", texto: limpo(h[1]) });
      continue;
    }
    if (pulando) continue;
    if (!l) {
      fecha();
      continue;
    }
    const li = l.match(/^[-*•]\s+(.*)$/) ?? l.match(/^\d+[.)]\s+(.*)$/);
    if (li) {
      fecha();
      out.push({ tipo: "li", texto: limpo(li[1]) });
      continue;
    }
    if (/^>\s?/.test(l)) {
      paragrafo.push(l.replace(/^>\s?/, ""));
      continue;
    }
    paragrafo.push(l);
  }
  fecha();
  return out.filter((b) => b.texto);
}

/** Corta o corpo para caber numa página (a prévia tem sempre 2 páginas). */
function caber(blocos: Bloco[], limite: number): Bloco[] {
  const out: Bloco[] = [];
  let total = 0;
  for (const b of blocos) {
    const peso = b.tipo === "h2" ? b.texto.length + 120 : b.texto.length + 40;
    if (total + peso > limite) {
      if (b.tipo !== "h2" && limite - total > 200) {
        const corte = b.texto.slice(0, limite - total - 40);
        out.push({ ...b, texto: `${corte.slice(0, corte.lastIndexOf(" "))}…` });
      }
      break;
    }
    out.push(b);
    total += peso;
  }
  while (out.length && out[out.length - 1].tipo === "h2") out.pop();
  return out;
}

const LARG = W - 2 * M;
/** Texto que quebra linha dentro da largura útil da página. */
const bloco = (s: string, style: Record<string, unknown>, largura = LARG) => txt(s, { width: largura, ...style });

function cabecalho(titulo: string, direita: string): Node {
  return col(
    { width: LARG },
    row(
      { justifyContent: "space-between", alignItems: "flex-end", width: LARG },
      txt(titulo, { fontFamily: "Inter Tight", fontWeight: 700, fontSize: 34, color: INK, width: 420 }),
      txt(direita, { fontFamily: "Inter Tight", fontWeight: 500, fontSize: 16, color: MUTED, width: W - 2 * M - 440, justifyContent: "flex-end", textAlign: "right" }),
    ),
    el("div", { style: { display: "flex", height: 4, backgroundColor: INK, marginTop: 14, width: LARG } }),
  );
}

function paginaMateria(d: DadosPrevia, blocos: Bloco[]): Node {
  const tamTitulo = d.titulo.length > 110 ? 36 : d.titulo.length > 75 ? 40 : 46;
  const chars = blocos.reduce((n, b) => n + b.texto.length, 0);
  const corpo = chars > 2600 ? 16 : 17.5;
  const leitura = Math.max(2, Math.round(blocos.reduce((n, b) => n + b.texto.split(/\s+/).length, 0) / 200));
  return col(
    { width: LARG, height: H - 2 * M, backgroundColor: "#FFFFFF", padding: M, fontFamily: "Inter Tight", color: INK },
    cabecalho("A matéria no portal", d.slug ? `ianewsbr.com/materia/${d.slug}` : "ianewsbr.com"),
    txt((CATEGORIAS[d.category ?? ""] ?? d.category ?? "Brasil").toUpperCase(), {
      fontWeight: 700,
      fontSize: 15,
      letterSpacing: 2.5,
      color: BLUE,
      marginTop: 30,
    }),
    bloco(d.titulo, { fontWeight: 700, fontSize: tamTitulo, lineHeight: 1.12, marginTop: 10, color: INK }),
    d.dek ? bloco(d.dek, { fontWeight: 500, fontSize: 21, lineHeight: 1.4, marginTop: 14, color: "#2B3044" }) : null,
    d.foto
      ? el("img", {
          src: d.foto,
          style: { width: W - 2 * M, height: 430, objectFit: "cover", borderRadius: 10, marginTop: 22 },
        })
      : null,
    d.foto && d.legendaFoto
      ? bloco(d.legendaFoto, { fontWeight: 500, fontSize: 13.5, color: MUTED, marginTop: 8 })
      : null,
    txt(`Redação IA News · ${leitura} min de leitura`, { fontWeight: 500, fontSize: 13.5, color: MUTED, marginTop: d.foto ? 4 : 16 }),
    col(
      { marginTop: 18, width: LARG },
      ...blocos.map((b) =>
        b.tipo === "h2"
          ? bloco(b.texto, { fontWeight: 700, fontSize: corpo + 5, marginTop: 14, marginBottom: 4, color: INK })
          : b.tipo === "li"
            ? row(
                { marginTop: 4, width: LARG },
                txt("•", { fontSize: corpo, color: BLUE, width: 22, lineHeight: 1.55 }),
                bloco(b.texto, { fontWeight: 500, fontSize: corpo, lineHeight: 1.55, color: "#23283A" }, LARG - 22),
              )
            : bloco(b.texto, { fontWeight: 500, fontSize: corpo, lineHeight: 1.55, marginTop: 8, color: "#23283A" }),
      ),
    ),
  );
}

const CTA_ALTURA = 150;

function paginaPost(d: DadosPrevia): Node {
  const telas = d.telas.slice(0, 5);
  const linha1 = telas.slice(0, 4);
  const sobra = telas.slice(4);
  const gap = 16;
  const larg = Math.floor((LARG - gap * 3) / 4); // 4 telas por linha
  const alt = Math.round(larg * 1.25);
  const collabs = [...d.collabs.map((c) => `@${c.replace(/^@/, "")}`), "@ianews.co"];
  const corte = d.legenda.slice(0, 1300);
  const legenda = d.legenda.length > 1300 ? `${corte.slice(0, corte.lastIndexOf(" "))}…` : d.legenda;
  const largLegenda = sobra.length ? LARG - (larg + gap) * sobra.length : LARG;
  const tela = (src: string) =>
    el("img", { src, style: { width: larg, height: alt, objectFit: "cover", borderRadius: 10 } });
  return col(
    { width: LARG, height: H - 2 * M, backgroundColor: "#FFFFFF", padding: M, fontFamily: "Inter Tight", color: INK },
    cabecalho(
      "O post no Instagram",
      `Carrossel de ${telas.length} telas, em collab com ${collabs.slice(0, -1).join(", ")}${collabs.length > 1 ? " e " : ""}${collabs[collabs.length - 1]}`,
    ),
    row({ marginTop: 28, width: LARG, gap }, ...linha1.map(tela)),
    row(
      { marginTop: gap, width: LARG, gap, alignItems: "flex-start" },
      ...sobra.map(tela),
      col(
        {
          width: largLegenda - 55,
          border: `1.5px solid ${LINHA}`,
          borderRadius: 14,
          padding: 26,
          minHeight: sobra.length ? alt : 0,
          maxHeight: H - 2 * M - 120 - alt - CTA_ALTURA - 60,
          overflow: "hidden",
        },
        txt("LEGENDA", { fontWeight: 700, fontSize: 14, letterSpacing: 2.5, color: BLUE }),
        ...legenda
          .split(/\n{1,}/)
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p, i) =>
            bloco(
              p.replace(/^\*(.*)\*$/, "$1"),
              { fontWeight: i === 0 ? 700 : 500, fontSize: i === 0 ? 18 : 16, lineHeight: 1.5, marginTop: 10, color: INK },
              largLegenda - 56,
            ),
          ),
      ),
    ),
    el("div", { style: { display: "flex", flexGrow: 1 } }),
    row(
      {
        width: LARG - 72,
        height: CTA_ALTURA,
        backgroundColor: NAVY,
        borderRadius: 16,
        padding: "0 36px",
        alignItems: "center",
        justifyContent: "space-between",
      },
      col(
        { width: 680 },
        txt("Está tudo certo?", { fontWeight: 700, fontSize: 30, color: "#FFFFFF" }),
        bloco("Responda com OK ou mande os ajustes. A redação ajusta e a matéria segue para publicação.", {
          fontWeight: 500,
          fontSize: 17,
          lineHeight: 1.45,
          color: "#B9BFCF",
          marginTop: 8,
        }, 680),
      ),
      txt("Responder por aqui", {
        fontWeight: 700,
        fontSize: 18,
        color: "#FFFFFF",
        backgroundColor: BLUE,
        borderRadius: 999,
        padding: "16px 30px",
      }),
    ),
  );
}

async function paginaJpeg(no: Node): Promise<Buffer> {
  const [{ default: satori }, { Resvg }, { default: sharp }] = await Promise.all([
    import("satori"),
    import("@resvg/resvg-js"),
    import("sharp"),
  ]);
  const svg = await satori(no as never, { width: W, height: H, fonts: (await fonts()) as never });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().asPng();
  return sharp(Buffer.from(png)).jpeg({ quality: 88 }).toBuffer();
}

/** Gera o PDF de 2 páginas da prévia. */
export async function gerarPreviaPdf(d: DadosPrevia): Promise<Buffer> {
  const { PDFDocument, PDFName, PDFString } = await import("pdf-lib");
  const blocos = caber(blocosDaMateria(d.body_markdown), d.foto ? 3300 : 4300);
  const [p1, p2] = await Promise.all([paginaJpeg(paginaMateria(d, blocos)), paginaJpeg(paginaPost(d))]);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Prévia IA News · ${d.nome}`);
  pdf.setAuthor("IA News");
  pdf.setCreator("IA News");
  const [larg, alt] = [595.28, 841.89];
  for (const jpg of [p1, p2]) {
    const img = await pdf.embedJpg(jpg);
    const page = pdf.addPage([larg, alt]);
    page.drawImage(img, { x: 0, y: 0, width: larg, height: alt });
  }
  // Botão "Responder por aqui" abre a conversa com a IA News
  const numero = (d.whatsapp ?? "").replace(/\D/g, "");
  if (numero) {
    const k = larg / W;
    const rect = [larg - (M + 280) * k, M * k, larg - M * k, (M + CTA_ALTURA) * k];
    const link = pdf.context.register(
      pdf.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: rect,
        Border: [0, 0, 0],
        A: { Type: "Action", S: "URI", URI: PDFString.of(`https://wa.me/${numero}`) },
      }),
    );
    pdf.getPage(1).node.set(PDFName.of("Annots"), pdf.context.obj([link]));
  }
  return Buffer.from(await pdf.save());
}
