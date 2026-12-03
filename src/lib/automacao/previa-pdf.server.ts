// Somente servidor. PDF de prévia do destaque, idêntico ao padrão que a IA News envia aos clientes
// (referências: prévias da AlicIA e da Venda e Cia, 02-03/12): sempre 2 páginas A4 —
// 1) a matéria como sai no portal; 2) o post no Instagram (telas, legenda e o pedido de OK).
// Syne nos títulos, DM Sans no texto, negrito nos nomes e números, sem "Por que importa" e sem capa
// escura. As páginas são desenhadas com satori e montadas em PDF com pdf-lib.

import { col, el, fonts, row, txt, type Node } from "./telas.server";

const W = 1190; // 2x A4 (595 pt)
const H = 1684; // 2x A4 (842 pt)
const MX = 55; // margem lateral
const MT = 100; // margem do topo
const INK = "#0E1226";
const TEXTO = "#121829";
const MUTED = "#5D6377";
const BLUE = "#1B6DFF";
const BOTAO = "#1B6DFE"; // azul do botão (cor única: localiza o botão no desenho para o link do PDF)
const NAVY = "#070B18";
const LINHA = "#E3E6EC";
const LARG = W - 2 * MX;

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
  /** Linha de fontes no fim da matéria. */
  fontes?: string | null;
  /** WhatsApp da IA News para o botão "Responder por aqui" (E.164). */
  whatsapp: string | null;
};

type Bloco = { tipo: "h2" | "p" | "li"; texto: string };

/** Markdown da matéria → blocos (mantém **negrito**), sem a seção "Por que importa". */
export function blocosDaMateria(md: string): Bloco[] {
  const limpo = (s: string) =>
    s
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, "$1$2")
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
      if (!pulando) out.push({ tipo: "h2", texto: limpo(h[1]).replace(/\*\*/g, "") });
      continue;
    }
    if (pulando) continue;
    if (!l) {
      fecha();
      continue;
    }
    // A linha de fonte que a redação põe no fim vira a linha "Fontes" do rodapé
    if (/^\*?_?fontes?:/i.test(l.replace(/^\*+/, ""))) continue;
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

/** Corta o corpo para caber na página 1 (a prévia tem sempre 2 páginas). */
function caber(blocos: Bloco[], limite: number): Bloco[] {
  const out: Bloco[] = [];
  let total = 0;
  for (const b of blocos) {
    const n = b.texto.replace(/\*\*/g, "").length;
    const peso = b.tipo === "h2" ? 260 : b.tipo === "li" ? n + 150 : n + 90;
    if (total + peso > limite) {
      if (b.tipo !== "h2" && limite - total > 260) {
        const corte = b.texto.slice(0, limite - total - 90);
        const fim = corte.slice(0, corte.lastIndexOf(" ")).replace(/\*\*[^*]*$/, "");
        out.push({ ...b, texto: `${fim}…` });
      }
      break;
    }
    out.push(b);
    total += peso;
  }
  while (out.length && out[out.length - 1].tipo === "h2") out.pop();
  return out;
}

/** Texto corrido com **negrito**: cada palavra vira uma caixa e as linhas quebram na largura. */
function rico(texto: string, estilo: Record<string, unknown>, largura: number, negrito: Record<string, unknown> = {}): Node {
  const palavras: { p: string; b: boolean }[] = [];
  texto.split(/(\*\*[^*]+\*\*)/).forEach((parte) => {
    if (!parte) return;
    const b = /^\*\*[^*]+\*\*$/.test(parte);
    const limpa = b ? parte.slice(2, -2) : parte;
    // Mantém pontuação colada à palavra anterior quando o negrito acaba antes dela
    const toks = limpa.split(/\s+/).filter(Boolean);
    if (!toks.length) return;
    if (!b && /^[.,;:!?)]/.test(limpa) && palavras.length) {
      palavras[palavras.length - 1].p += toks.shift();
    }
    toks.forEach((t) => palavras.push({ p: t, b }));
  });
  return row(
    { flexWrap: "wrap", width: largura, ...estilo },
    ...palavras.map((w, i) =>
      el(
        "div",
        { style: { display: "flex", ...(w.b ? { fontWeight: 700, color: INK, ...negrito } : {}) } },
        i < palavras.length - 1 ? `${w.p} ` : w.p,
      ),
    ),
  );
}

