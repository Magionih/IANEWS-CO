import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { FunilCanal, FunilOk, FunilRadios, FunilSelect, FunilShell } from "@/components/site/funil";
import { markSubscribed } from "@/components/site/portal-subscribe";
import { listRecentArticles } from "@/lib/articles.functions";
import { getLeadContext, trackCta } from "@/lib/cta-tracking";
import {
  MOMENTOS_LEAD,
  OBJETIVOS_LEAD,
  saveLeadQualificacao,
  subscribeLead,
  TEMAS_LEAD,
} from "@/lib/newsletter.functions";

/* Funil do Instagram · newsletter das 7h: e-mail → 3 perguntas → pronto (com o próximo passo
   certo para o perfil: pauta, mídia kit, Palco ou Canal das 7h). */

export const Route = createFileRoute("/7h")({
  loader: async () => {
    const recentes = await listRecentArticles().catch(() => []);
    return { manchetes: recentes.slice(0, 3).map((a) => ({ slug: a.slug, title: a.title })) };
  },
  head: () => ({
    meta: [
      { title: "As notícias de IA que importam, todo dia às 7h · IA News" },
      {
        name: "description",
        content:
          "A newsletter da IA News: 5 minutos de leitura, no seu e-mail, todo dia às 7h. Grátis.",
      },
      { name: "robots", content: "noindex, follow" },
    ],
  }),
  component: Pagina7h,
});

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
type Etapa = "email" | "perfil" | "pronto";

