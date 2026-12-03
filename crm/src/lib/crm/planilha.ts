/* Leitura das listas de prospecção que o Henrique sobe (CSV ou Excel): reconhece as colunas pelo nome,
   em português ou inglês, e devolve linhas no formato que o banco importa (crm_importar_leads).
   Função pura, sem rede: roda no navegador e nos testes. */

export type CampoLead = "nome" | "empresa" | "instagram" | "whatsapp" | "email" | "site" | "seguidores" | "cargo" | "gancho";

export type LinhaLead = Partial<Record<CampoLead, string>> & { _linha: number };

export const CAMPOS: { campo: CampoLead; rotulo: string; sinonimos: string[] }[] = [
  { campo: "nome", rotulo: "Nome", sinonimos: ["nome", "name", "nome completo", "contato", "responsavel", "fundador", "founder", "pessoa", "lead"] },
  { campo: "empresa", rotulo: "Empresa", sinonimos: ["empresa", "company", "marca", "negocio", "startup", "razao social", "organizacao", "brand"] },
  { campo: "instagram", rotulo: "Instagram", sinonimos: ["instagram", "insta", "ig", "@", "perfil", "perfil instagram", "usuario"] },
  { campo: "whatsapp", rotulo: "WhatsApp", sinonimos: ["whatsapp", "whats", "zap", "telefone", "celular", "phone", "fone", "numero"] },
  { campo: "email", rotulo: "E-mail", sinonimos: ["email", "e-mail", "mail", "correio"] },
  { campo: "site", rotulo: "Site", sinonimos: ["site", "website", "url", "link", "pagina", "dominio"] },
  { campo: "seguidores", rotulo: "Seguidores", sinonimos: ["seguidores", "followers", "seguidores instagram", "audiencia"] },
  { campo: "cargo", rotulo: "Cargo", sinonimos: ["cargo", "funcao", "title", "role", "posicao", "ocupacao"] },
  { campo: "gancho", rotulo: "Gancho", sinonimos: ["gancho", "observacao", "observacoes", "obs", "nota", "notas", "motivo", "contexto", "bio", "descricao", "destaque"] },
];

const norm = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[_\-:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Sugere o campo de cada coluna pelo título (null = ignorar). */
export function mapearColunas(titulos: unknown[]): (CampoLead | null)[] {
  const usados = new Set<CampoLead>();
  return titulos.map((t) => {
    const n = norm(t);
    if (!n) return null;
    let melhor: CampoLead | null = null;
    for (const c of CAMPOS) {
      if (usados.has(c.campo)) continue;
      if (c.sinonimos.some((s) => n === s)) {
        melhor = c.campo;
        break;
      }
    }
    if (!melhor) {
      // O sinônimo mais longo contido no título vence ("numero de seguidores" → seguidores)
      let tam = 0;
      for (const c of CAMPOS) {
        if (usados.has(c.campo)) continue;
        for (const s of c.sinonimos) {
          if (s.length > 2 && n.includes(s) && s.length > tam) {
            tam = s.length;
            melhor = c.campo;
          }
        }
      }
    }
    if (melhor) usados.add(melhor);
    return melhor;
  });
}

/** CSV com vírgula ou ponto e vírgula, aspas e quebras de linha dentro de aspas. */
export function lerCsv(texto: string): string[][] {
  const t = texto.replace(/^﻿/, "");
  const primeira = t.split(/\r?\n/, 1)[0] ?? "";
  const sep = (primeira.match(/;/g) ?? []).length > (primeira.match(/,/g) ?? []).length ? ";" : (primeira.includes("\t") ? "\t" : ",");
  const linhas: string[][] = [];
  let campo = "";
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (aspas) {
      if (ch === '"') {
        if (t[i + 1] === '"') {
          campo += '"';
          i++;
        } else aspas = false;
      } else campo += ch;
      continue;
    }
    if (ch === '"') aspas = true;
    else if (ch === sep) {
      linha.push(campo);
      campo = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = "";
    } else campo += ch;
  }
  if (campo !== "" || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  return linhas.filter((l) => l.some((c) => c.trim() !== ""));
}

/** Acha a linha de títulos (a primeira com pelo menos 2 colunas reconhecidas, nas 10 primeiras). */
export function acharCabecalho(linhas: unknown[][]): number {
  for (let i = 0; i < Math.min(10, linhas.length); i++) {
    if (mapearColunas(linhas[i]).filter(Boolean).length >= 2) return i;
  }
  return 0;
}

export function montarLinhas(linhas: unknown[][], cabecalho: number, mapa: (CampoLead | null)[]): LinhaLead[] {
  const out: LinhaLead[] = [];
  for (let i = cabecalho + 1; i < linhas.length; i++) {
    const r = linhas[i] ?? [];
    const l: LinhaLead = { _linha: i + 1 };
    mapa.forEach((campo, j) => {
      if (!campo) return;
      const v = r[j];
      const s = v == null ? "" : typeof v === "number" ? String(Math.round(v)) : String(v).trim();
      if (s) l[campo] = l[campo] ? `${l[campo]} ${s}` : s;
    });
    if (CAMPOS.some((c) => l[c.campo])) out.push(l);
  }
  return out;
}
