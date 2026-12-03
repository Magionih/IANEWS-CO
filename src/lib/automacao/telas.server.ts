// Somente servidor. Telas do carrossel da IA News (1080x1350, 4:5) no template oficial, o mesmo das
// prévias aprovadas (AlicIA, Venda e Cia): foto em tela cheia, wordmark IANEWS no topo, etiqueta branca
// de categoria, traço azul com o nome, título em Syne e textos em DM Sans. Satori + resvg, sem navegador.

import { logoIanewsDataUri } from "./logo-ianews";

const SITE = process.env.NEWSLETTER_SITE_URL?.trim() || "https://ianewsbr.com";
const W = 1080;
const H = 1350;
const X = 72; // margem lateral
const FUNDO = "#05080F";
const AZUL = "#3D8BFF";
const SUAVE = "rgba(255,255,255,0.62)";

/** As 3 telas do template oficial. A capa abre; o número e a frase são opcionais (2 ou 3 telas). */
export type Tela =
  | {
      tipo: "capa";
      etiqueta: string; // ex.: "IA no mercado imobiliário"
      assinatura: string; // ex.: "Amanda Normandia e Paula Maia · AlicIA"
      titulo: string;
      subtitulo: string | null;
      foto: string | null;
      credito: string | null;
    }
  | {
      tipo: "numero";
      etiqueta: string;
      titulo: string;
      valor: string; // ex.: "15 mil", "-80%"
      rotulo: string;
      foto: string | null;
      credito: string | null;
    }
  | {
      tipo: "frase";
      etiqueta: string;
      frase: string;
      assinatura: string; // ex.: "As fundadoras da AlicIA"
      foto: string | null;
      credito: string | null;
    };

export type Font = { name: string; data: ArrayBuffer; weight: 400 | 500 | 600 | 700 | 800; style: "normal" };
let fontsCache: Font[] | null = null;

/** Fontes da marca: Syne (títulos e números) e DM Sans (textos). */
export async function fonts(): Promise<Font[]> {
  if (fontsCache) return fontsCache;
  const load = async (file: string, name: string, weight: Font["weight"]): Promise<Font> => {
    // Localmente, lê do disco; em produção, busca no próprio site (public/fonts).
    try {
      const { readFile } = await import("node:fs/promises");
      const buf = await readFile(`${process.cwd()}/public/fonts/${file}`);
      return {
        name,
        data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
        weight,
        style: "normal",
      };
    } catch {
      /* sem arquivo local */
    }
    const res = await fetch(`${SITE}/fonts/${file}`);
    if (!res.ok) throw new Error(`Fonte ${file}: ${res.status}`);
    return { name, data: await res.arrayBuffer(), weight, style: "normal" };
  };
  fontsCache = await Promise.all([
    load("syne-700.woff", "Syne", 700),
    load("syne-800.woff", "Syne", 800),
    load("dm-sans-400.woff", "DM Sans", 400),
    load("dm-sans-500.woff", "DM Sans", 500),
    load("dm-sans-600.woff", "DM Sans", 600),
    load("dm-sans-700.woff", "DM Sans", 700),
    // Corte de 9 pt (o das prévias em PDF): mais largo, para textos pequenos
    load("dm-sans-9pt-400.woff", "DM Sans 9", 400),
    load("dm-sans-9pt-500.woff", "DM Sans 9", 500),
    load("dm-sans-9pt-700.woff", "DM Sans 9", 700),
  ]);
  return fontsCache;
}

// Árvore no formato que o satori aceita (objetos {type, props}), sem JSX para ficar fora do React.
export type Node = {
  type: string;
  props: Record<string, unknown> & { children?: Node | Node[] | string | null };
};
export const el = (
  type: string,
  props: Record<string, unknown>,
  ...children: (Node | string | null | false)[]
): Node => ({
  type,
  props: {
    ...props,
    children:
      children.filter(Boolean).length <= 1
        ? ((children.filter(Boolean)[0] as Node | string) ?? null)
        : (children.filter(Boolean) as Node[]),
  },
});
export const col = (style: Record<string, unknown>, ...children: (Node | string | null | false)[]) =>
  el("div", { style: { display: "flex", flexDirection: "column", ...style } }, ...children);
