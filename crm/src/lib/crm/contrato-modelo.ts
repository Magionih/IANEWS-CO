import { ANEXO_II, CLAUSULAS, CSS, QUALIFICACAO_IA_NEWS, TEM_ENTRE_SI, TITULO } from "./contrato-texto";

/* Contrato modelo nº 004/2026 preenchido com os dados do cliente (regra P01: só mudam os dados do cliente,
   o plano, o valor, a forma de pagamento e o número). Função pura: roda no CRM (pré-visualização e PDF pela
   impressão do navegador) e nos testes. O texto das cláusulas fica em contrato-texto.ts e nunca é reescrito aqui. */

export type PlanoContrato = "materia" | "presenca" | "autoridade" | "patrocinio" | "personalizado";
export type FormaPagamento = "pix_ou_cartao" | "pix" | "cartao";
export type MomentoPagamento = "antecipado" | "apos_previa";

export type DadosContrato = {
  numero: number | null;
  ano: number;
  /** Data de emissão (AAAA-MM-DD). */
  data: string;
  tipo_parte: "pj" | "pf";
  /** Razão social (PJ) ou nome completo (PF). */
  nome: string;
  nome_fantasia?: string | null;
  /** Ex.: "sociedade empresária limitada" (vem da Receita pelo CNPJ). */
  natureza?: string | null;
  documento: string;
  inscricao_municipal?: string | null;
  /** Logradouro, número, complemento e bairro. */
  endereco: string;
  cep: string;
  cidade: string;
  uf: string;
  email?: string | null;
  telefone?: string | null;
  /** PJ: quem assina; vazio = "seu administrador". */
  representante?: string | null;
  /** Gênero de quem assina (PF ou representante): concordância do texto. */
  genero?: "m" | "f";
  /** PF: profissão ou cargo, ex.: "empresário, CEO da SCOUTT". */
  profissao?: string | null;
  plano: PlanoContrato;
  /** Texto do item III quando o plano é personalizado (ou para ajustar o padrão). */
  conteudo?: string | null;
  periodo_dias?: number | null;
  instagrams?: string[] | null;
  site?: string | null;
  valor_tabela: number;
  desconto: number;
  forma_pagamento: FormaPagamento;
  parcelas: number;
  desconto_pix: boolean;
  momento_pagamento: MomentoPagamento;
  condicoes_especiais?: string | null;
};

export const PLANOS: Record<PlanoContrato, { nome: string; valor: number; pacote: "avulso" | "presenca" | "outro" }> = {
  materia: { nome: "Matéria de destaque", valor: 550, pacote: "avulso" },
  presenca: { nome: "Plano Presença", valor: 1650, pacote: "presenca" },
  autoridade: { nome: "Plano Autoridade", valor: 3790, pacote: "outro" },
  patrocinio: { nome: "Plano Patrocínio", valor: 9200, pacote: "outro" },
  personalizado: { nome: "Pacote personalizado", valor: 0, pacote: "outro" },
};

const CANAIS_BASE = "portal ianewsbr.com, Instagram @ianews.co, Facebook, LinkedIn e Threads da IA NEWS";
const CANAIS_PRESENCA = "portal ianewsbr.com, Instagram @ianews.co, Facebook, LinkedIn, Threads e newsletter da IA NEWS";
const CANAIS_7 = "portal ianewsbr.com, Instagram @ianews.co, Facebook, LinkedIn, Threads, newsletter e canal do WhatsApp da IA NEWS";

