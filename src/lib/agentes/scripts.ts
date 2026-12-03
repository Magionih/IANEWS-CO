/* Biblioteca de scripts da Renata (seção "Biblioteca de scripts" da especificação).
   Cada script é o conteúdo padrão de um momento. O agente varia a forma para ninguém receber
   texto idêntico (T07), mas mantém objetivo, informações e regras.
   {saudacao} vira "Bom dia", "Boa tarde" ou "Boa noite" no horário de Brasília. */

export type CodigoScript =
  | "FU-C1" | "FU-C2" | "FU-P1" | "FU-P2" | "FU-P3" | "FU-F1" | "FE-03" | "FU-M1" | "PR-02"
  | "FU-V1" | "FU-R1" | "FU-99" | "PU-03" | "PO-01" | "PO-02" | "PO-03" | "PO-04"
  | "PA-01" | "CO-01" | "PE-01" | "PW-01";

export type Script = {
  codigo: CodigoScript;
  objetivo: string;
  /** Mensagens base, na ordem de envio. */
  base: string[];
  /** Arquivo que acompanha (enviado sem legenda), quando houver. */
  arquivo?: string;
  /** Só para pagos (fala de pagamento, plano ou oferta). */
  soPago?: boolean;
  exigeSaudacao: boolean;
};