export const row = (style: Record<string, unknown>, ...children: (Node | string | null | false)[]) =>
  el("div", { style: { display: "flex", flexDirection: "row", ...style } }, ...children);
export const txt = (s: string, style: Record<string, unknown>) =>
  el("div", { style: { display: "flex", ...style } }, s);

/** Seta "→" desenhada (as fontes da marca não têm o glifo). */
export function seta(tam: number, cor: string): Node {
  return el(
    "svg",
    { width: tam, height: tam, viewBox: "0 0 24 24", fill: "none" },
    el("path", { d: "M4 12h15M13 6l6 6-6 6", stroke: cor, strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" }),
  );
}

const LARG = W - 2 * X;

function topo(etiqueta: string): Node {
  return row(
    { position: "absolute", left: X, right: X, top: 64, justifyContent: "space-between", alignItems: "center" },
    el("img", { src: logoIanewsDataUri(), width: 208, height: 52, style: { width: 208, height: 52 } }),
    etiqueta
      ? txt(etiqueta.toUpperCase(), {
          backgroundColor: "#FFFFFF",
          color: "#0B1120",
          fontFamily: "DM Sans",
          fontWeight: 700,
          fontSize: 17,
          letterSpacing: 3.4,
          padding: "11px 16px 10px 17px",
        })
      : null,
  );
}

function tracoComTexto(texto: string): Node {
  return row(
    { alignItems: "center", width: LARG },
    el("div", { style: { display: "flex", width: 48, height: 3, backgroundColor: AZUL, marginRight: 16 } }),
    txt(texto.toUpperCase(), {
      fontFamily: "DM Sans",
      fontWeight: 700,
      fontSize: 23,
      letterSpacing: 4.6,
      color: "#FFFFFF",
      width: LARG - 64,
    }),
  );
}

function rodape(credito: string | null, direita: "seta" | "perfil"): Node {
  return row(
    { width: LARG, justifyContent: "space-between", alignItems: "center", marginTop: 44 },
    txt(credito ?? "", { fontFamily: "DM Sans", fontWeight: 400, fontSize: 16, color: SUAVE, width: LARG - 200, lineHeight: 1.3 }),
    direita === "seta"
      ? seta(30, "#FFFFFF")
      : txt("@ianews.co", { fontFamily: "DM Sans", fontWeight: 700, fontSize: 21, color: "#FFFFFF" }),
  );
}

/** Foto em tela cheia + degradê escuro no rodapé (mais alto quando o texto é maior). */
function fundo(foto: string | null, inicio: number): Node[] {
  const camadas: Node[] = [];
  if (foto)
    camadas.push(
      el("img", { src: foto, width: W, height: H, style: { position: "absolute", left: 0, top: 0, width: W, height: H, objectFit: "cover" } }),
    );
  else
    camadas.push(
      el("div", {
        style: {
          display: "flex",
          position: "absolute",
          inset: 0,
          backgroundImage: "radial-gradient(circle at 75% 20%, #16306B 0%, #05080F 62%)",
        },
      }),
    );
  camadas.push(
    el("div", {
      style: {
        display: "flex",
        position: "absolute",
        inset: 0,
        backgroundImage: `linear-gradient(180deg, rgba(5,8,15,0.55) 0%, rgba(5,8,15,0) 16%, rgba(5,8,15,0) ${inicio}%, rgba(5,8,15,0.82) ${inicio + 18}%, rgba(5,8,15,0.97) ${inicio + 30}%, #05080F 100%)`,
      },
    }),
  );
  return camadas;
}

function tamTitulo(t: string, faixas: [number, number][], min: number): number {
  for (const [ate, tam] of faixas) if (t.length <= ate) return tam;
  return min;
}

function arvore(tela: Tela): Node {
  const base = { width: W, height: H, display: "flex", backgroundColor: FUNDO, color: "#FFFFFF", position: "relative" };
  const corpo = (...filhos: (Node | null)[]) =>
    col({ position: "absolute", left: X, right: X, bottom: 72, width: LARG }, ...filhos);

  if (tela.tipo === "capa") {
    const fs = tamTitulo(tela.titulo, [[48, 64], [72, 58], [96, 54]], 48);
    return el(
      "div",
      { style: base },
      ...fundo(tela.foto, 46),
      topo(tela.etiqueta),
      corpo(
        tela.assinatura ? tracoComTexto(tela.assinatura) : null,
        txt(tela.titulo, {
          fontFamily: "Syne",
          fontWeight: 700,
          fontSize: fs,
          lineHeight: 1.12,
          letterSpacing: -1.2,
          width: LARG,
          marginTop: tela.assinatura ? 28 : 0,
        }),
        tela.subtitulo
          ? txt(tela.subtitulo, {
              fontFamily: "DM Sans",
              fontWeight: 400,
              fontSize: 28,
              lineHeight: 1.34,
              color: "rgba(255,255,255,0.88)",
              width: LARG,
              marginTop: 30,
            })
          : null,
        rodape(tela.credito, "seta"),
      ),
    );
  }

  if (tela.tipo === "numero") {
    const fs = tamTitulo(tela.titulo, [[60, 52], [95, 48], [120, 44]], 40);
    const n = tela.valor.replace(/\s+/g, " ").trim();
    const fsNum = n.length <= 4 ? 150 : n.length <= 6 ? 138 : n.length <= 8 ? 112 : 90;
    return el(
      "div",
      { style: base },
      ...fundo(tela.foto, 34),
      topo(tela.etiqueta),
      corpo(
        txt(tela.titulo, { fontFamily: "Syne", fontWeight: 700, fontSize: fs, lineHeight: 1.12, letterSpacing: -1, width: LARG }),
        el("div", { style: { display: "flex", width: LARG, height: 1, backgroundColor: "rgba(255,255,255,0.2)", marginTop: 44 } }),
        row(
          { width: LARG, alignItems: "center", marginTop: 34 },
          txt(n, {
            fontFamily: "Syne",
            fontWeight: 800,
            fontSize: fsNum,
            lineHeight: 1,
            letterSpacing: -3,
            color: AZUL,
            whiteSpace: "nowrap",
            flexShrink: 0,
          }),
          el(
            "div",
            { style: { display: "flex", flex: 1, marginLeft: 32 } },
            txt(tela.rotulo, {
              fontFamily: "DM Sans",
              fontWeight: 400,
              fontSize: 29,
              lineHeight: 1.35,
              color: "rgba(255,255,255,0.9)",
            }),
          ),
        ),
        rodape(tela.credito, "perfil"),
      ),
    );
  }

  const fs = tamTitulo(tela.frase, [[70, 54], [120, 50], [160, 44]], 40);
  return el(
    "div",
    { style: base },
    ...fundo(tela.foto, 36),
    topo(tela.etiqueta),
    corpo(
      txt("\u201C", { fontFamily: "Syne", fontWeight: 800, fontSize: 112, lineHeight: 0.62, color: AZUL, height: 44 }),
      txt(tela.frase, { fontFamily: "Syne", fontWeight: 700, fontSize: fs, lineHeight: 1.1, letterSpacing: -1, width: LARG, marginTop: 56 }),
      el("div", { style: { display: "flex", marginTop: 46 } }, tracoComTexto(tela.assinatura)),
      rodape(tela.credito, "perfil"),
    ),
  );
}

/** Monta as telas do template oficial a partir do texto da redação: capa + número e/ou frase.
 *  Cada tela usa uma foto diferente quando houver (a capa sempre a primeira). */
export function telasDoCarrossel(
  c: {
    etiqueta: string;
    assinatura: string;
    capa_titulo: string;
    capa_subtitulo: string;
    numero: { titulo: string; valor: string; rotulo: string } | null;
    frase: { frase: string; assinatura: string } | null;
  },
  fotos: string[],
  credito: { capa: string | null; numero: string | null; frase: string | null },
): Tela[] {
  const foto = (i: number) => fotos[i] ?? fotos[fotos.length - 1] ?? null;
  const telas: Tela[] = [
    {
      tipo: "capa",
      etiqueta: c.etiqueta,
      assinatura: c.assinatura,
      titulo: c.capa_titulo,
      subtitulo: c.capa_subtitulo || null,
      foto: foto(0),
      credito: credito.capa,
    },
  ];
  if (c.numero)
    telas.push({
      tipo: "numero",
      etiqueta: c.etiqueta,
      titulo: c.numero.titulo,
      valor: c.numero.valor,
      rotulo: c.numero.rotulo,
      foto: foto(1),
      credito: credito.numero,
    });
  if (c.frase)
    telas.push({
      tipo: "frase",
      etiqueta: c.etiqueta,
      frase: c.frase.frase,
      assinatura: c.frase.assinatura || c.assinatura,
      foto: foto(telas.length),
      credito: credito.frase,
    });
  return telas;
}

/** Troca símbolos que as fontes da marca não têm (saíam como quadrado na tela). */
function semSimbolosFaltando<T>(v: T): T {
  if (typeof v === "string") return v.replace(/\s*[→⟶➜➔]\s*/g, " › ").replace(/[←⟵]/g, "‹") as T;
  if (Array.isArray(v)) return v.map(semSimbolosFaltando) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "foto" ? x : semSimbolosFaltando(x)])) as T;
  return v;
}