function cabecalho(titulo: string, direita: string, tamTitulo: number, LARG = W - 2 * MX): Node {
  return col(
    { width: LARG },
    row(
      { justifyContent: "space-between", alignItems: "flex-end", width: LARG },
      txt(titulo, { fontFamily: "Syne", fontWeight: 700, fontSize: tamTitulo, color: INK, letterSpacing: -0.3, width: 440 }),
      row(
        { width: LARG - 470, justifyContent: "flex-end" },
        rico(direita, { fontFamily: "DM Sans 9", fontWeight: 400, fontSize: 14.5, lineHeight: 1.4, color: MUTED, justifyContent: "flex-end" }, LARG - 470, { color: "#2B3044" }),
      ),
    ),
    el("div", { style: { display: "flex", height: 3, backgroundColor: INK, marginTop: 14, width: LARG } }),
  );
}

/** Foto da matéria no formato do portal: a foto inteira no centro, com o fundo desfocado. */
async function fotoDoPortal(url: string, w: number, h: number): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Foto ${res.status}: ${url}`);
  const { default: sharp } = await import("sharp");
  const bytes = await sharp(Buffer.from(await res.arrayBuffer())).rotate().toBuffer();
  const fundo = await sharp(bytes).resize(w, h, { fit: "cover" }).blur(40).modulate({ brightness: 0.55 }).toBuffer();
  const frente = await sharp(bytes).resize(w, h, { fit: "inside" }).toBuffer();
  const m = await sharp(frente).metadata();
  const jpg = await sharp(fundo)
    .composite([{ input: frente, left: Math.round((w - (m.width ?? w)) / 2), top: Math.round((h - (m.height ?? h)) / 2) }])
    .jpeg({ quality: 88 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}

const ALT_FOTO = 313;

function paginaMateria(d: DadosPrevia, blocos: Bloco[], foto: string | null): Node {
  const tamTitulo = d.titulo.length > 130 ? 27 : 30;
  const palavras = blocos.reduce((n, b) => n + b.texto.split(/\s+/).length, 0);
  const leitura = Math.max(2, Math.round(palavras / 170));
  const corpo = { fontFamily: "DM Sans 9", fontWeight: 400, fontSize: 14.5, lineHeight: 1.6, color: TEXTO };
  return col(
    { width: W, height: H, backgroundColor: "#FFFFFF", padding: `${MT}px ${MX}px 40px ${MX}px`, color: INK },
    cabecalho("A matéria no portal", d.slug ? `ianewsbr.com/materia/${d.slug}` : "ianewsbr.com", 27),
    txt((CATEGORIAS[d.category ?? ""] ?? d.category ?? "Brasil").toUpperCase(), {
      fontFamily: "DM Sans 9",
      fontWeight: 700,
      fontSize: 11.5,
      letterSpacing: 3,
      color: BLUE,
      marginTop: 24,
    }),
    txt(d.titulo, { fontFamily: "Syne", fontWeight: 700, fontSize: tamTitulo, lineHeight: 1.22, letterSpacing: -0.4, marginTop: 8, color: INK, width: LARG }),
    d.dek ? txt(d.dek, { fontFamily: "DM Sans 9", fontWeight: 400, fontSize: 16.5, lineHeight: 1.48, marginTop: 12, color: "#2B3044", width: LARG }) : null,
    foto
      ? el("img", { src: foto, width: LARG, height: ALT_FOTO, style: { width: LARG, height: ALT_FOTO, borderRadius: 13, marginTop: 22 } })
      : null,
    foto && d.legendaFoto
      ? txt(d.legendaFoto, { fontFamily: "DM Sans 9", fontWeight: 400, fontSize: 11.5, color: MUTED, marginTop: 8, width: LARG })
      : null,
    txt(`Redação IA News · ${leitura} min de leitura`, { fontFamily: "DM Sans 9", fontWeight: 400, fontSize: 12.5, color: MUTED, marginTop: foto ? 12 : 18 }),
    el("div", { style: { display: "flex", height: 1.5, backgroundColor: LINHA, marginTop: 12, width: LARG } }),
    col(
      { marginTop: 14, width: LARG },
      ...blocos.map((b) =>
        b.tipo === "h2"
          ? txt(b.texto, { fontFamily: "Syne", fontWeight: 700, fontSize: 18, color: INK, marginTop: 16, marginBottom: 2, width: LARG })
          : b.tipo === "li"
            ? row(
                { marginTop: 9, width: LARG },
                txt("•", { ...corpo, color: INK, width: 22, paddingLeft: 4 }),
                rico(b.texto, corpo, LARG - 22),
              )
            : rico(b.texto, { ...corpo, marginTop: 10 }, LARG),
      ),
    ),
    d.fontes ? txt(d.fontes, { fontFamily: "DM Sans 9", fontWeight: 400, fontSize: 11.5, lineHeight: 1.45, color: MUTED, marginTop: 10, width: LARG }) : null,
  );
}

/** 💬 desenhado (a fonte não tem emoji). */
const BALAO = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><path fill="#66757F" d="M18 3C8.6 3 1 9.3 1 17c0 4 2 7.6 5.3 10.1L5 33l7.1-3.5c1.9.5 3.8.8 5.9.8 9.4 0 17-6.3 17-14S27.4 3 18 3z"/><path fill="#fff" d="M18 5.5c-8.3 0-14.5 5.3-14.5 11.5 0 3.5 1.9 6.6 5 8.7l-.9 4 4.9-2.4c1.7.5 3.5.8 5.5.8 8.3 0 14.5-5.3 14.5-11.5S26.3 5.5 18 5.5z"/></svg>',
).toString("base64")}`;

