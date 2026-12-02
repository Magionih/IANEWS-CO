import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import {
  FunilCampo,
  FunilCanal,
  FunilCheck,
  FunilEtapas,
  FunilOk,
  FunilRadios,
  FunilSelect,
  FunilShell,
} from "@/components/site/funil";
import { markConverted } from "@/components/site/smart-popup";
import { submitContactMessage } from "@/lib/contact.functions";
import { trackCta } from "@/lib/cta-tracking";
import { maskPhone } from "@/lib/pauta-validate";
import { metaCtx, novoEventId, pixel } from "@/lib/pixel";

/* Funil do Instagram · mídia kit em 2 passos: a campanha (objetivo, faturamento, o que a empresa
   oferece) e o contato. O pedido entra no CRM como "anuncie", igual ao formulário do /anuncie. */

export const Route = createFileRoute("/midia-kit")({
  head: () => ({
    meta: [
      { title: "Anuncie para quem decide sobre IA nas empresas · Mídia kit IA News" },
      {
        name: "description",
        content:
          "Receba o mídia kit da IA News: formatos, vagas do mês e a recomendação para a sua campanha.",
      },
      { name: "robots", content: "noindex, follow" },
    ],
  }),
  component: MidiaKit,
});

const OBJETIVOS = [
  "Gerar leads e vendas",
  "Fortalecer a marca",
  "Lançar um produto ou serviço",
  "Patrocinar eventos",
].map((o) => ({ value: o, label: o }));
const FATURAMENTO = [
  "Até R$ 500 mil",
  "R$ 500 mil a R$ 2 milhões",
  "R$ 2 a R$ 10 milhões",
  "Mais de R$ 10 milhões",
];
const OFERTAS = [
  "Agentes e automação",
  "Software ou SaaS com IA",
  "Consultoria e implementação de IA",
  "Educação, cursos e eventos",
  "Dados, nuvem e infraestrutura",
  "Produto ou serviço fora de IA",
];
const FORMATOS = [
  "Ainda não sei, quero uma recomendação",
  "Destaque · ação pontual",
  "Presença · 1 mês",
  "Autoridade · mensal",
  "Patrocínio · mensal",
];
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