export const SCRIPTS: Record<CodigoScript, Script> = {
  "FU-C1": {
    codigo: "FU-C1",
    objetivo: "Lembrar do convite sem cobrar.",
    base: ["{saudacao}, {nome}, tudo bem? Passando só para saber se você viu meu convite sobre a {empresa}. Se fizer sentido, me passa seu WhatsApp que te mando os detalhes."],
    exigeSaudacao: true,
  },
  "FU-C2": {
    codigo: "FU-C2",
    objetivo: "Gerar valor com uma matéria recente, sem pedir nada.",
    base: ["{saudacao}, {nome}, tudo bem? Lembrei da {empresa} quando publicamos esta matéria: {link_materia}\n\nSe ainda fizer sentido contar a sua história, estou por aqui."],
    exigeSaudacao: true,
  },
  "FU-P1": {
    codigo: "FU-P1",
    objetivo: "Facilitar a escolha do formato.",
    base: ["{saudacao}, {nome}, tudo bem? Conseguiu ver os formatos? Se quiser, te digo qual encaixa melhor no momento da {empresa}."],
    soPago: true,
    exigeSaudacao: true,
  },
  "FU-P2": {
    codigo: "FU-P2",
    objetivo: "Oferecer um passo menor (a matéria de destaque sozinha), sem citar valor.",
    base: ["{saudacao}, {nome}, tudo bem? Se fizer mais sentido começar menor, a matéria de destaque sozinha já sai no site e em todos os nossos canais. Quer que eu reserve uma data?"],
    soPago: true,
    exigeSaudacao: true,
  },
  "FU-P3": {
    codigo: "FU-P3",
    objetivo: "Alternativa por indicação: 3 indicados que fecharem = matéria sem custo.",
    base: ["{saudacao}, {nome}, tudo bem? Uma ideia: se você indicar 3 pessoas e elas fecharem a matéria delas, a sua sai sem custo, em todos os nossos canais. Faz sentido?"],
    soPago: true,
    exigeSaudacao: true,
  },
  "FU-F1": {
    codigo: "FU-F1",
    objetivo: "Destravar os dados do contrato.",
    base: ["{saudacao}, {nome}, tudo bem? Assim que me passar os dados, o financeiro já envia o contrato e a nota juntos."],
    soPago: true,
    exigeSaudacao: true,
  },
  "FE-03": {
    codigo: "FE-03",
    objetivo: "Garantir a data reservada depois do contrato e do link.",
    base: ["{saudacao}, {nome}, tudo bem? Passando para lembrar que a sua data fica reservada até {prazo}. Se tiver qualquer dúvida no link, me avisa."],
    soPago: true,
    exigeSaudacao: true,
  },
  "FU-M1": {
    codigo: "FU-M1",
    objetivo: "Proteger a entrega: pedir o briefing.",
    base: ["{saudacao}, {nome}, tudo bem? Para a sua matéria entrar na agenda, só falta o briefing. Pode ser por áudio, se for mais fácil."],
    exigeSaudacao: true,
  },
  "PR-02": {
    codigo: "PR-02",
    objetivo: "Pedir só o que falta, num pedido único.",
    base: ["{saudacao}, {nome}, tudo bem? Para fechar a matéria só falta {item}. Consegue me mandar?"],
    exigeSaudacao: true,
  },
  "FU-V1": {
    codigo: "FU-V1",
    objetivo: "Conseguir a aprovação da prévia.",
    base: ["{saudacao}, {nome}, tudo bem? Conseguiu ver a prévia? Se quiser algum ajuste, me fala que eu deixo do seu jeito."],
    exigeSaudacao: true,
  },
  "FU-R1": {
    codigo: "FU-R1",
    objetivo: "Retomar na data combinada, citando o combinado.",
    base: ["{saudacao}, {nome}, tudo bem? Como combinamos, voltando a falar sobre a sua matéria. Ainda faz sentido seguir?"],
    exigeSaudacao: true,
  },
  "FU-99": {
    codigo: "FU-99",
    objetivo: "Encerrar com elegância, sem pressão.",
    base: ["{saudacao}, {nome}, tudo bem? Como não conseguimos conversar, vou encerrar por aqui o convite para a {empresa}. Se fizer sentido no futuro, é só me chamar."],
    exigeSaudacao: true,
  },
  "PU-03": {
    codigo: "PU-03",
    objetivo: "Avisar que a matéria está no ar, com os links bem formatados.",
    base: ["{nome}, a sua matéria está no ar!", "No site: {link_materia}", "No Instagram: {link_post}"],
    exigeSaudacao: false,
  },
  "PO-01": {
    codigo: "PO-01",
    objetivo: "Entregar os números da primeira semana (D+7).",
    base: ["{saudacao}, {nome}, tudo bem? Separei os números da sua matéria na primeira semana."],
    arquivo: "numeros_d7",
    exigeSaudacao: true,
  },
  "PO-02": {
    codigo: "PO-02",
    objetivo: "Entregar o certificado Selo Destaque IA News 2026 (no máximo 2 frases).",
    base: ["{nome}, a sua matéria entrou para os destaques da IA News em 2026, e preparamos este certificado para você."],
    arquivo: "certificado_2026",
    exigeSaudacao: false,
  },
  "PO-03": {
    codigo: "PO-03",
    objetivo: "Pedir indicações para contar novas histórias (sem vender).",
    base: ["{saudacao}, {nome}, tudo bem? Estamos escolhendo as próximas histórias e queremos chegar em quem está fazendo IA de verdade. Tem alguém que você admira e que a gente deveria conhecer?"],
    exigeSaudacao: true,
  },
  "PO-04": {
    codigo: "PO-04",
    objetivo: "Oferecer o próximo plano, ancorado no resultado.",
    base: ["{saudacao}, {nome}, tudo bem? Com o resultado da sua matéria, pensei num próximo passo para a {empresa}: o {plano}, com Reels e stories levando o público direto para vocês. Posso te mandar a proposta?"],
    soPago: true,
    exigeSaudacao: true,
  },
  "PA-01": {
    codigo: "PA-01",
    objetivo: "Primeiro contato no Direct (pago): convidar a contar a história, num formato patrocinado, e pedir o WhatsApp.",
    base: ["{saudacao}, {nome}, tudo bem? Aqui é a Renata, da IA News. Acompanhamos {o_trabalho}{com_gancho} e queremos contar essa história nos nossos canais, num formato de conteúdo patrocinado. Se fizer sentido para você, posso te enviar os detalhes: me passa seu WhatsApp?"],
    soPago: true,
    exigeSaudacao: true,
  },
  "CO-01": {
    codigo: "CO-01",
    objetivo: "Primeiro contato no Direct (cortesia aprovada pelo Henrique): matéria de destaque com a única contrapartida do collab.",
    base: ["{saudacao}, {nome}, tudo bem? Aqui é a Renata, da IA News. Queremos fazer uma matéria de destaque contando a sua história{com_gancho} nos nossos canais. A única contrapartida é publicar o post em collab com você. Se fizer sentido, me passa seu WhatsApp que te envio os detalhes?"],
    exigeSaudacao: true,
  },
  "PE-01": {
    codigo: "PE-01",
    objetivo: "Primeiro contato por e-mail (empresa): apresentação comercial em anexo, sem valores no texto.",
    base: [
      "Assunto: {empresa_ou_nome} nos canais da IA News",
      "{saudacao}, {nome}, tudo bem? Aqui é a Renata, da IA News, mídia sobre inteligência artificial nos negócios.\n\nAcompanhamos {o_trabalho_de_voces}{e_gancho}. Temos formatos de conteúdo patrocinado para empresas que querem falar com empresários e decisores. Envio em anexo a nossa apresentação.\n\nSe fizer sentido, me responda por aqui que eu te mostro o formato que mais combina com o momento de vocês.\n\nRenata",
    ],
    arquivo: "midia_kit",
    soPago: true,
    exigeSaudacao: false,
  },
  "PW-01": {
    codigo: "PW-01",
    objetivo: "Primeiro contato pelo WhatsApp, a partir da lista do Henrique: apresentar e pedir licença para enviar os detalhes.",
    base: ["{saudacao}, {nome}, tudo bem? Aqui é a Renata, da IA News. Acompanhamos {o_trabalho}{com_gancho} e queremos contar essa história nos nossos canais, num formato de conteúdo patrocinado. Posso te enviar os detalhes por aqui?"],
    soPago: true,
    exigeSaudacao: true,
  },
};

/** Preenche as variáveis do script. Variáveis sem valor ficam marcadas para a revisão humana. */
/** Variáveis que podem ficar vazias de propósito (o trecho some da frase). */
const OPCIONAIS = new Set(["com_gancho", "e_gancho"]);

export function preencher(texto: string, vars: Record<string, string | null | undefined>): string {
  return texto.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (OPCIONAIS.has(k) && v === "") return "";
    if (OPCIONAIS.has(k)) return v ?? "";
    return v && v.trim() ? v.trim() : `[${k}]`;
  });
}

/** Primeiro nome, com a primeira letra maiúscula. */
export function primeiroNome(nome: string | null | undefined): string {
  const n = (nome ?? "").trim().split(/\s+/)[0] ?? "";
  if (!n || /^\+?\d/.test(n) || n.includes(".")) return "";
  return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
}
