import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";

import {
  FunilCampo,
  FunilCanal,
  FunilCheck,
  FunilEtapas,
  FunilOk,
  FunilRadios,
  FunilSegmentos,
  FunilSelect,
  FunilShell,
} from "@/components/site/funil";
import { markSubscribed } from "@/components/site/portal-subscribe";
import { markConverted } from "@/components/site/smart-popup";
import { getLeadContext, trackCta } from "@/lib/cta-tracking";
import { subscribeLead } from "@/lib/newsletter.functions";
import {
  DESC_MAX,
  FATURAMENTOS_PAUTA,
  maskPhone,
  SETORES_PAUTA,
  USOS_IA,
  type PautaErrors,
} from "@/lib/pauta-validate";

/* Funil do Instagram · pauta em 3 passos. O 1º (nome, WhatsApp e Instagram) já grava o lead e abre
   o negócio no CRM; o 2º grava a empresa; o 3º traz a história por texto ou por áudio gravado aqui. */

export const Route = createFileRoute("/sua-pauta")({
  head: () => ({
    meta: [
      { title: "Sua empresa usa IA? Conte essa história · IA News" },
      {
        name: "description",
        content:
          "Envie sua pauta para a redação da IA News. Lemos todas e respondemos em até 2 dias úteis.",
      },
      { name: "robots", content: "noindex, follow" },
    ],
  }),
  component: SuaPauta,
});

const ETAPAS = ["Você", "Empresa", "História"];
const CHAVE = "ianews-sua-pauta";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const MAX_SEG = 180;

type Dados = {
  nome: string;
  whatsapp: string;
  instagram: string;
  empresa: string;
  setor: string;
  faturamento: string;
  uso_ia: string;
  descricao: string;
  email: string;
};
const VAZIO: Dados = {
  nome: "",
  whatsapp: "",
  instagram: "",
  empresa: "",
  setor: "",
  faturamento: "",
  uso_ia: "No dia a dia",
  descricao: "",
  email: "",
};

function tipoGravacao(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch {
      /* segue */
    }
  }
  return "";
}