function MidiaKit() {
  const [passo, setPasso] = useState(1);
  const [objetivo, setObjetivo] = useState("");
  const [fat, setFat] = useState("");
  const [oferta, setOferta] = useState("");
  const [nome, setNome] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [email, setEmail] = useState("");
  const [whats, setWhats] = useState("");
  const [formato, setFormato] = useState(FORMATOS[0]!);
  const [newsletter, setNewsletter] = useState(false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState("");
  const [feito, setFeito] = useState(false);

  useEffect(() => {
    trackCta({ event: "impression", placement: "funil-midia-kit", variant: "passo-1" });
  }, []);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [passo, feito]);

  function continuar() {
    const e: Record<string, string> = {};
    if (!objetivo) e.objetivo = "Escolha o objetivo.";
    if (!fat) e.fat = "Escolha a faixa.";
    if (Object.keys(e).length) return setErros(e);
    setErros({});
    trackCta({ event: "click", placement: "funil-midia-kit", variant: "passo-1" });
    setPasso(2);
  }

  async function enviar() {
    if (ocupado) return;
    const e: Record<string, string> = {};
    if (nome.trim().length < 2) e.nome = "Informe seu nome.";
    if (!EMAIL_RE.test(email.trim())) e.email = "Informe um e-mail válido.";
    const dig = whats.replace(/\D/g, "");
    if (dig && (dig.length < 10 || dig.length > 13)) e.whats = "Confira o número com DDD.";
    if (Object.keys(e).length) return setErros(e);
    setErros({});
    setFalha("");
    setOcupado(true);
    try {
      const eventId = novoEventId("anuncie");
      await submitContactMessage({
        data: {
          meta: metaCtx(eventId),
          newsletter,
          kind: "anuncie",
          full_name: nome,
          email,
          phone: whats,
          company: empresa,
          budget: `Faturamento: ${fat}`,
          subject: `Mídia kit · ${formato}`,
          message: [
            `Objetivo: ${objetivo}`,
            `Faturamento anual: ${fat}`,
            `O que a empresa oferece: ${oferta || "Não informado"}`,
            `Formato de interesse: ${formato}`,
            "Origem: funil do Instagram (/midia-kit)",
          ].join("\n"),
        },
      });
      pixel(
        "Lead",
        { content_name: "Publicidade IA News", content_category: "publicidade" },
        eventId,
      );
      markConverted("anuncie");
      trackCta({ event: "convert", placement: "funil-midia-kit", variant: formato });
      setFeito(true);
    } catch (err) {
      setFalha(
        err instanceof Error && err.message ? err.message : "Não foi possível enviar agora.",
      );
    } finally {
      setOcupado(false);
    }
  }

  if (feito) {
    const primeiro = nome.trim().split(/\s+/)[0] ?? "";
    return (
      <FunilShell rotulo="Para empresas">
        <FunilOk />
        <h1 className="fn-h2">Pedido recebido{primeiro ? `, ${primeiro}` : ""}!</h1>
        <p className="fn-sub">
          O Henrique Magioni, da IA News, envia o mídia kit para {email.trim()} com os formatos, as
          vagas do mês e a recomendação para a sua campanha.
        </p>
        <FunilCanal />
        <p className="fn-fine" style={{ marginTop: 22 }}>
          <Link to="/">Conhecer o portal IA News</Link>
        </p>
      </FunilShell>
    );
  }

  const topo =
    passo === 1 ? (
      <div className="fn-col">
        <h1>Anuncie para quem decide sobre IA nas empresas</h1>
        <div className="fn-stats">
          <div>
            <b>1 mi+</b>
            <span>visualizações em 30 dias</span>
          </div>
          <div>
            <b>340 mil</b>
            <span>contas alcançadas</span>
          </div>
          <div>
            <b>108,8 mil</b>
            <span>seguidores</span>
          </div>
        </div>
      </div>
    ) : null;

  const barra =
    passo === 1 ? (
      <>
        <button type="button" className="fn-btn" onClick={continuar}>
          Continuar
        </button>
        <p className="fn-fine">Valores e vagas do mês vão no mídia kit</p>
      </>
    ) : (
      <>
        {falha ? (
          <p className="fn-msg" role="alert">
            {falha}
          </p>
        ) : null}
        <div className="fn-acts">
          <button type="button" className="fn-btn line" onClick={() => setPasso(1)}>
            Voltar
          </button>
          <button type="button" className="fn-btn" onClick={() => void enviar()} disabled={ocupado}>
            {ocupado ? "Enviando…" : "Quero o mídia kit"}
          </button>
        </div>
      </>
    );

  return (
    <FunilShell rotulo="Para empresas" topo={topo} barra={barra}>
      <FunilEtapas nomes={["Sua campanha", "Contato e mídia kit"]} atual={passo} />
      {passo === 1 ? (
        <>
          <FunilRadios
            nome="objetivo"
            legenda="Qual é o objetivo da campanha?"
            opcoes={OBJETIVOS}
            valor={objetivo}
            onChange={(v) => {
              setObjetivo(v);
              setErros((p) => ({ ...p, objetivo: "" }));
            }}
            erro={erros.objetivo || undefined}
          />
          <FunilSelect
            id="fn-fat"
            rotulo="Faturamento anual da empresa"
            valor={fat}
            opcoes={FATURAMENTO}
            onChange={(v) => {
              setFat(v);
              setErros((p) => ({ ...p, fat: "" }));
            }}
            erro={erros.fat || undefined}
          />
          <FunilSelect
            id="fn-oferta"
            rotulo="O que a sua empresa oferece?"
            valor={oferta}
            opcoes={OFERTAS}
            onChange={setOferta}
          />
        </>
      ) : (
        <>
          <h2 className="fn-h2">Para onde mandamos o mídia kit?</h2>
          <p className="fn-sub">
            Com os formatos, as vagas do mês e a recomendação para a sua campanha.
          </p>
          <div className="fn-grid2">
            <FunilCampo
              id="fn-nome"
              rotulo="Nome"
              autoComplete="name"
              placeholder="Seu nome"
              maxLength={160}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              erro={erros.nome}
            />
            <FunilCampo
              id="fn-empresa"
              rotulo="Empresa"
              autoComplete="organization"
              placeholder="Empresa"
              maxLength={160}
              value={empresa}
              onChange={(e) => setEmpresa(e.target.value)}
            />
          </div>
          <FunilCampo
            id="fn-email"
            rotulo="E-mail"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="voce@empresa.com"
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            erro={erros.email}
          />
          <FunilCampo
            id="fn-whats"
            rotulo="WhatsApp"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="(11) 99999-9999"
            maxLength={16}
            value={whats}
            onChange={(e) => setWhats(maskPhone(e.target.value))}
            erro={erros.whats}
          />
          <FunilSelect
            id="fn-formato"
            rotulo="Formato de interesse"
            valor={formato}
            opcoes={FORMATOS}
            onChange={(v) => setFormato(v || FORMATOS[0]!)}
            placeholder="Selecione"
          />
          <FunilCheck checked={newsletter} onChange={setNewsletter}>
            Quero receber a newsletter das 7h, grátis
          </FunilCheck>
        </>
      )}
    </FunilShell>
  );
}
