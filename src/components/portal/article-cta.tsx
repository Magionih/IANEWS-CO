import { useState } from "react";
import { Link } from "@tanstack/react-router";

import { PortalSubscribeForm, useSubscribed } from "@/components/site/portal-subscribe";
import { useCtaImpression } from "@/hooks/use-cta-impression";
import { trackCta } from "@/lib/cta-tracking";

/* Chamadas de newsletter da matéria no padrão do IANews Portal.
   Mesmos placements de antes (materia-meio, materia-sidebar) + faixa do fim (materia-fim),
   com impressão rastreada e inscrição real via PortalSubscribeForm.
   Somem para quem já assinou, exceto logo depois de assinar ali (para mostrar a confirmação). */

const WHATSAPP_URL = "https://chat.whatsapp.com/Is5edILjICj0D2MMHUmGbL";

function useHideForSubscribed() {
  const subscribed = useSubscribed();
  const [justDone, setJustDone] = useState(false);
  return { hidden: subscribed && !justDone, onDone: () => setJustDone(true) };
}

/** Faixa discreta no meio do texto (placement materia-meio). */
export function ArticleInlineCta({ articleSlug }: { articleSlug: string }) {
  const placement = "materia-meio";
  const ref = useCtaImpression(placement, "inline", articleSlug);
  const { hidden, onDone } = useHideForSubscribed();
  if (hidden) return null;
  return (
    <div className="inline-cta" ref={ref}>
      <p className="t">
        <b>Receba matérias assim no seu e-mail</b>
        Edição diária da IANews, grátis, com a fonte de cada notícia.
      </p>
      <PortalSubscribeForm
        placement={placement}
        button="Assinar"
        articleSlug={articleSlug}
        onDone={onDone}
      />
    </div>
  );
}

/** Cartão lateral: a pauta (que converte ~14%) no lugar da newsletter, que não convertia ali.
 *  Mantém o grupo gratuito do WhatsApp. Placement materia-sidebar-pauta. */
export function ArticleSidePauta({ articleSlug }: { articleSlug: string }) {
  const placement = "materia-sidebar-pauta";
  const ref = useCtaImpression(placement, "card", articleSlug);
  return (
    <div className="box art-side-pauta" ref={ref}>
      <p className="kick">Envie sua pauta</p>
      <h3>Sua empresa usa IA?</h3>
      <p className="t">Conte a história para a redação. É grátis e a resposta sai em até 2 dias.</p>
      <Link className="btn blue" to="/pauta" search={{ materia: articleSlug }}>
        Enviar minha pauta
      </Link>
      <a
        className="wa-link"
        href={WHATSAPP_URL}
        target="_blank"
        rel="noreferrer noopener"
        onClick={() => trackCta({ event: "click", placement, variant: "whatsapp", articleSlug })}
      >
        Entrar no grupo gratuito do WhatsApp
      </a>
    </div>
  );
}