function SuaPauta() {
  const subscribe = useServerFn(subscribeLead);
  const [passo, setPasso] = useState(1);
  const [d, setD] = useState<Dados>(VAZIO);
  const [erros, setErros] = useState<PautaErrors & { audio?: string }>({});
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState("");
  const [modo, setModo] = useState<"Escrever" | "Gravar áudio">("Escrever");
  const [newsletter, setNewsletter] = useState(false);
  const [feito, setFeito] = useState(false);
  const inicio = useRef<{ id: string; token: string } | null>(null);
  const hp = useRef<HTMLInputElement>(null);

  // Gravação de áudio
  const [gravando, setGravando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [audio, setAudio] = useState<{ blob: Blob; url: string } | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const pedacos = useRef<Blob[]>([]);
  const relogio = useRef<number | undefined>(undefined);
  const podeGravar = typeof window !== "undefined" && !!navigator.mediaDevices && !!tipoGravacao();

  useEffect(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem(CHAVE) ?? "null") as {
        id?: string;
        token?: string;
        d?: Dados;
        passo?: number;
      } | null;
      if (s?.id && s.token) inicio.current = { id: s.id, token: s.token };
      if (s?.d) setD({ ...VAZIO, ...s.d });
      if (s?.passo && s.passo > 1 && s.id) setPasso(Math.min(3, s.passo));
    } catch {
      /* sem armazenamento */
    }
    trackCta({ event: "impression", placement: "funil-pauta", variant: "passo-1" });
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    try {
      if (!feito) sessionStorage.setItem(CHAVE, JSON.stringify({ ...inicio.current, d, passo }));
    } catch {
      /* sem armazenamento */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passo]);

  useEffect(() => () => window.clearInterval(relogio.current), []);

  function set<K extends keyof Dados>(k: K, v: Dados[K]) {
    setD((p) => ({ ...p, [k]: v }));
    if ((erros as Record<string, string | undefined>)[k])
      setErros((p) => ({ ...p, [k]: undefined }));
  }

  async function postar(corpo: Record<string, unknown>) {
    const ctx = getLeadContext(null);
    const res = await fetch("/api/public/pauta", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...corpo,
        fluxo: "instagram",
        empresa_site: hp.current?.value ?? "",
        origem_path: "/sua-pauta",
        utm_source: ctx.utmSource ?? "instagram",
        utm_medium: ctx.utmMedium,
        utm_campaign: ctx.utmCampaign,
      }),
    });
    return (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      id?: string;
      token?: string;
      errors?: PautaErrors;
      error?: string;
    };
  }

  async function passo1() {
    const e: PautaErrors = {};
    if (d.nome.trim().length < 3) e.nome = "Informe o nome e o sobrenome.";
    const dig = d.whatsapp.replace(/\D/g, "");
    if (dig.length < 10 || dig.length > 13) e.whatsapp = "Confira o número com DDD.";
    if (Object.keys(e).length) return setErros(e);
    setOcupado(true);
    setFalha("");
    try {
      if (!inicio.current) {
        const j = await postar({
          etapa: "inicio",
          nome: d.nome,
          whatsapp: d.whatsapp,
          instagram: d.instagram,
        });
        if (j.errors) return setErros(j.errors);
        if (j.ok && j.id && j.token) {
          inicio.current = { id: j.id, token: j.token };
          trackCta({ event: "convert", placement: "funil-pauta", variant: "passo-1" });
        }
      }
      setPasso(2);
    } catch {
      setPasso(2);
    } finally {
      setOcupado(false);
    }
  }

  async function passo2() {
    const e: PautaErrors & { faturamento?: string } = {};
    if (!d.empresa.trim()) e.empresa = "Preencha este campo.";
    if (Object.keys(e).length) return setErros(e);
    setOcupado(true);
    try {
      if (inicio.current) {
        await postar({
          etapa: "empresa",
          ...inicio.current,
          empresa: d.empresa,
          setor: d.setor,
          faturamento: d.faturamento,
          uso_ia: d.uso_ia,
        }).catch(() => undefined);
      }
      trackCta({ event: "click", placement: "funil-pauta", variant: "passo-2" });
      setPasso(3);
    } finally {
      setOcupado(false);
    }
  }

  async function gravar() {
    if (gravando) {
      rec.current?.stop();
      return;
    }
    setErros((p) => ({ ...p, audio: undefined }));
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tipo = tipoGravacao();
      const r = new MediaRecorder(stream, tipo ? { mimeType: tipo } : undefined);
      pedacos.current = [];
      r.ondataavailable = (ev) => ev.data.size && pedacos.current.push(ev.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        window.clearInterval(relogio.current);
        setGravando(false);
        const blob = new Blob(pedacos.current, { type: (r.mimeType || tipo).split(";")[0] });
        if (blob.size > 1000) setAudio({ blob, url: URL.createObjectURL(blob) });
      };
      rec.current = r;
      r.start(1000);
      setSegundos(0);
      setGravando(true);
      relogio.current = window.setInterval(() => {
        setSegundos((s) => {
          if (s + 1 >= MAX_SEG) rec.current?.stop();
          return s + 1;
        });
      }, 1000);
    } catch {
      setErros((p) => ({
        ...p,
        audio: "Não conseguimos usar o microfone. Libere o acesso ou escreva a história.",
      }));
    }
  }

  async function enviar() {
    if (ocupado) return;
    const porAudio = modo === "Gravar áudio";
    const e: PautaErrors & { audio?: string } = {};
    if (porAudio && !audio) e.audio = "Grave o áudio antes de enviar (ou escolha Escrever).";
    if (!porAudio && d.descricao.trim().length < 30)
      e.descricao = "Conte um pouco mais (mínimo de 30 caracteres).";
    if (newsletter && !EMAIL_RE.test(d.email.trim()))
      e.email = "Informe o e-mail para a newsletter.";
    if (Object.keys(e).length) return setErros(e);
    setOcupado(true);
    setFalha("");
    try {
      let audioOk = false;
      if (porAudio && audio && inicio.current) {
        const q = new URLSearchParams(inicio.current).toString();
        const up = await fetch(`/api/public/pauta-audio?${q}`, {
          method: "POST",
          headers: { "content-type": audio.blob.type || "audio/webm" },
          body: audio.blob,
        });
        audioOk = up.ok;
        if (!up.ok) {
          const j = (await up.json().catch(() => ({}))) as { error?: string };
          setFalha(
            j.error ?? "Não conseguimos enviar o áudio. Tente de novo ou escreva a história.",
          );
          return;
        }
      }
      const j = await postar({
        ...(inicio.current ?? {}),
        nome: d.nome,
        whatsapp: d.whatsapp,
        instagram: d.instagram,
        empresa: d.empresa,
        setor: d.setor,
        faturamento: d.faturamento,
        uso_ia: d.uso_ia,
        cargo: "",
        site: "",
        linkedin: "",
        link_noticia: "",
        email: newsletter ? d.email.trim() : "",
        descricao: porAudio ? "" : d.descricao,
        audio: porAudio && (audioOk || !inicio.current),
        newsletter,
        consentimento: true,
      });
      if (!j.ok) {
        if (j.errors) setErros(j.errors);
        setFalha(j.error ?? "Confira os campos e tente de novo.");
        return;
      }
      if (newsletter) {
        const ctx = getLeadContext(null);
        await subscribe({
          data: {
            email: d.email.trim().toLowerCase(),
            source: "instagram-pauta",
            placement: "funil-pauta",
            variant: "instagram",
            articleSlug: null,
            path: "/sua-pauta",
            utmSource: ctx.utmSource ?? "instagram",
            utmMedium: ctx.utmMedium,
            utmCampaign: ctx.utmCampaign,
          },
        })
          .then(() => markSubscribed(d.email.trim().toLowerCase()))
          .catch(() => undefined);
      }
      markConverted("pauta");
      trackCta({
        event: "convert",
        placement: "funil-pauta",
        variant: porAudio ? "audio" : "texto",
      });
      try {
        sessionStorage.removeItem(CHAVE);
      } catch {
        /* sem armazenamento */
      }
      setFeito(true);
      window.scrollTo({ top: 0 });
    } catch {
      setFalha("Não conseguimos enviar agora. Tente de novo em instantes.");
    } finally {
      setOcupado(false);
    }
  }

  if (feito) {
    const primeiro = d.nome.trim().split(/\s+/)[0] ?? "";
    return (
      <FunilShell rotulo="Envie sua pauta">
        <FunilOk />
        <h1 className="fn-h2">Pauta recebida{primeiro ? `, ${primeiro}` : ""}!</h1>
        <p className="fn-sub">
          A redação lê todas as pautas e responde em até 2 dias úteis pelo WhatsApp{" "}
          {d.whatsapp ? `(${d.whatsapp})` : ""}, com o formato certo para a sua história.
        </p>
        <FunilCanal
          onClick={() =>
            trackCta({ event: "click", placement: "funil-pauta-pronto", variant: "canal" })
          }
        />
        <p className="fn-fine" style={{ marginTop: 22 }}>
          <Link to="/protagonistas">Ver histórias que a IA News já contou</Link>
        </p>
      </FunilShell>
    );
  }

  const topo =
    passo === 1 ? (
      <div className="fn-col">
        <h1>Sua empresa usa IA? Conte essa história.</h1>
        <p>
          A redação lê todas as pautas e responde em até 2 dias úteis, com o formato certo para a
          sua história.
        </p>
        <p className="fn-prova">1 milhão+ de visualizações em 30 dias nos nossos canais</p>
      </div>
    ) : null;

  const barra =
    passo === 1 ? (
      <>
        <button type="button" className="fn-btn" onClick={() => void passo1()} disabled={ocupado}>
          {ocupado ? "Salvando…" : "Continuar"}
        </button>
        <p className="fn-fine">Leva cerca de 1 minuto</p>
      </>
    ) : (
      <>
        {falha ? (
          <p className="fn-msg" role="alert">
            {falha}
          </p>
        ) : null}
        <div className="fn-acts">
          <button type="button" className="fn-btn line" onClick={() => setPasso(passo - 1)}>
            Voltar
          </button>
          {passo === 2 ? (
            <button
              type="button"
              className="fn-btn"
              onClick={() => void passo2()}
              disabled={ocupado}
            >
              Continuar
            </button>
          ) : (
            <button
              type="button"
              className="fn-btn"
              onClick={() => void enviar()}
              disabled={ocupado || gravando}
            >
              {ocupado ? "Enviando…" : "Enviar pauta"}
            </button>
          )}
        </div>
      </>
    );

  return (
    <FunilShell rotulo="Envie sua pauta" topo={topo} barra={barra}>
      <input
        ref={hp}
        className="fn-hp"
        type="text"
        name="site"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
      />
      <FunilEtapas nomes={ETAPAS} atual={passo} />

      {passo === 1 ? (
        <>
          <FunilCampo
            id="fn-nome"
            rotulo="Seu nome"
            autoComplete="name"
            placeholder="Nome e sobrenome"
            maxLength={160}
            value={d.nome}
            onChange={(e) => set("nome", e.target.value)}
            erro={erros.nome}
          />
          <FunilCampo
            id="fn-whats"
            rotulo="WhatsApp"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="(31) 99999-9999"
            maxLength={16}
            value={d.whatsapp}
            onChange={(e) => set("whatsapp", maskPhone(e.target.value))}
            erro={erros.whatsapp}
            dica="É por aqui que a redação te responde."
          />
          <FunilCampo
            id="fn-insta"
            rotulo="Seu Instagram"
            autoCapitalize="none"
            autoCorrect="off"
            placeholder="@seuperfil"
            maxLength={60}
            value={d.instagram}
            onChange={(e) => set("instagram", e.target.value)}
            erro={erros.instagram}
          />
        </>
      ) : null}

      {passo === 2 ? (
        <>
          <h2 className="fn-h2">Sobre a sua empresa</h2>
          <div className="fn-grid2">
            <FunilCampo
              id="fn-empresa"
              rotulo="Empresa"
              autoComplete="organization"
              placeholder="Nome da empresa"
              maxLength={160}
              value={d.empresa}
              onChange={(e) => set("empresa", e.target.value)}
              erro={erros.empresa}
            />
            <FunilSelect
              id="fn-setor"
              rotulo="Setor"
              valor={d.setor}
              opcoes={SETORES_PAUTA}
              onChange={(v) => set("setor", v)}
            />
          </div>
          <FunilRadios
            nome="faturamento"
            legenda="Faturamento anual"
            opcoes={FATURAMENTOS_PAUTA.map((f) => ({ value: f, label: f }))}
            valor={d.faturamento}
            onChange={(v) => set("faturamento", v)}
          />
          <p className="fn-hint" style={{ marginTop: -8, marginBottom: 16 }}>
            Informação confidencial, usada só pela redação.
          </p>
          <FunilSegmentos
            legenda="Como a empresa usa IA hoje?"
            opcoes={USOS_IA}
            valor={d.uso_ia}
            onChange={(v) => set("uso_ia", v)}
          />
        </>
      ) : null}

      {passo === 3 ? (
        <>
          <h2 className="fn-h2">Conte a história em poucas linhas</h2>
          <p className="fn-sub">O que a empresa faz, como usa IA e que resultado já teve.</p>
          <FunilSegmentos
            opcoes={podeGravar ? ["Escrever", "Gravar áudio"] : ["Escrever"]}
            valor={modo}
            onChange={(v) => setModo(v as typeof modo)}
          />
          {modo === "Escrever" ? (
            <label className="fn-field" htmlFor="fn-historia">
              <span className="fn-lbl">Sua história</span>
              <textarea
                id="fn-historia"
                className={"fn-input" + (erros.descricao ? " bad" : "")}
                maxLength={DESC_MAX}
                placeholder="Ex.: Somos uma rede de clínicas e colocamos um agente de IA no WhatsApp para agendar consultas..."
                value={d.descricao}
                onChange={(e) => set("descricao", e.target.value)}
              />
              {erros.descricao ? (
                <span className="fn-err">{erros.descricao}</span>
              ) : (
                <span className="fn-hint" style={{ textAlign: "right" }}>
                  Não precisa estar perfeito: a redação organiza.
                </span>
              )}
            </label>
          ) : (
            <div className="fn-field">
              <div className="fn-rec">
                {audio && !gravando ? (
                  <>
                    <audio controls src={audio.url} />
                    <button
                      type="button"
                      className="linkish"
                      onClick={() => {
                        URL.revokeObjectURL(audio.url);
                        setAudio(null);
                      }}
                    >
                      Gravar de novo
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={"fn-rec-bt" + (gravando ? " stop" : "")}
                      onClick={() => void gravar()}
                      aria-label={gravando ? "Parar gravação" : "Começar a gravar"}
                    >
                      {gravando ? (
                        <svg viewBox="0 0 24 24" fill="currentColor">
                          <rect x="7" y="7" width="10" height="10" rx="2" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
                          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
                        </svg>
                      )}
                    </button>
                    <p className="fn-rec-t">
                      {gravando ? (
                        <>
                          Gravando{" "}
                          <b>
                            {Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, "0")}
                          </b>{" "}
                          · toque para parar
                        </>
                      ) : (
                        "Toque para gravar. Até 3 minutos."
                      )}
                    </p>
                  </>
                )}
              </div>
              {erros.audio ? <span className="fn-err">{erros.audio}</span> : null}
            </div>
          )}
          <FunilCheck checked={newsletter} onChange={setNewsletter}>
            Quero receber a newsletter das 7h, grátis
          </FunilCheck>
          {newsletter ? (
            <FunilCampo
              id="fn-email"
              rotulo="Seu e-mail"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="voce@empresa.com.br"
              maxLength={254}
              value={d.email}
              onChange={(e) => set("email", e.target.value)}
              erro={erros.email}
            />
          ) : null}
        </>
      ) : null}
    </FunilShell>
  );
}