/** Foto pronta para a tela: recorte 4:5 pelo ponto de interesse (rosto), mais cor e brilho, como nas telas oficiais. */
export async function fotoDaTela(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Foto ${res.status}: ${url}`);
  return fotoDaTelaBytes(Buffer.from(await res.arrayBuffer()));
}

export async function fotoDaTelaBytes(bytes: Buffer): Promise<string> {
  const { default: sharp } = await import("sharp");
  const img = sharp(bytes).rotate();
  const meta = await img.metadata();
  const larga = (meta.width ?? 1) / (meta.height ?? 1) > 1.05;
  // Retrato: tela cheia, com folga no topo para a cabeça. Paisagem: foto no alto (rosto menor, com
  // respiro), e o rodapé escuro do template cobre a emenda.
  const hFoto = larga ? 1000 : H;
  const foto = await img
    .resize(W, hFoto, { fit: "cover", position: larga ? sharp.strategy.attention : "north" })
    .modulate({ brightness: 1.05, saturation: 1.12 })
    .linear(1.06, -4)
    .sharpen({ sigma: 0.8 })
    .toBuffer();
  const jpg = await sharp({ create: { width: W, height: H, channels: 3, background: FUNDO } })
    .composite([{ input: foto, top: 0, left: 0 }])
    .jpeg({ quality: 90 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}

export async function renderTelaPng(tela: Tela): Promise<Buffer> {
  tela = semSimbolosFaltando(tela);
  if (tela.foto && !tela.foto.startsWith("data:")) tela = { ...tela, foto: await fotoDaTela(tela.foto) };
  const [{ default: satori }, { Resvg }] = await Promise.all([import("satori"), import("@resvg/resvg-js")]);
  const svg = await satori(arvore(tela) as never, { width: W, height: H, fonts: (await fonts()) as never });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().asPng();
  return Buffer.from(png);
}

/** Garante uma imagem JPEG (o satori não lê AVIF/WebP/HEIC): baixa, converte com sharp e devolve os bytes. */
export async function imagemComoJpeg(url: string, maxLado = 1600): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Imagem ${res.status}: ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const { default: sharp } = await import("sharp");
  return sharp(buf)
    .rotate()
    .resize({ width: maxLado, height: maxLado, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 86 })
    .toBuffer();
}

/** Publica a versão JPEG de uma foto no bucket de produções e devolve a URL pública. */
export async function fotoPublicaJpeg(db: any, url: string, dest: string): Promise<string> {
  const jpg = await imagemComoJpeg(url);
  const { error } = await db.storage
    .from("producoes")
    .upload(dest, jpg, { contentType: "image/jpeg", upsert: true });
  if (error) throw new Error(`Foto: ${error.message}`);
  return db.storage.from("producoes").getPublicUrl(dest).data.publicUrl as string;
}
