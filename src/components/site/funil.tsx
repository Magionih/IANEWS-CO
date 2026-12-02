import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import logoWhite from "@/assets/ianews-logo-white.png";

/* Páginas do funil do Instagram (/7h, /sua-pauta, /midia-kit): tela única, focada, no padrão
   de app. Topo escuro com a marca, conteúdo em coluna estreita e o botão principal fixo embaixo. */

export const CANAL_WHATSAPP = "https://chat.whatsapp.com/Is5edILjICj0D2MMHUmGbL";

export function FunilShell({
  rotulo,
  direita,
  topo,
  barra,
  children,
}: {
  rotulo?: string;
  direita?: ReactNode;
  topo?: ReactNode;
  barra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="fn">
      <header className="fn-top">
        <div className="fn-col fn-top-in">
          <Link to="/" className="fn-logo" aria-label="IANews, página inicial">
            <img src={logoWhite} alt="IANews" width={795} height={160} />
          </Link>
          {direita ?? (rotulo ? <span className="fn-top-r">{rotulo}</span> : null)}
        </div>
      </header>
      {topo ? <div className="fn-hero">{topo}</div> : null}
      <main id="main" className="fn-main">
        <div className="fn-col">{children}</div>
      </main>
      {barra ? (
        <div className="fn-bar">
          <div className="fn-col">{barra}</div>
        </div>
      ) : null}
    </div>
  );
}

/** Barra de etapas: "1 · Você ✓  2 · Empresa  3 · História". */
export function FunilEtapas({ nomes, atual }: { nomes: string[]; atual: number }) {
  return (
    <ol className="fn-steps" aria-label={`Etapa ${atual} de ${nomes.length}`}>
      {nomes.map((n, i) => {
        const k = i + 1;
        const cls = k === atual ? "on" : k < atual ? "done" : undefined;
        return (
          <li key={n} className={cls} aria-current={k === atual ? "step" : undefined}>
            <i aria-hidden="true" />
            <span>
              {k} · {n}
              {k < atual ? " ✓" : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Lista de opções de escolha única, em cartão (rádios). */
export function FunilRadios({
  nome,
  legenda,
  opcoes,
  valor,
  onChange,
  erro,
}: {
  nome: string;
  legenda: ReactNode;
  opcoes: readonly { value: string; label: string }[];
  valor: string;
  onChange: (v: string) => void;
  erro?: string;
}) {
  return (
    <fieldset className="fn-field" data-campo={nome}>
      <legend className="fn-lbl">{legenda}</legend>
      <div className={"fn-radios" + (erro ? " bad" : "")} role="radiogroup">
        {opcoes.map((o) => (
          <label key={o.value} className={valor === o.value ? "on" : undefined}>
            <input
              type="radio"
              name={nome}
              value={o.value}
              checked={valor === o.value}
              onChange={() => onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {erro ? <span className="fn-err">{erro}</span> : null}
    </fieldset>
  );
}

/** Controle segmentado (2 ou 3 opções lado a lado). */
export function FunilSegmentos({
  legenda,
  opcoes,
  valor,
  onChange,
}: {
  legenda?: ReactNode;
  opcoes: readonly string[];
  valor: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="fn-field">
      {legenda ? <span className="fn-lbl">{legenda}</span> : null}
      <div className="fn-seg" role="radiogroup">
        {opcoes.map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={valor === o}
            className={valor === o ? "on" : undefined}
            onClick={() => onChange(o)}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FunilSelect({
  id,
  rotulo,
  valor,
  opcoes,
  onChange,
  placeholder = "Selecione",
  erro,
}: {
  id: string;
  rotulo: string;
  valor: string;
  opcoes: readonly string[];
  onChange: (v: string) => void;
  placeholder?: string;
  erro?: string;
}) {
  return (
    <label className="fn-field" htmlFor={id}>
      <span className="fn-lbl">{rotulo}</span>
      <select
        id={id}
        className={"fn-input fn-select" + (erro ? " bad" : "")}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{placeholder}</option>
        {opcoes.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      {erro ? <span className="fn-err">{erro}</span> : null}
    </label>
  );
}

export function FunilCampo({
  id,
  rotulo,
  dica,
  erro,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  rotulo: string;
  dica?: string;
  erro?: string;
}) {
  return (
    <label className="fn-field" htmlFor={id}>
      <span className="fn-lbl">{rotulo}</span>
      <input
        id={id}
        className={"fn-input" + (erro ? " bad" : "")}
        aria-invalid={erro ? true : undefined}
        {...rest}
      />
      {erro ? (
        <span className="fn-err">{erro}</span>
      ) : dica ? (
        <span className="fn-hint">{dica}</span>
      ) : null}
    </label>
  );
}

export function FunilCheck({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="fn-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function FunilOk() {
  return (
    <span className="fn-ok" aria-hidden="true">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
        <path
          d="m5 12.5 4.5 4.5L19 7.5"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** Linha do Canal das 7h no WhatsApp (destaque azul ou discreta). */
export function FunilCanal({
  destaque = false,
  onClick,
}: {
  destaque?: boolean;
  onClick?: () => void;
}) {
  return (
    <a
      className={"fn-wa" + (destaque ? " hot" : "")}
      href={CANAL_WHATSAPP}
      target="_blank"
      rel="noreferrer noopener"
      onClick={onClick}
    >
      <span className="fn-wa-ic" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M4 20l1.3-3.8A8 8 0 1 1 8 19.1z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className="fn-wa-t">
        <b>Canal das 7h no WhatsApp</b>
        <small>As matérias do dia, também no celular</small>
      </span>
      <span className="fn-wa-cta">Entrar</span>
    </a>
  );
}