function Pagina7h() {
  const { manchetes } = Route.useLoaderData();
  const subscribe = useServerFn(subscribeLead);
  const qualificar = useServerFn(saveLeadQualificacao);
  const [etapa, setEtapa] = useState<Etapa>("email");
  const [email, setEmail] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [jaAssinava, setJaAssinava] = useState(false);
  const [momento, setMomento] = useState("");
  const [temas, setTemas] = useState<string[]>([]);
  const [objetivo, setObjetivo] = useState("");
  const hp = useRef<HTMLInputElement>(null);
  const abriu = useRef(0);

  useEffect(() => {
    abriu.current = Date.now();
    trackCta({ event: "impression", placement: "funil-7h", variant: "email" });
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [etapa]);

  async function assinar(e?: FormEvent) {
    e?.preventDefault();
    if (enviando) return;
    const valor = email.trim().toLowerCase();
    if (!EMAIL_RE.test(valor) || valor.length > 254) {
      setErro("Confira o e-mail digitado.");
      return;
    }
    if (hp.current?.value) {
      setEtapa("pronto");
      return;
    }
    setErro("");
    setEnviando(true);
    try {
      const ctx = getLeadContext(null);
      const res = await subscribe({
        data: {
          email: valor,
          source: "instagram-7h",
          placement: "funil-7h",
          variant: "instagram",
          articleSlug: null,
          path: ctx.path,
          utmSource: ctx.utmSource ?? "instagram",
          utmMedium: ctx.utmMedium,
          utmCampaign: ctx.utmCampaign,
        },
      });
      markSubscribed(valor);
      trackCta({ event: "convert", placement: "funil-7h", variant: "email", leadEmail: valor });
      setJaAssinava(Boolean(res.alreadySubscribed));
      setEtapa(res.alreadySubscribed ? "pronto" : "perfil");
    } catch (err) {
      setErro(
        err instanceof Error && err.message ? err.message : "Não foi possível assinar agora.",
      );
    } finally {
      setEnviando(false);
    }
  }

  async function concluirPerfil(pular = false) {
    setEtapa("pronto");
    if (pular) {
      trackCta({ event: "click", placement: "funil-7h", variant: "pular" });
      return;
    }
    trackCta({ event: "convert", placement: "funil-7h", variant: `perfil-${momento || "sem"}` });
    try {
      await qualificar({ data: { email, momento, temas, objetivo } });
    } catch {
      /* opcional */
    }
    // Perfil usado pelos pop-ups do site e pela newsletter.
    const mapa: Record<string, string> = {
      socio: "empresario",
      gestor: "executivo",
      especialista: "profissional",
      autonomo: "profissional",
      estudante: "estudante",
    };
    try {
      if (mapa[momento]) localStorage.setItem("ianews_perfil_lead", mapa[momento]!);
    } catch {
      /* sem armazenamento */
    }
  }

  if (etapa === "perfil") {
    const temPerfil = Boolean(momento || temas.length || objetivo);
    return (
      <FunilShell
        direita={
          <button type="button" className="fn-top-r" onClick={() => void concluirPerfil(true)}>
            Pular
          </button>
        }
        barra={
          <button type="button" className="fn-btn" onClick={() => void concluirPerfil(!temPerfil)}>
            {temPerfil ? "Concluir" : "Pular por agora"}
          </button>
        }
      >
        <ol className="fn-steps" aria-label="Etapa 2 de 2">
          <li className="done">
            <i aria-hidden="true" />
            <span>Inscrição confirmada</span>
          </li>
          <li className="on">
            <i aria-hidden="true" />
            <span>Etapa 2 de 2</span>
          </li>
        </ol>
        <h1 className="fn-h2">Personalize a sua edição</h1>
        <p className="fn-sub">
          Três respostas e a newsletter passa a trazer primeiro o que importa pra você.
        </p>
        <FunilRadios
          nome="momento"
          legenda="Qual é o seu momento profissional?"
          opcoes={MOMENTOS_LEAD}
          valor={momento}
          onChange={setMomento}
        />
        <div className="fn-field">
          <span className="fn-lbl">
            Quais temas você quer acompanhar? <small>Marque quantos quiser</small>
          </span>
          <div className="fn-chips">
            {TEMAS_LEAD.map((t) => {
              const on = temas.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  className={on ? "on" : undefined}
                  onClick={() => setTemas((v) => (on ? v.filter((x) => x !== t) : [...v, t]))}
                >
                  {on ? "✓ " : ""}
                  {t}
                </button>
              );
            })}
          </div>
        </div>
        <FunilSelect
          id="fn-objetivo"
          rotulo="Qual é o seu principal objetivo com IA agora?"
          valor={objetivo}
          opcoes={OBJETIVOS_LEAD}
          onChange={setObjetivo}
        />
      </FunilShell>
    );
  }

  if (etapa === "pronto") {
    const empresa = momento === "socio" || objetivo === "Implantar IA na minha empresa";
    const vende = objetivo === "Vender ou criar soluções de IA";
    const soNovidades = objetivo === "Só acompanhar as novidades";
    return (
      <FunilShell>
        <FunilOk />
        <h1 className="fn-h2">
          {jaAssinava
            ? "Você já está na lista!"
            : "Pronto! Sua primeira edição chega amanhã às 7h."}
        </h1>
        <p className="fn-sub">
          {jaAssinava
            ? "A próxima edição chega no seu e-mail às 7h."
            : "Se não aparecer na caixa de entrada, olhe em Promoções e arraste para Principal."}
        </p>

        {soNovidades ? (
          <FunilCanal
            destaque
            onClick={() =>
              trackCta({ event: "click", placement: "funil-7h-pronto", variant: "canal" })
            }
          />
        ) : (
          <>
            {empresa ? (
              <div className="fn-card">
                <p className="fn-kick">Para quem tem empresa</p>
                <h3>Sua empresa usa IA? Conte essa história.</h3>
                <p>A redação lê todas as pautas e responde em até 2 dias úteis. É grátis.</p>
                <Link
                  className="fn-btn"
                  to="/sua-pauta"
                  onClick={() =>
                    trackCta({ event: "click", placement: "funil-7h-pronto", variant: "pauta" })
                  }
                >
                  Enviar minha pauta
                </Link>
              </div>
            ) : vende ? (
              <div className="fn-card">
                <p className="fn-kick">Para quem vende IA</p>
                <h3>Fale com quem decide sobre IA nas empresas</h3>
                <p>Receba o mídia kit da IA News com os formatos e as vagas do mês.</p>
                <Link
                  className="fn-btn"
                  to="/midia-kit"
                  onClick={() =>
                    trackCta({ event: "click", placement: "funil-7h-pronto", variant: "midia-kit" })
                  }
                >
                  Quero o mídia kit
                </Link>
              </div>
            ) : (
              <div className="fn-card">
                <p className="fn-kick">Para quem quer crescer na carreira</p>
                <h3>Palco IA News · 16/12</h3>
                <p>Workshop ao vivo e online, com quem já usa IA no dia a dia das empresas.</p>
                <Link
                  className="fn-btn"
                  to="/palco"
                  onClick={() =>
                    trackCta({ event: "click", placement: "funil-7h-pronto", variant: "palco" })
                  }
                >
                  Ver o Palco
                </Link>
              </div>
            )}
            <FunilCanal
              onClick={() =>
                trackCta({ event: "click", placement: "funil-7h-pronto", variant: "canal" })
              }
            />
          </>
        )}
        <p className="fn-fine" style={{ marginTop: 22 }}>
          <Link to="/">Ir para o portal IA News</Link>
        </p>
      </FunilShell>
    );
  }

  return (
    <FunilShell
      rotulo="Edição das 7h"
      barra={
        <>
          <button type="submit" form="fn-7h" className="fn-btn" disabled={enviando}>
            {enviando ? "Enviando…" : "Quero receber"}
          </button>
          <p className="fn-fine">
            Ao assinar, você aceita a <Link to="/termos">política de privacidade</Link>.
          </p>
        </>
      }
    >
      <p className="fn-kick">Que bom ter você aqui</p>
      <h1 className="fn-h1">As notícias de IA que importam, todo dia às 7h.</h1>
      <p className="fn-sub">Em 5 minutos de leitura, no seu e-mail. Grátis.</p>
      <form id="fn-7h" onSubmit={assinar} noValidate>
        <input
          ref={hp}
          className="fn-hp"
          type="text"
          name="site"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
        />
        <label className="fn-field" htmlFor="fn-email">
          <span className="fn-lbl">Seu melhor e-mail</span>
          <input
            id="fn-email"
            className={"fn-input" + (erro ? " bad" : "")}
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="voce@email.com"
            maxLength={254}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (erro) setErro("");
            }}
          />
          {erro ? (
            <span className="fn-err" role="alert">
              {erro}
            </span>
          ) : (
            <span className="fn-hint">
              Depois, 3 perguntas rápidas para a edição ter a sua cara. Leva 20 segundos.
            </span>
          )}
        </label>
      </form>
      <div className="fn-pills" aria-hidden="true">
        <span>Chega às 7h</span>
        <span>5 min de leitura</span>
        <span>Sai com 1 clique</span>
      </div>
      {manchetes.length ? (
        <div className="fn-amostra">
          <p>Assim chega no seu e-mail</p>
          <ol>
            {manchetes.map((m) => (
              <li key={m.slug}>{m.title}</li>
            ))}
          </ol>
        </div>
      ) : null}
    </FunilShell>
  );
}