const MX2 = 67; // a página do post tem margem um pouco maior
const LARG2 = W - 2 * MX2;

function paginaPost(d: DadosPrevia): Node {
  const LARG = LARG2;
  const telas = d.telas.slice(0, 3);
  const gap = 14;
  const larg = telas.length >= 3 ? Math.floor((LARG - gap * 2) / 3) : 416;
  const alt = Math.round(larg * 1.25);
  const collabs = [...d.collabs.map((c) => `**@${c.replace(/^@/, "")}**`), "**@ianews.co**"];
  const quem = collabs.length > 1 ? `${collabs.slice(0, -1).join(", ")} e ${collabs[collabs.length - 1]}` : collabs[0];
  const larguraCard = LARG - 66 - 3;
  const paragrafos = d.legenda
    .replace(/\p{Extended_Pictographic}(?<!💬)️?/gu, "")
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  // Corta a legenda para caber na página, sem perder a pergunta e as hashtags do fim
  let soma = 0;
  const visiveis = paragrafos.filter((p, i) => {
    soma += p.length + 60;
    return soma < 1250 || i >= paragrafos.length - 3;
  });
  return col(
    { width: W, height: H, backgroundColor: "#FFFFFF", padding: `${MT}px ${MX2}px 40px ${MX2}px`, color: INK },
    cabecalho("O post no Instagram", `Carrossel de ${telas.length} ${telas.length === 1 ? "tela" : "telas"}, em collab com ${quem}`, 30, LARG2),
    row(
      { marginTop: 30, width: LARG, justifyContent: "center", gap },
      ...telas.map((src) =>
        el("img", {
          src,
          width: larg,
          height: alt,
          style: { width: larg, height: alt, borderRadius: 10, boxShadow: "0 8px 22px rgba(14,18,38,0.20)" },
        }),
      ),
    ),
    col(
      { width: larguraCard, border: `1.5px solid ${LINHA}`, borderRadius: 16, padding: "30px 33px 30px 33px", marginTop: 22 },
      txt("LEGENDA", { fontFamily: "DM Sans 9", fontWeight: 700, fontSize: 14.5, letterSpacing: 4, color: BLUE }),
      ...visiveis.map((p, i) => {
        const limpo = p.replace(/^\*+(.*?)\*+$/, "$1").replace(/\*\*/g, "");
        if (i === 0)
          return txt(limpo, { fontFamily: "DM Sans 9", fontWeight: 700, fontSize: 20, lineHeight: 1.45, color: INK, marginTop: 20, width: larguraCard });
        const estilo = { fontFamily: "DM Sans 9", fontWeight: 400, fontSize: 18.5, lineHeight: 1.5, color: TEXTO, marginTop: 12, width: larguraCard };
        if (/^#/.test(limpo)) return txt(limpo, { ...estilo, color: BLUE });
        if (limpo.startsWith("💬"))
          return row(
            { ...estilo, alignItems: "center" },
            el("img", { src: BALAO, width: 22, height: 22, style: { width: 22, height: 22, marginRight: 6 } }),
            txt(limpo.replace(/^💬\s*/, ""), { width: larguraCard - 30 }),
          );
        return txt(limpo, estilo);
      }),
    ),
    row(
      {
        width: LARG - 60,
        backgroundColor: NAVY,
        borderRadius: 16,
        padding: "30px 30px 30px 30px",
        alignItems: "center",
        justifyContent: "space-between",
        marginTop: 27,
      },
      col(
        { width: 760 },
        txt("Está tudo certo?", { fontFamily: "Syne", fontWeight: 700, fontSize: 22, color: "#FFFFFF" }),
        txt("Responda com OK ou mande os ajustes. A redação ajusta e a matéria segue para publicação.", {
          fontFamily: "DM Sans 9",
          fontWeight: 400,
          fontSize: 15.5,
          lineHeight: 1.45,
          color: "#B9BFCF",
          marginTop: 8,
          width: 760,
        }),
      ),
      txt("Responder por aqui", {
        fontFamily: "DM Sans 9",
        fontWeight: 700,
        fontSize: 17,
        color: "#FFFFFF",
        backgroundColor: BOTAO,
        borderRadius: 999,
        padding: "13px 24px",
      }),
    ),
  );
}

async function desenhar(no: Node): Promise<{ jpg: Buffer; svg: string }> {
  const [{ default: satori }, { Resvg }, { default: sharp }] = await Promise.all([
    import("satori"),
    import("@resvg/resvg-js"),
    import("sharp"),
  ]);
  const svg = await satori(no as never, { width: W, height: H, fonts: (await fonts()) as never });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().asPng();
  return { jpg: await sharp(Buffer.from(png)).jpeg({ quality: 90 }).toBuffer(), svg };
}

/** Posição do botão no desenho (para o link clicável do PDF): o satori grava x, y, width e height. */
function caixaDoBotao(svg: string): { x: number; y: number; w: number; h: number } | null {
  const tag = svg.match(new RegExp(`<(?:rect|path)[^>]*fill="${BOTAO}"[^>]*>`, "i"))?.[0];
  if (!tag) return null;
  const n = (k: string) => Number(tag.match(new RegExp(`\\s${k}="(-?[\\d.]+)"`))?.[1]);
  const [x, y, w, h] = [n("x"), n("y"), n("width"), n("height")];
  return [x, y, w, h].every(Number.isFinite) ? { x, y, w, h } : null;
}

/** Gera o PDF de 2 páginas da prévia. */
export async function gerarPreviaPdf(d: DadosPrevia): Promise<Buffer> {
  const { PDFDocument, PDFName, PDFString } = await import("pdf-lib");
  const foto = d.foto ? await fotoDoPortal(d.foto, LARG, ALT_FOTO).catch(() => null) : null;
  const blocos = caber(blocosDaMateria(d.body_markdown), foto ? 4700 : 6400);
  const [p1, p2] = await Promise.all([desenhar(paginaMateria(d, blocos, foto)), desenhar(paginaPost(d))]);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Prévia IA News · ${d.nome}`);
  pdf.setAuthor("IA News");
  pdf.setCreator("IA News");
  const [larg, alt] = [595.28, 841.89];
  for (const p of [p1, p2]) {
    const img = await pdf.embedJpg(p.jpg);
    const page = pdf.addPage([larg, alt]);
    page.drawImage(img, { x: 0, y: 0, width: larg, height: alt });
  }
  // Botão "Responder por aqui" abre a conversa com a IA News
  const numero = (d.whatsapp ?? "").replace(/\D/g, "");
  const b = caixaDoBotao(p2.svg);
  if (numero && b) {
    const k = larg / W;
    const rect = [b.x * k, alt - (b.y + b.h) * k, (b.x + b.w) * k, alt - b.y * k];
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