export function conteudoPadrao(plano: PlanoContrato): string {
  switch (plano) {
    case "materia":
      return "1 (um) Conteúdo patrocinado sobre o CLIENTE, composto por 1 (uma) matéria de destaque no portal ianewsbr.com e 1 (um) carrossel em colaboração no Instagram, também publicado no feed dos demais perfis da IA NEWS indicados no item V, com base nos Materiais do Cliente e na Prévia apresentada pela IA NEWS, com os ajustes solicitados pelo CLIENTE.";
    case "presenca":
      return "Plano Presença, composto por: (a) 1 (uma) matéria de destaque no portal ianewsbr.com, com carrossel em colaboração no Instagram; (b) 1 (um) Reels; e (c) 1 (uma) sequência de stories com link, com distribuição no Instagram, no portal e na newsletter da IA NEWS.";
    case "autoridade":
      return "Plano Autoridade, composto por: (a) 1 (uma) matéria de destaque no portal ianewsbr.com, com carrossel em colaboração no Instagram; (b) 3 (três) Reels e 2 (dois) posts no feed; (c) 4 (quatro) sequências de stories com link; e (d) a matéria fixada no perfil @ianews.co por 30 (trinta) dias, com distribuição nos canais indicados no item V.";
    case "patrocinio":
      return "Plano Patrocínio, composto por: (a) 2 (duas) matérias no portal ianewsbr.com, com carrosséis em colaboração no Instagram; (b) 6 (seis) Reels e 4 (quatro) posts no feed; (c) 8 (oito) sequências de stories com link; (d) série de conteúdos \"apresentada por\" a marca do CLIENTE; e (e) exclusividade de categoria e uma edição dedicada da newsletter, com distribuição nos canais indicados no item V.";
    default:
      return "";
  }
}

/* ---------- utilitários de texto ---------- */

export function esc(v: string | null | undefined): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const soDig = (v: string) => (v ?? "").replace(/\D+/g, "");

export function fmtDocumento(v: string): string {
  const d = soDig(v);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return v;
}

export function fmtCep(v: string): string {
  const d = soDig(v);
  return d.length === 8 ? `${d.slice(0, 2)}.${d.slice(2, 5)}-${d.slice(5)}` : v;
}

export function fmtReais(v: number): string {
  return `R$\u00a0${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const UN = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const DZ = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const CT = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

function ate999(n: number): string {
  if (n === 0) return "";
  if (n === 100) return "cem";
  const c = Math.floor(n / 100);
  const r = n % 100;
  const partes: string[] = [];
  if (c) partes.push(CT[c]);
  if (r) {
    if (r < 20) partes.push(UN[r]);
    else partes.push(DZ[Math.floor(r / 10)] + (r % 10 ? ` e ${UN[r % 10]}` : ""));
  }
  return partes.join(" e ");
}

/** Inteiro por extenso (até 999.999.999), no estilo dos contratos: "mil, seiscentos e cinquenta". */
export function inteiroPorExtenso(n: number): string {
  if (n === 0) return "zero";
  const milhoes = Math.floor(n / 1_000_000);
  const milhares = Math.floor((n % 1_000_000) / 1000);
  const resto = n % 1000;
  const grupos: { txt: string; valor: number }[] = [];
  if (milhoes) grupos.push({ txt: milhoes === 1 ? "um milhão" : `${ate999(milhoes)} milhões`, valor: milhoes });
  if (milhares) grupos.push({ txt: milhares === 1 ? "mil" : `${ate999(milhares)} mil`, valor: milhares });
  if (resto) grupos.push({ txt: ate999(resto), valor: resto });
  return grupos
    .map((g, i) => {
      if (i === 0) return g.txt;
      const usaE = g.valor < 100 || g.valor % 100 === 0;
      return (usaE ? " e " : ", ") + g.txt;
    })
    .join("");
}

/** "R$ 1.650,00 (mil, seiscentos e cinquenta reais)". */
export function reaisPorExtenso(v: number): string {
  const total = Math.round(v * 100);
  const reais = Math.floor(total / 100);
  const cent = total % 100;
  const partes: string[] = [];
  if (reais) partes.push(`${inteiroPorExtenso(reais)} ${reais === 1 ? "real" : "reais"}`);
  if (cent) partes.push(`${inteiroPorExtenso(cent)} ${cent === 1 ? "centavo" : "centavos"}`);
  let txt = partes.join(" e ") || "zero reais";
  // "um milhão de reais"
  if (reais && reais % 1_000_000 === 0 && !cent) txt = txt.replace(/ reais$/, " de reais");
  return `${fmtReais(v)} (${txt})`;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export function dataPorExtenso(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d === 1 ? "1º" : d} de ${MESES[m - 1]} de ${a}`;
}

export function codigoContrato(numero: number | null, ano: number): string | null {
  return numero ? `${String(numero).padStart(3, "0")}/${ano}` : null;
}

