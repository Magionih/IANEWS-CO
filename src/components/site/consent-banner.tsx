import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";

export type ConsentValue = "all" | "essential";

const KEY = "ianews-consent-v1";

type ConsentListener = (v: ConsentValue | null) => void;
const listeners = new Set<ConsentListener>();

export function readConsent(): ConsentValue | null {
  if (typeof window === "undefined") return null;
  const v = window.localStorage.getItem(KEY);
  return v === "all" || v === "essential" ? v : null;
}

function writeConsent(v: ConsentValue) {
  window.localStorage.setItem(KEY, v);
  // Pixel da Meta só envia dados depois do "aceitar todos" (até lá os eventos ficam retidos).
  const fbq = (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq;
  if (typeof fbq === "function") fbq("consent", v === "all" ? "grant" : "revoke");
  listeners.forEach((fn) => fn(v));
}

/** Reactive consent state (null = ainda não decidiu). */
export function useConsent() {
  const [consent, setConsent] = useState<ConsentValue | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setConsent(readConsent());
    setReady(true);
    const fn: ConsentListener = (v) => setConsent(v);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  return { consent, ready };
}

export function openConsentSettings() {
  window.localStorage.removeItem(KEY);
  listeners.forEach((fn) => fn(null));
}

export function ConsentBanner() {
  const { consent, ready } = useConsent();
  const ref = useRef<HTMLDivElement>(null);
  const visivel = ready && !consent;

  // Publica a altura do aviso em --consent-h para as barras fixas (ex.: botão dos funis)
  // ficarem acima dele em vez de escondidas embaixo.
  useEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!visivel || !el) {
      root.style.removeProperty("--consent-h");
      return;
    }
    const medir = () => root.style.setProperty("--consent-h", `${el.offsetHeight}px`);
    medir();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty("--consent-h");
    };
  }, [visivel]);

  if (!visivel) return null;

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Preferências de privacidade e cookies"
      style={{
        position: "fixed",
        insetInline: 0,
        bottom: 0,
        zIndex: 60,
        background: "#fff",
        color: "var(--p-ink)",
        borderTop: "1px solid var(--p-rule)",
        boxShadow: "0 -10px 30px rgba(11,14,19,.08)",
        // Compacto: no celular fica numa faixa baixa e não cobre o formulário nem o botão de compra.
        paddingBlock: "6px calc(6px + env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div
        className="wrap"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "6px 12px",
        }}
      >
        <p
          className="fine"
          style={{
            flex: "1 1 120px",
            margin: 0,
            color: "var(--p-ink-2)",
            fontSize: 12.5,
            lineHeight: 1.35,
          }}
        >
          Cookies de medição só com o seu aceite.{" "}
          <Link to="/termos" hash="cookies">
            Saiba mais
          </Link>
        </p>
        {/* Uma linha só no celular (texto ao lado dos botões): a barra não cobre formulário nem botão. */}
        <div
          className="cb-acts"
          style={{ display: "flex", gap: 6, flex: "0 0 auto", justifyContent: "flex-end" }}
        >
          <button
            type="button"
            className="btn line s"
            style={{ padding: "6px 10px", fontSize: 13 }}
            onClick={() => writeConsent("essential")}
          >
            Só essenciais
          </button>
          <button
            type="button"
            className="btn blue s"
            style={{ padding: "6px 12px", fontSize: 13 }}
            onClick={() => writeConsent("all")}
          >
            Aceitar
          </button>
        </div>
      </div>
    </div>
  );
}
