/* Markdown → HTML no servidor. O navegador recebe o HTML pronto e não baixa o leitor de markdown.
   HTML cru do texto é descartado e o resultado passa pelo sanitizador (sem javascript: em links). */
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";

import { anchorOf } from "@/lib/article-text";

type HNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HNode[];
};

function textOf(n: HNode): string {
  if (n.type === "text") return n.value ?? "";
  return (n.children ?? []).map(textOf).join("");
}

const isImg = (n: HNode) => n.type === "element" && n.tagName === "img";
const isBlank = (n: HNode) => n.type === "text" && !(n.value ?? "").trim();

/** Fotos no meio do texto: um parágrafo só com imagem vira <figure> com legenda
 *  (o título da imagem, ou o texto alternativo). Duas ou três imagens no mesmo parágrafo
 *  viram uma galeria lado a lado. Só aceita endereços https. */
function figures(tree: HNode) {
  const walk = (n: HNode) => {
    const kids = n.children ?? [];
    for (let i = 0; i < kids.length; i++) {
      const p = kids[i]!;
      if (p.type !== "element" || p.tagName !== "p") continue;
      const content = (p.children ?? []).filter((c) => !isBlank(c));
      if (!content.length || content.length > 3 || !content.every(isImg)) continue;
      const imgs = content.filter((c) => /^https:\/\//i.test(String(c.properties?.src ?? "")));
      if (!imgs.length) continue;
      const legenda = String(imgs[0]!.properties?.title ?? imgs[0]!.properties?.alt ?? "").trim();
      for (const im of imgs) {
        const alt = String(im.properties?.alt ?? "");
        im.properties = { src: im.properties?.src, alt, loading: "lazy", decoding: "async" };
      }
      kids[i] = {
        type: "element",
        tagName: "figure",
        properties: { className: imgs.length > 1 ? ["art-fig", "art-gal"] : ["art-fig"] },
        children: [
          ...(imgs.length > 1
            ? [
                {
                  type: "element",
                  tagName: "div",
                  properties: { className: ["art-gal-in"] },
                  children: imgs,
                },
              ]
            : imgs),
          ...(legenda
            ? [
                {
                  type: "element",
                  tagName: "figcaption",
                  properties: {},
                  children: [{ type: "text", value: legenda }],
                },
              ]
            : []),
        ],
      };
    }
    kids.forEach(walk);
  };
  walk(tree);
}

/** Intertítulos h2 com id estável; links externos abrem em nova aba sem vazar a origem. */
function decorate() {
  return (tree: HNode) => {
    figures(tree);
    const walk = (n: HNode) => {
      if (n.type === "element" && n.tagName === "h2") {
        n.properties = { ...(n.properties ?? {}), id: anchorOf(textOf(n)) };
      }
      if (n.type === "element" && n.tagName === "a") {
        const href = String(n.properties?.href ?? "");
        if (/^https?:\/\//i.test(href) && !/^https?:\/\/(www\.)?ianewsbr\.com/i.test(href)) {
          n.properties = { ...(n.properties ?? {}), target: "_blank", rel: "noopener noreferrer" };
        }
      }
      (n.children ?? []).forEach(walk);
    };
    walk(tree);
  };
}

const schema = { ...defaultSchema, clobberPrefix: "" };

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeSanitize, schema)
  .use(decorate)
  .use(rehypeStringify);

export function mdToHtml(markdown: string | null | undefined): string {
  if (!markdown) return "";
  return String(processor.processSync(markdown));
}