export function totais(d: Pick<DadosContrato, "valor_tabela" | "desconto" | "forma_pagamento" | "desconto_pix" | "parcelas">) {
  const total = Math.max(0, Math.round((d.valor_tabela - (d.desconto || 0)) * 100) / 100);
  const oferecePix = d.forma_pagamento !== "cartao";
  const pix = oferecePix && d.desconto_pix ? Math.round(total * 95) / 100 : total;
  const parcelas = Math.min(Math.max(d.parcelas || 1, 1), 12);
  return { total, pix, parcelas, parcela: Math.round((total / parcelas) * 100) / 100 };
}

/* ---------- validação ---------- */

export function cpfValido(v: string) {
  const c = soDig(v);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

export function cnpjValido(v: string) {
  const c = soDig(v);
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
  const calc = (len: number) => {
    const pesos = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = pesos.reduce((acc, p, i) => acc + Number(c[i]) * p, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

/** O que falta ou está errado para gerar o contrato (vazio = pronto). */
export function pendenciasContrato(d: DadosContrato): string[] {
  const p: string[] = [];
  if (!d.nome?.trim()) p.push(d.tipo_parte === "pj" ? "Razão social" : "Nome completo");
  if (d.tipo_parte === "pj" ? !cnpjValido(d.documento) : !cpfValido(d.documento)) {
    p.push(d.tipo_parte === "pj" ? "CNPJ válido" : "CPF válido");
  }
  if (!d.endereco?.trim()) p.push("Endereço");
  if (soDig(d.cep).length !== 8) p.push("CEP com 8 dígitos");
  if (!d.cidade?.trim() || !/^[A-Za-z]{2}$/.test(d.uf ?? "")) p.push("Cidade e UF");
  if (!d.email?.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) p.push("E-mail");
  if (!(d.valor_tabela > 0)) p.push("Valor");
  if ((d.desconto || 0) < 0 || (d.desconto || 0) >= d.valor_tabela) p.push("Desconto menor que o valor");
  if (d.plano === "personalizado" && !d.conteudo?.trim()) p.push("Descrição do pacote personalizado");
  return p;
}

/* ---------- montagem ---------- */

const LN = (mm: number) => `<span class="ln" style="min-width:${mm}mm"></span>`;
const CB = '<span class="cb"></span>';
const X = '<span class="cbx">X</span>';

function qualificacao(d: DadosContrato): string {
  const f = d.genero === "f";
  const doc = `<b>${esc(fmtDocumento(d.documento))}</b>`;
  const local = `${esc(d.endereco.trim().replace(/[,.]$/, ""))}, CEP ${esc(fmtCep(d.cep))}, ${esc(d.cidade.trim())}/${esc(d.uf.toUpperCase())}`;
  const email = d.email?.trim() ? `, endereço eletrônico ${esc(d.email.trim())}` : "";
  const tel = d.telefone?.trim() ? `, telefone ${esc(d.telefone.trim())}` : "";
  if (d.tipo_parte === "pf") {
    const prof = d.profissao?.trim() ? `${esc(d.profissao.trim())}, ` : "";
    return (
      `<p class="qual2"><b>${esc(d.nome.trim().toUpperCase())}</b>, ${f ? "brasileira" : "brasileiro"}, ${prof}inscrit${f ? "a" : "o"} no CPF sob o nº ${doc}, ` +
      `residente e domiciliad${f ? "a" : "o"} na ${local}${email}${tel}, doravante denominad${f ? "a" : "o"} simplesmente <b>CLIENTE</b> ou <b>CONTRATANTE</b>, ` +
      `que figura também como <b>PERSONAGEM</b> dos Conteúdos, valendo a sua assinatura para todos os efeitos da autorização de uso de imagem, nome, voz e história prevista na Cláusula Quinta;</p>`
    );
  }
  const natureza = (d.natureza?.trim() || "pessoa jurídica de direito privado").toLowerCase();
  const fantasia = d.nome_fantasia?.trim() ? `, com nome fantasia <b>${esc(d.nome_fantasia.trim())}</b>` : "";
  const im = d.inscricao_municipal?.trim() ? `, inscrição municipal nº ${esc(d.inscricao_municipal.trim())}` : "";
  const rep = d.representante?.trim()
    ? `por <b>${esc(d.representante.trim().toUpperCase())}</b>, identificad${f ? "a" : "o"} na assinatura eletrônica deste instrumento`
    : "por seu administrador, identificado na assinatura eletrônica deste instrumento";
  return (
    `<p class="qual2"><b>${esc(d.nome.trim().toUpperCase())}</b>, ${esc(natureza)}${fantasia}, inscrita no CNPJ sob o nº ${doc}${im}, ` +
    `com sede na ${local}${email}${tel}, neste ato representada, na forma de seu contrato social, ${rep}, doravante denominada simplesmente <b>CLIENTE</b> ou <b>CONTRATANTE</b>;</p>` +
    `<p class='lead'>ficando estabelecido que ${f ? "a representante" : "o representante"} que assina pelo CLIENTE, quando retratad${f ? "a" : "o"} nos Conteúdos, assina também na qualidade de <b>PERSONAGEM</b>, e que o CLIENTE responde pela autorização dos demais sócios e colaboradores retratados, nos termos da Cláusula Quinta;</p>`
  );
}

function ax(n: string, t: string) {
  return `<p class="ax"><span class="n">${n}</span>${t}</p>`;
}

function anexoI(d: DadosContrato, codigo: string | null, nomeCliente: string): string {
  const pl = PLANOS[d.plano];
  const t = totais(d);
  const numeroTxt = codigo ?? LN(30);
  const pacote = (k: "avulso" | "presenca" | "outro") => (pl.pacote === k ? X : CB);
  const outroNome = pl.pacote === "outro" ? ` (${esc(pl.nome)})` : "";
  const conteudo = esc(d.conteudo?.trim() || conteudoPadrao(d.plano));
  const avulso = d.plano === "materia";
  const dias = d.periodo_dias && d.periodo_dias > 0 ? d.periodo_dias : 30;
  const execucao = avulso
    ? ax("IV.", "<b>Publicação:</b> em data definida pela IA NEWS após a aprovação da Prévia e a confirmação do pagamento, observado o prazo do item 2.8.")
    : ax("IV.", `<b>Período de execução:</b> ${dias} (${inteiroPorExtenso(dias)}) dias, contados do recebimento dos Materiais do Cliente (item 2.2).`);
  const canais = d.plano === "materia" ? CANAIS_BASE : d.plano === "presenca" ? CANAIS_PRESENCA : CANAIS_7;

  const igs = (d.instagrams ?? []).map((s) => s.trim().replace(/^@?/, "@")).filter((s) => s.length > 1);
  const site = d.site?.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  const linkSite = site ? ` A matéria no portal terá link para o site ${esc(site)} (item 2.9).` : " A matéria no portal terá link para o site do CLIENTE, quando informado (item 2.9).";
  const collab = igs.length
    ? `sim, com ${igs.length > 1 ? "os perfis" : "o perfil"} ${esc(igs.join(igs.length === 2 ? " e " : ", "))}.${linkSite}`
    : `sim, com o perfil oficial do CLIENTE (@${LN(40)}).${linkSite}`;

  const valor =
    d.desconto > 0
      ? `<b>Valor:</b> valor de tabela de ${reaisPorExtenso(d.valor_tabela)}, com desconto comercial de ${reaisPorExtenso(d.desconto)}, totalizando <b>${reaisPorExtenso(t.total)}</b>.`
      : `<b>Valor total:</b> <b>${reaisPorExtenso(t.total)}</b>.`;

  const parc = `${t.parcelas} (${inteiroPorExtenso(t.parcelas)}) ${t.parcelas === 1 ? "parcela" : "parcelas"}`;
  const pixTxt = d.desconto_pix
    ? `Pix, com 5% (cinco por cento) de desconto, totalizando ${reaisPorExtenso(t.pix)}`
    : `Pix, totalizando ${reaisPorExtenso(t.total)}`;
  const forma =
    d.forma_pagamento === "pix"
      ? `à vista, por ${pixTxt}, por meio do link de pagamento enviado pela IA NEWS.`
      : d.forma_pagamento === "cartao"
        ? `cartão de crédito, em até ${parc} sem juros, totalizando ${reaisPorExtenso(t.total)}, por meio do link de pagamento enviado pela IA NEWS.`
        : `${pixTxt}, ou cartão de crédito em até ${parc} sem juros, totalizando ${reaisPorExtenso(t.total)}, por meio dos links de pagamento enviados pela IA NEWS. O desconto do Pix não se aplica ao pagamento com cartão.`;

  const condDesc =
    d.desconto > 0
      ? ` O desconto comercial do item VII é condicionado ao pagamento nesse prazo; após ele, é devido o valor de tabela de ${fmtReais(d.valor_tabela)}, sem prejuízo dos encargos da Cláusula Terceira.`
      : " Em caso de atraso, aplicam-se os encargos da Cláusula Terceira.";
  const momento =
    d.momento_pagamento === "antecipado"
      ? `antecipado, em até 2 (dois) dias úteis contados da assinatura deste Contrato (item 3.3, alínea b), iniciando-se a produção após a confirmação do pagamento.${condDesc}`
      : `após a aprovação da Prévia, em até 2 (dois) dias úteis contados da aprovação (item 3.3, alínea a).${condDesc}`;

  return (
    `<section class='annex'><h1 class='ah'>Anexo I — Pedido</h1>` +
    `<p class='lead'>Parte integrante e inseparável do Contrato nº ${numeroTxt}, celebrado entre IA NEWS LTDA e ${esc(nomeCliente)}.</p>` +
    ax("I.", `<b>Modalidade:</b> ${X} Publicidade paga &nbsp;&nbsp;${CB} Destaque de cortesia`) +
    ax("II.", `<b>Pacote:</b> ${pacote("avulso")} Conteúdo avulso &nbsp;&nbsp;${pacote("presenca")} Plano Presença &nbsp;&nbsp;${pacote("outro")} Outro${outroNome}`) +
    ax("III.", `<b>${avulso ? "Conteúdo incluído" : "Conteúdos incluídos"}:</b> ${conteudo}`) +
    execucao +
    ax("V.", `<b>Canais de publicação:</b> ${canais}.`) +
    ax("VI.", `<b>Publicação em colaboração (collab) no Instagram:</b> ${collab}`) +
    ax("VII.", valor) +
    ax("VIII.", `<b>Forma de pagamento:</b> ${forma}`) +
    ax("IX.", `<b>Momento do pagamento:</b> ${momento}`) +
    ax("X.", `<b>Condições especiais:</b> ${d.condicoes_especiais?.trim() ? esc(d.condicoes_especiais.trim()) : "não há."}`) +
    `<p class='place' style='margin-top:4mm'>Belo Horizonte/MG, ${dataPorExtenso(d.data)}.</p></section>`
  );
}

/** HTML completo e autônomo do contrato, pronto para imprimir em A4 (PDF pelo navegador). */
export function montarContrato(d: DadosContrato): string {
  const codigo = codigoContrato(d.numero, d.ano);
  const nomeCliente = d.nome.trim().toUpperCase();
  const numeroTxt = codigo ?? LN(30);
  const docRot = d.tipo_parte === "pj" ? "CNPJ" : "CPF";
  const papel = d.tipo_parte === "pj" ? "Contratante e, por seu representante, Personagem" : "Contratante e Personagem";
  const relativos = d.tipo_parte === "pj" ? d.nome_fantasia?.trim() || d.nome.trim() : d.nome.trim();
  const titulo = `Contrato ${codigo ? codigo.replace("/", "-") : "rascunho"} · IA News x ${relativos}`;

  const fecho =
    `<div class="close"><p>E, por estarem assim justas e contratadas, as partes assinam o presente instrumento eletronicamente, em via única digital, para que produza seus jurídicos e legais efeitos.</p>` +
    `<p class="place">Belo Horizonte/MG, ${dataPorExtenso(d.data)}.</p><div class="sigs">` +
    `<div class="sig"><div class="box"></div><div class="line"></div><b>IA NEWS LTDA</b><span>CNPJ 66.107.230/0001-62 · Contratada</span></div>` +
    `<div class="sig"><div class="box"></div><div class="line"></div><b>${esc(nomeCliente)}</b><span>${docRot} ${esc(fmtDocumento(d.documento))} · ${papel}</span></div>` +
    `</div><p class="sigs-note">Documento assinado eletronicamente por meio do Assinador gov.br (Lei nº 14.063/2020). As assinaturas, com nome, CPF, data e hora, são inseridas pela plataforma.</p></div>`;

  const paginas =
    `@page { @top-left { content: "IA NEWS"; font: 700 7.6pt Georgia, serif; letter-spacing: .2em; color: #111; } ` +
    `@top-right { content: "Contrato de Publicidade e Cessão de Direitos · Conteúdo Avulso ou Pacote"; font: 7.6pt Georgia, serif; color: #555; } ` +
    `@bottom-left { content: "Rubricas: ________ ________"; font: 7.6pt Georgia, serif; color: #555; } ` +
    `@bottom-right { content: "Página " counter(page) " de " counter(pages); font: 7.6pt Georgia, serif; color: #555; } }\n` +
    `@media screen { body { max-width: 158mm; margin: 12mm auto; padding: 0 6mm; } .annex { border-top: 1px dashed #bbb; padding-top: 10mm; margin-top: 12mm; } }`;

  return (
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title>` +
    `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>` +
    `<link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:ital,wght@0,400;0,600;0,700;1,400&display=swap" rel="stylesheet">` +
    `<style>${CSS}\n${paginas}</style></head><body>` +
    TITULO +
    `<p class='num'>Contrato nº ${numeroTxt}</p>` +
    QUALIFICACAO_IA_NEWS +
    qualificacao(d) +
    TEM_ENTRE_SI +
    CLAUSULAS +
    fecho +
    anexoI(d, codigo, nomeCliente) +
    ANEXO_II.replace("a __RELATIVOS__", `ao CLIENTE (${esc(relativos)})`).replace("__NUMERO__", numeroTxt) +
    `</body></html>`
  );
}

/* ---------- leitura da mensagem do cliente ---------- */

export type DadosLidos = Partial<
  Pick<DadosContrato, "tipo_parte" | "nome" | "documento" | "cep" | "email" | "telefone" | "endereco" | "site" | "representante">
> & { instagrams?: string[] };

/** Lê CPF/CNPJ, CEP, e-mail, telefone, Instagram, site, nome e endereço da mensagem colada (sem IA, sem rede). */
export function extrairDados(texto: string): DadosLidos {
  const t = texto ?? "";
  const out: DadosLidos = {};
  const cnpj = t.match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/);
  const cpf = t.match(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/);
  if (cnpj && cnpjValido(cnpj[0])) {
    out.tipo_parte = "pj";
    out.documento = soDig(cnpj[0]);
  } else if (cpf && cpfValido(cpf[0])) {
    out.tipo_parte = "pf";
    out.documento = soDig(cpf[0]);
  }
  const cep = t.match(/\bCEP[:\s]*(\d{2}\.?\d{3}-?\d{3})\b/i) ?? t.match(/\b(\d{5}-\d{3}|\d{2}\.\d{3}-\d{3})\b/);
  if (cep) out.cep = soDig(cep[1]);
  const email = t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  if (email) out.email = email[0].toLowerCase();
  const tel = t.match(/(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}/);
  if (tel && soDig(tel[0]).length >= 10 && soDig(tel[0]) !== out.documento) out.telefone = tel[0].trim();
  const igs = [...t.matchAll(/(?:^|[\s(])@([A-Za-z0-9._]{2,30})/g)].map((m) => m[1].replace(/\.$/, ""));
  if (igs.length) out.instagrams = [...new Set(igs)].slice(0, 3);
  const site = t.match(/\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|com\.br|ai|io|tech|net|br|app|co)(?:\/[^\s]*)?/i);
  if (site && !site[0].includes("@") && !(out.email && out.email.endsWith(site[0].replace(/^https?:\/\/(www\.)?/, "")))) out.site = site[0];

  const linhas = t.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const rotulo = (re: RegExp) => {
    for (const l of linhas) {
      const m = l.match(re);
      if (m?.[1]?.trim()) return m[1].trim().replace(/[;,.]$/, "");
    }
    return undefined;
  };
  out.nome = rotulo(/^(?:nome completo|nome|raz[aã]o social|empresa)\s*[:\-–]\s*(.+)$/i);
  out.representante = rotulo(/^(?:representante|respons[aá]vel|s[oó]cio|administrador)\s*[:\-–]\s*(.+)$/i);
  out.endereco =
    rotulo(/^(?:endere[cç]o|sede|rua|logradouro)\s*[:\-–]\s*(.+)$/i) ??
    linhas.find((l) => /^(rua|r\.|av\.?|avenida|alameda|al\.|rodovia|travessa|pra[cç]a|estrada|quadra|setor)\s/i.test(l));
  if (out.endereco) out.endereco = out.endereco.replace(/,?\s*CEP[:\s]*[\d.\-]+.*$/i, "").trim();
  for (const k of Object.keys(out) as (keyof DadosLidos)[]) if (out[k] == null) delete out[k];
  return out;
}
