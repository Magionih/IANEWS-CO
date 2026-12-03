import React from "react";
import {
  Body,
  Column,
  Container,
  Head,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "@react-email/components";

import { CATEGORY_SEO } from "@/lib/categories";
import type {
  NewsletterArticle,
  NewsletterFeature,
  NewsletterRankItem,
} from "@/lib/newsletter-template";

/* Os dois formatos da newsletter da IA News (dez/2026), no mesmo visual do site:
   fundo claro, linhas finas, títulos em fonte de jornal e azul só em editoria e botão.
   - "Edição das 7h": manchete + notícias rápidas + Ranking IA + convites (para todos).
   - "Para quem decide": um caso com números, números da semana e quem está fazendo.
   Os dois se alternam, um por dia. Tudo em tabelas e estilos inline (Gmail, Outlook, Apple Mail). */

export type EdicaoFormato = "7h" | "decide";

export type NumeroDaSemana = { valor: string; texto: string; slug: string };

type Base = {
  label: string;
  siteUrl: string;
  editionDate: string;
  recipientName?: string | null;
  unsubscribeUrl?: string | null;
  /** Link de avaliação de 1 clique, sem o valor no fim (o template acrescenta 1, 2 ou 3). */
  feedbackBase?: string | null;
};

export type Edicao7hProps = Base & {
  feature?: NewsletterFeature | null;
  manchete?: NewsletterArticle | null;
  rapidas: NewsletterArticle[];
  mais: NewsletterArticle[];
  ranking: NewsletterRankItem[];
};

export type DecideProps = Base & {
  caso: NewsletterArticle;
  numeros: NumeroDaSemana[];
  casos: NewsletterArticle[];
  ontem: NewsletterArticle[];
};

const C = {
  ink: "#111418",
  ink2: "#2B303A",
  ink3: "#4A515D",
  mute: "#6B7280",
  rule: "#E4E6EA",
  rule2: "#EEF0F2",
  soft: "#F5F6F8",
  soft2: "#F7F8FA",
  blue: "#1F5EFF",
  blueSoft: "#EEF3FF",
  orange: "#C2410C",
  gold: "#B7791F",
};
const SANS = "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const SERIF = "'Source Serif 4', Georgia, 'Times New Roman', serif";

const catLabel = (c: string) => CATEGORY_SEO[c]?.label ?? c;
const utm = (siteUrl: string, path: string, campaign: string, content: string) =>
  `${siteUrl}${path}${path.includes("?") ? "&" : "?"}utm_source=newsletter&utm_medium=email&utm_campaign=${campaign}&utm_content=${content}`;

const label = {
  fontFamily: SANS,
  fontSize: "11.5px",
  fontWeight: 700,
  letterSpacing: "1px",
  textTransform: "uppercase" as const,
  color: C.ink,
  margin: "0 0 12px",
};
const kick = { ...label, fontSize: "11px", fontWeight: 600, color: C.blue, margin: "0 0 6px" };
const btn = {
  display: "inline-block",
  padding: "13px 22px",
  backgroundColor: C.blue,
  color: "#ffffff",
  borderRadius: "6px",
  fontFamily: SANS,
  fontSize: "15px",
  fontWeight: 600,
  textDecoration: "none",
};
const btnDark = { ...btn, backgroundColor: C.ink, padding: "12px 18px", fontSize: "14px" };
const card = { border: `1px solid ${C.rule}`, borderRadius: "10px" };

function Line({ m = "0" }: { m?: string }) {
  return (
    <div style={{ borderTop: `1px solid ${C.rule}`, margin: m, lineHeight: 0, fontSize: 0 }}>
      &nbsp;
    </div>
  );
}

function Shell({
  preview,
  tag,
  tagDark,
  label: edLabel,
  siteUrl,
  campaign,
  editionDate,
  children,
  unsubscribeUrl,
  forward,
  why,
}: {
  preview: string;
  tag: string;
  tagDark?: boolean;
  label: string;
  siteUrl: string;
  campaign: string;
  editionDate: string;
  children: React.ReactNode;
  unsubscribeUrl?: string | null;
  forward: string;
  why: string;
}) {
  return (
    <Html lang="pt-BR" dir="ltr">
      <Head>
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
      </Head>
      <Preview>{preview}</Preview>
      <Body
        style={{ backgroundColor: C.soft, margin: 0, padding: "18px 0 28px", fontFamily: SANS }}
      >
        <Text
          style={{
            fontFamily: SANS,
            fontSize: "12px",
            color: C.mute,
            textAlign: "center" as const,
            margin: "0 16px 14px",
          }}
        >
          {preview.slice(0, 110)} ·{" "}
          <Link
            href={utm(siteUrl, `/edicao?data=${editionDate}`, campaign, "navegador")}
            style={{ color: C.mute, textDecoration: "underline" }}
          >
            Ver no navegador
          </Link>
        </Text>
        <Container
          style={{
            maxWidth: "600px",
            width: "100%",
            margin: "0 auto",
            backgroundColor: "#ffffff",
            border: `1px solid ${C.rule}`,
            borderRadius: "10px",
            overflow: "hidden",
          }}
        >
          <Section style={{ padding: "22px 32px", borderBottom: `1px solid ${C.rule}` }}>
            <Row>
              <Column>
                <Link href={utm(siteUrl, "/", campaign, "logo")}>
                  <Img
                    src={`${siteUrl}/email/ianews-logo.png`}
                    width="120"
                    height="24"
                    alt="IA News"
                    style={{ display: "block" }}
                  />
                </Link>
              </Column>
              <Column align="right">
                <span
                  style={{
                    fontFamily: SANS,
                    fontSize: "11px",
                    fontWeight: 700,
                    letterSpacing: "1px",
                    textTransform: "uppercase",
                    color: tagDark ? "#ffffff" : C.blue,
                    backgroundColor: tagDark ? C.ink : C.blueSoft,
                    padding: "6px 10px",
                    borderRadius: "4px",
                  }}
                >
                  {tag}
                </span>
                <Text
                  style={{
                    fontFamily: SANS,
                    fontSize: "12.5px",
                    color: C.ink3,
                    margin: "8px 0 0",
                    textAlign: "right" as const,
                  }}
                >
                  {edLabel}
                </Text>
              </Column>
            </Row>
          </Section>
          {children}
        </Container>
        <Section
          style={{
            maxWidth: "600px",
            margin: "0 auto",
            padding: "22px 28px 0",
            textAlign: "center" as const,
          }}
        >
          <Text
            style={{
              fontFamily: SANS,
              fontSize: "13px",
              color: C.ink,
              fontWeight: 600,
              margin: "0 0 6px",
            }}
          >
            {forward}
          </Text>
          <Text
            style={{
              fontFamily: SANS,
              fontSize: "12.5px",
              lineHeight: "1.6",
              color: C.mute,
              margin: "0 0 8px",
            }}
          >
            Quem recebeu de você pode assinar em{" "}
            <Link href={utm(siteUrl, "/7h", campaign, "encaminhar")} style={{ color: C.blue }}>
              ianewsbr.com/7h
            </Link>
            .
          </Text>
          <Text
            style={{
              fontFamily: SANS,
              fontSize: "12.5px",
              lineHeight: "1.6",
              color: C.mute,
              margin: "0 0 8px",
            }}
          >
            <Link href={utm(siteUrl, "/", campaign, "rodape")} style={{ color: C.blue }}>
              Site
            </Link>{" "}
            ·{" "}
            <Link href="https://www.instagram.com/ianews.co/" style={{ color: C.blue }}>
              Instagram
            </Link>{" "}
            ·{" "}
            <Link href="https://chat.whatsapp.com/Is5edILjICj0D2MMHUmGbL" style={{ color: C.blue }}>
              Canal das 7h no WhatsApp
            </Link>{" "}
            ·{" "}
            <Link
              href={utm(siteUrl, "/sua-pauta", campaign, "pauta-rodape")}
              style={{ color: C.blue }}
            >
              Envie sua pauta
            </Link>
          </Text>
          <Text
            style={{
              fontFamily: SANS,
              fontSize: "12px",
              lineHeight: "1.6",
              color: C.mute,
              margin: 0,
            }}
          >
            {why}{" "}
            <Link
              href={unsubscribeUrl ?? `${siteUrl}/newsletter`}
              style={{ color: C.mute, textDecoration: "underline" }}
            >
              Cancelar inscrição
            </Link>
          </Text>
        </Section>
      </Body>
    </Html>
  );
}

function Greeting({ name, line }: { name?: string | null; line: string }) {
  return (
    <Section style={{ padding: "26px 32px 0" }}>
      <Text
        style={{
          fontFamily: SERIF,
          fontSize: "22px",
          fontWeight: 600,
          color: C.ink,
          margin: "0 0 4px",
        }}
      >
        {name ? `Bom dia, ${name}.` : "Bom dia."}
      </Text>
      <Text
        style={{ fontFamily: SANS, fontSize: "15px", lineHeight: "1.55", color: C.ink3, margin: 0 }}
      >
        {line}
      </Text>
    </Section>
  );
}

function Thumb({
  src,
  href,
  w = 104,
  h = 78,
}: {
  src?: string | null;
  href: string;
  w?: number;
  h?: number;
}) {
  if (!src) return null;
  return (
    <Link href={href}>
      <Img
        src={src}
        width={String(w)}
        height={String(h)}
        alt=""
        style={{
          display: "block",
          width: `${w}px`,
          height: `${h}px`,
          objectFit: "cover",
          borderRadius: "4px",
        }}
      />
    </Link>
  );
}

function Feedback({ base }: { base?: string | null }) {
  if (!base) return null;
  const pill = {
    display: "inline-block",
    padding: "9px 14px",
    margin: "0 3px 6px",
    border: `1px solid #D5D9DF`,
    borderRadius: "999px",
    backgroundColor: "#ffffff",
    color: C.ink,
    fontFamily: SANS,
    fontSize: "13.5px",
    textDecoration: "none",
  };
  return (
    <Section
      style={{
        padding: "22px 32px",
        backgroundColor: C.soft2,
        borderTop: `1px solid ${C.rule}`,
        textAlign: "center" as const,
      }}
    >
      <Text
        style={{
          fontFamily: SANS,
          fontSize: "14.5px",
          fontWeight: 600,
          color: C.ink,
          margin: "0 0 4px",
        }}
      >
        Esta edição foi útil?
      </Text>
      <Text style={{ fontFamily: SANS, fontSize: "13.5px", color: C.ink3, margin: "0 0 14px" }}>
        Um clique ajuda a escolher as próximas matérias.
      </Text>
      <Link href={`${base}3`} style={pill}>
        Muito útil
      </Link>
      <Link href={`${base}2`} style={pill}>
        Mais ou menos
      </Link>
      <Link href={`${base}1`} style={pill}>
        Pouco útil
      </Link>
    </Section>
  );
}

function PalcoCard({ siteUrl, campaign }: { siteUrl: string; campaign: string }) {
  return (
    <Section style={{ padding: "0 32px 24px" }}>
      <Section style={{ ...card, padding: "20px 22px" }}>
        <Text style={{ ...label, fontSize: "11px", color: C.orange, margin: "0 0 6px" }}>
          Ao vivo · 16/12 · 19h
        </Text>
        <Text
          style={{
            fontFamily: SERIF,
            fontSize: "19px",
            fontWeight: 600,
            lineHeight: "1.25",
            color: C.ink,
            margin: "0 0 4px",
          }}
        >
          Palco IA News: o Raio-X 2026 da IA nas empresas brasileiras
        </Text>
        <Text style={{ fontFamily: SANS, fontSize: "13.5px", color: C.ink3, margin: "0 0 14px" }}>
          Casos reais, Playbook IA 2027 e gravação por 30 dias.
        </Text>
        <Link href={utm(siteUrl, "/palco", campaign, "palco")} style={btnDark}>
          Garantir vaga
        </Link>
      </Section>
    </Section>
  );
}

function PautaBand({ siteUrl, campaign }: { siteUrl: string; campaign: string }) {
  return (
    <Section style={{ padding: "0 32px 26px" }}>
      <Section style={{ backgroundColor: C.blueSoft, borderRadius: "10px", padding: "18px 22px" }}>
        <Text
          style={{
            fontFamily: SANS,
            fontSize: "14.5px",
            lineHeight: "1.5",
            color: C.ink2,
            margin: "0 0 12px",
          }}
        >
          <b>Sua empresa usa IA?</b> A próxima história pode ser a sua. A redação lê todas as pautas
          e responde em até 2 dias.
        </Text>
        <Link
          href={utm(siteUrl, "/sua-pauta", campaign, "pauta")}
          style={{ ...btn, padding: "11px 16px", fontSize: "14px" }}
        >
          Enviar pauta
        </Link>
      </Section>
    </Section>
  );
}

/* ---------------- 1. Edição das 7h ---------------- */

export function Edicao7h(p: Edicao7hProps) {
  const camp = "edicao-7h";
  const art = (a: NewsletterArticle, c: string) => utm(p.siteUrl, `/materia/${a.slug}`, camp, c);
  const head = p.feature
    ? {
        title: p.feature.title,
        dek: p.feature.dek ?? null,
        why: p.feature.why_it_matters ?? null,
        img: p.feature.image_url ?? null,
        cat: p.feature.category ? catLabel(p.feature.category) : "Destaque",
        href: p.feature.url.startsWith(p.siteUrl)
          ? utm(p.siteUrl, p.feature.url.slice(p.siteUrl.length) || "/", camp, "manchete")
          : p.feature.url,
      }
    : p.manchete
      ? {
          title: p.manchete.title,
          dek: p.manchete.dek,
          why: p.manchete.why_it_matters,
          img: p.manchete.cover_image_url ?? null,
          cat: catLabel(p.manchete.category),
          href: art(p.manchete, "manchete"),
        }
      : null;
  const indice = [head?.title, ...p.rapidas.map((a) => a.title)]
    .filter(Boolean)
    .slice(0, 4) as string[];
  const total = (head ? 1 : 0) + p.rapidas.length + p.mais.length;
  const preview = head
    ? `${head.title}${total > 1 ? ` · e mais ${total - 1} notícias` : ""}`
    : "As notícias de IA de hoje";

  return (
    <Shell
      preview={preview}
      tag="Edição das 7h"
      label={p.label}
      siteUrl={p.siteUrl}
      campaign={camp}
      editionDate={p.editionDate}
      unsubscribeUrl={p.unsubscribeUrl}
      forward="Gostou? Encaminhe para um colega."
      why="Você recebe porque assinou a IA News."
    >
      <Greeting name={p.recipientName} line="O que importa em IA hoje, em 5 minutos de leitura." />

      {indice.length > 1 ? (
        <Section style={{ padding: "18px 32px 0" }}>
          <Section style={{ backgroundColor: C.soft2, borderRadius: "8px", padding: "16px 18px" }}>
            <Text style={{ ...label, margin: "0 0 8px" }}>Nesta edição</Text>
            {indice.map((t, i) => (
              <Text
                key={i}
                style={{
                  fontFamily: SANS,
                  fontSize: "14px",
                  lineHeight: "1.5",
                  color: C.ink2,
                  margin: "0 0 4px",
                }}
              >
                {i + 1}. {t}
              </Text>
            ))}
          </Section>
        </Section>
      ) : null}

      {head ? (
        <Section style={{ padding: "26px 32px 28px" }}>
          <Text style={label}>A manchete</Text>
          {head.img ? (
            <Link href={head.href}>
              <Img
                src={head.img}
                width="536"
                alt=""
                style={{
                  display: "block",
                  width: "100%",
                  maxWidth: "536px",
                  height: "auto",
                  borderRadius: "6px",
                }}
              />
            </Link>
          ) : null}
          <Text style={{ ...kick, margin: "16px 0 8px" }}>{head.cat}</Text>
          <Link href={head.href} style={{ textDecoration: "none" }}>
            <Text
              style={{
                fontFamily: SERIF,
                fontSize: "26px",
                lineHeight: "1.2",
                fontWeight: 600,
                color: C.ink,
                margin: "0 0 10px",
              }}
            >
              {head.title}
            </Text>
          </Link>
          {head.dek ? (
            <Text
              style={{
                fontFamily: SANS,
                fontSize: "15.5px",
                lineHeight: "1.55",
                color: C.ink3,
                margin: "0 0 14px",
              }}
            >
              {head.dek}
            </Text>
          ) : null}
          {head.why ? (
            <Section
              style={{
                backgroundColor: C.blueSoft,
                borderRadius: "8px",
                padding: "14px 16px",
                margin: "0 0 18px",
              }}
            >
              <Text
                style={{
                  fontFamily: SANS,
                  fontSize: "14.5px",
                  lineHeight: "1.55",
                  color: C.ink2,
                  margin: 0,
                }}
              >
                <b>Por que importa:</b> {head.why}
              </Text>
            </Section>
          ) : null}
          <Link href={head.href} style={btn}>
            Ler a matéria completa
          </Link>
        </Section>
      ) : null}

      {p.rapidas.length ? (
        <Section style={{ padding: "0 32px 8px" }}>
          <Line />
          <Text style={{ ...label, margin: "18px 0 4px" }}>Em 5 minutos</Text>
          {p.rapidas.map((a, i) => (
            <Section
              key={a.slug}
              style={{ padding: "16px 0", borderBottom: `1px solid ${C.rule2}` }}
            >
              <Row>
                <Column style={{ width: "30px", verticalAlign: "top" }}>
                  <Text
                    style={{
                      fontFamily: SERIF,
                      fontSize: "22px",
                      fontWeight: 700,
                      color: "#C9CED6",
                      margin: 0,
                      lineHeight: "1",
                    }}
                  >
                    {i + 1}
                  </Text>
                </Column>
                <Column style={{ verticalAlign: "top", paddingRight: "14px" }}>
                  <Text style={kick}>{catLabel(a.category)}</Text>
                  <Link href={art(a, `rapida-${i + 1}`)} style={{ textDecoration: "none" }}>
                    <Text
                      style={{
                        fontFamily: SERIF,
                        fontSize: "17px",
                        fontWeight: 600,
                        lineHeight: "1.3",
                        color: C.ink,
                        margin: "0 0 6px",
                      }}
                    >
                      {a.title}
                    </Text>
                  </Link>
                  {a.dek ? (
                    <Text
                      style={{
                        fontFamily: SANS,
                        fontSize: "13.5px",
                        lineHeight: "1.5",
                        color: C.ink3,
                        margin: 0,
                      }}
                    >
                      {a.dek}
                    </Text>
                  ) : null}
                </Column>
                <Column style={{ width: "104px", verticalAlign: "top" }}>
                  <Thumb src={a.cover_image_url} href={art(a, `rapida-${i + 1}-img`)} />
                </Column>
              </Row>
            </Section>
          ))}
        </Section>
      ) : null}

      {p.mais.length ? (
        <Section style={{ padding: "16px 32px 8px" }}>
          <Text style={{ ...label, margin: "0 0 6px" }}>Mais da IA News</Text>
          {p.mais.map((a, i) => (
            <Text
              key={a.slug}
              style={{
                fontFamily: SANS,
                fontSize: "14.5px",
                lineHeight: "1.45",
                margin: "0",
                padding: "10px 0",
                borderBottom: `1px solid ${C.rule2}`,
              }}
            >
              <span
                style={{
                  fontSize: "11px",
                  fontWeight: 600,
                  letterSpacing: "1px",
                  textTransform: "uppercase",
                  color: C.blue,
                }}
              >
                {catLabel(a.category)}
              </span>
              <br />
              <Link
                href={art(a, `mais-${i + 1}`)}
                style={{ color: C.ink, textDecoration: "none", fontWeight: 600 }}
              >
                {a.title}
              </Link>
            </Text>
          ))}
        </Section>
      ) : null}

      {p.ranking.length ? (
        <Section style={{ padding: "18px 32px 26px" }}>
          <Line m="0 0 18px" />
          <Row>
            <Column>
              <Text style={{ ...label, margin: 0 }}>Ranking IA da semana</Text>
            </Column>
            <Column align="right">
              <Link
                href={utm(p.siteUrl, "/ranking", camp, "ranking")}
                style={{
                  fontFamily: SANS,
                  fontSize: "13px",
                  fontWeight: 600,
                  color: C.blue,
                  textDecoration: "none",
                }}
              >
                Ver ranking completo →
              </Link>
            </Column>
          </Row>
          {p.ranking.map((r) => (
            <Section
              key={r.name}
              style={{ ...card, borderRadius: "8px", padding: "12px 14px", marginTop: "10px" }}
            >
              <Row>
                <Column style={{ width: "28px" }}>
                  <Text
                    style={{
                      fontFamily: SANS,
                      fontSize: "14px",
                      fontWeight: 700,
                      color: C.gold,
                      margin: 0,
                    }}
                  >
                    {r.position}
                  </Text>
                </Column>
                <Column>
                  <Text style={{ fontFamily: SANS, fontSize: "15px", color: C.ink, margin: 0 }}>
                    <b>{r.name}</b>
                    {r.maker ? (
                      <span style={{ fontSize: "13px", color: C.mute }}> · {r.maker}</span>
                    ) : null}
                  </Text>
                </Column>
                <Column align="right" style={{ width: "70px" }}>
                  <Text
                    style={{
                      fontFamily: SANS,
                      fontSize: "18px",
                      fontWeight: 700,
                      color: C.ink,
                      margin: 0,
                    }}
                  >
                    {r.score != null ? r.score.toFixed(2).replace(".", ",") : ""}
                  </Text>
                </Column>
              </Row>
            </Section>
          ))}
        </Section>
      ) : null}

      <PalcoCard siteUrl={p.siteUrl} campaign={camp} />
      <PautaBand siteUrl={p.siteUrl} campaign={camp} />
      <Feedback base={p.feedbackBase} />
    </Shell>
  );
}

/* ---------------- 2. Para quem decide ---------------- */

export function ParaQuemDecide(p: DecideProps) {
  const camp = "para-quem-decide";
  const art = (a: { slug: string }, c: string) => utm(p.siteUrl, `/materia/${a.slug}`, camp, c);
  const caso = p.caso;
  const preview = `${caso.title} · e o que levar para a sua empresa`;
  const numeros = p.numeros.slice(0, 4);

  return (
    <Shell
      preview={preview}
      tag="Para quem decide"
      tagDark
      label={p.label}
      siteUrl={p.siteUrl}
      campaign={camp}
      editionDate={p.editionDate}
      unsubscribeUrl={p.unsubscribeUrl}
      forward="Conhece outro gestor que precisa ler isto? Encaminhe esta edição."
      why="Você recebe porque assinou a IA News."
    >
      <Section style={{ padding: "26px 32px 0" }}>
        <Text
          style={{
            fontFamily: SERIF,
            fontSize: "19px",
            lineHeight: "1.45",
            color: C.ink2,
            margin: 0,
          }}
        >
          {p.recipientName ? `${p.recipientName}, esta` : "Esta"} edição é para quem decide onde a
          empresa coloca dinheiro e gente: um caso com números, o que dá para levar para o seu
          negócio e quem está fazendo.
        </Text>
      </Section>

      <Section style={{ padding: "26px 32px 28px" }}>
        <Text style={label}>O caso da semana</Text>
        {caso.cover_image_url ? (
          <Link href={art(caso, "caso-img")}>
            <Img
              src={caso.cover_image_url}
              width="536"
              alt=""
              style={{
                display: "block",
                width: "100%",
                maxWidth: "536px",
                height: "auto",
                borderRadius: "6px",
              }}
            />
          </Link>
        ) : null}
        <Text style={{ ...kick, margin: "16px 0 8px" }}>{catLabel(caso.category)}</Text>
        <Link href={art(caso, "caso")} style={{ textDecoration: "none" }}>
          <Text
            style={{
              fontFamily: SERIF,
              fontSize: "26px",
              lineHeight: "1.2",
              fontWeight: 600,
              color: C.ink,
              margin: "0 0 10px",
            }}
          >
            {caso.title}
          </Text>
        </Link>
        {caso.dek ? (
          <Text
            style={{
              fontFamily: SANS,
              fontSize: "15.5px",
              lineHeight: "1.55",
              color: C.ink3,
              margin: "0 0 16px",
            }}
          >
            {caso.dek}
          </Text>
        ) : null}
        {caso.why_it_matters ? (
          <Section
            style={{
              backgroundColor: C.soft2,
              borderRadius: "8px",
              padding: "18px 20px",
              margin: "0 0 18px",
            }}
          >
            <Text style={{ ...label, margin: "0 0 8px" }}>O que levar para a sua empresa</Text>
            <Text
              style={{
                fontFamily: SANS,
                fontSize: "14.5px",
                lineHeight: "1.6",
                color: C.ink2,
                margin: 0,
              }}
            >
              {caso.why_it_matters}
            </Text>
          </Section>
        ) : null}
        <Link href={art(caso, "caso-ler")} style={btn}>
          Ler o caso completo
        </Link>
      </Section>

      {numeros.length >= 2 ? (
        <Section style={{ padding: "0 32px 24px" }}>
          <Line m="0 0 18px" />
          <Text style={label}>Os números da semana</Text>
          {[0, 2].map((start) =>
            numeros.slice(start, start + 2).length ? (
              <Row key={start} style={{ marginBottom: "10px" }}>
                {numeros.slice(start, start + 2).map((n, j) => (
                  <Column
                    key={n.slug}
                    style={{
                      width: "50%",
                      verticalAlign: "top",
                      paddingRight: j === 0 ? "5px" : 0,
                      paddingLeft: j === 1 ? "5px" : 0,
                    }}
                  >
                    <Link
                      href={art(n, `numero-${start + j + 1}`)}
                      style={{
                        textDecoration: "none",
                        display: "block",
                        ...card,
                        borderRadius: "8px",
                        padding: "14px 16px",
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: SERIF,
                          fontSize: "24px",
                          fontWeight: 700,
                          color: C.blue,
                          margin: "0 0 4px",
                        }}
                      >
                        {n.valor}
                      </Text>
                      <Text
                        style={{
                          fontFamily: SANS,
                          fontSize: "13px",
                          lineHeight: "1.45",
                          color: C.ink3,
                          margin: 0,
                        }}
                      >
                        {n.texto}
                      </Text>
                    </Link>
                  </Column>
                ))}
              </Row>
            ) : null,
          )}
        </Section>
      ) : null}

      {p.casos.length ? (
        <Section style={{ padding: "0 32px 12px" }}>
          <Line />
          <Text style={{ ...label, margin: "18px 0 4px" }}>Quem está fazendo</Text>
          {p.casos.map((a, i) => (
            <Section
              key={a.slug}
              style={{ padding: "16px 0", borderBottom: `1px solid ${C.rule2}` }}
            >
              <Row>
                <Column style={{ verticalAlign: "top", paddingRight: "14px" }}>
                  <Link href={art(a, `caso-${i + 2}`)} style={{ textDecoration: "none" }}>
                    <Text
                      style={{
                        fontFamily: SERIF,
                        fontSize: "17px",
                        fontWeight: 600,
                        lineHeight: "1.3",
                        color: C.ink,
                        margin: "0 0 6px",
                      }}
                    >
                      {a.title}
                    </Text>
                  </Link>
                  {a.dek ? (
                    <Text
                      style={{
                        fontFamily: SANS,
                        fontSize: "13.5px",
                        lineHeight: "1.5",
                        color: C.ink3,
                        margin: 0,
                      }}
                    >
                      {a.dek}
                    </Text>
                  ) : null}
                </Column>
                <Column style={{ width: "104px", verticalAlign: "top" }}>
                  <Thumb src={a.cover_image_url} href={art(a, `caso-${i + 2}-img`)} />
                </Column>
              </Row>
            </Section>
          ))}
        </Section>
      ) : null}

      <Section style={{ padding: "20px 32px 16px" }}>
        <Section style={{ backgroundColor: C.soft, borderRadius: "10px", padding: "22px 24px" }}>
          <Text style={{ ...label, color: C.ink3, margin: "0 0 6px" }}>Para empresas</Text>
          <Text
            style={{
              fontFamily: SERIF,
              fontSize: "20px",
              fontWeight: 600,
              lineHeight: "1.25",
              color: C.ink,
              margin: "0 0 6px",
            }}
          >
            Quer colocar IA para rodar na sua operação?
          </Text>
          <Text
            style={{
              fontFamily: SANS,
              fontSize: "14px",
              lineHeight: "1.5",
              color: C.ink3,
              margin: "0 0 14px",
            }}
          >
            A IA News ajuda na implementação, na formação da equipe e nos relatórios para a
            liderança.
          </Text>
          <Link href={utm(p.siteUrl, "/empresas", camp, "empresas")} style={btnDark}>
            Falar com a IA News
          </Link>
        </Section>
      </Section>

      <Section style={{ padding: "0 32px 24px" }}>
        <Row>
          <Column style={{ width: "50%", verticalAlign: "top", paddingRight: "5px" }}>
            <Link
              href={utm(p.siteUrl, "/sua-pauta", camp, "pauta")}
              style={{
                textDecoration: "none",
                display: "block",
                ...card,
                borderRadius: "8px",
                padding: "16px",
              }}
            >
              <Text style={{ ...kick, margin: "0 0 6px" }}>Vire notícia</Text>
              <Text
                style={{
                  fontFamily: SANS,
                  fontSize: "15px",
                  fontWeight: 700,
                  lineHeight: "1.35",
                  color: C.ink,
                  margin: "0 0 6px",
                }}
              >
                Conte o caso de IA da sua empresa
              </Text>
              <Text
                style={{
                  fontFamily: SANS,
                  fontSize: "13px",
                  fontWeight: 600,
                  color: C.blue,
                  margin: 0,
                }}
              >
                Enviar pauta →
              </Text>
            </Link>
          </Column>
          <Column style={{ width: "50%", verticalAlign: "top", paddingLeft: "5px" }}>
            <Link
              href={utm(p.siteUrl, "/palco", camp, "palco")}
              style={{
                textDecoration: "none",
                display: "block",
                ...card,
                borderRadius: "8px",
                padding: "16px",
              }}
            >
              <Text style={{ ...kick, color: C.orange, margin: "0 0 6px" }}>Ao vivo · 16/12</Text>
              <Text
                style={{
                  fontFamily: SANS,
                  fontSize: "15px",
                  fontWeight: 700,
                  lineHeight: "1.35",
                  color: C.ink,
                  margin: "0 0 6px",
                }}
              >
                Raio-X 2026 da IA nas empresas
              </Text>
              <Text
                style={{
                  fontFamily: SANS,
                  fontSize: "13px",
                  fontWeight: 600,
                  color: C.blue,
                  margin: 0,
                }}
              >
                Garantir vaga →
              </Text>
            </Link>
          </Column>
        </Row>
      </Section>

      {p.ontem.length ? (
        <Section style={{ padding: "0 32px 20px" }}>
          <Line m="0 0 16px" />
          <Text style={{ ...label, margin: "0 0 6px" }}>Também saiu na IA News</Text>
          {p.ontem.map((a, i) => (
            <Text
              key={a.slug}
              style={{
                fontFamily: SANS,
                fontSize: "14px",
                lineHeight: "1.45",
                margin: 0,
                padding: "9px 0",
                borderBottom: `1px solid ${C.rule2}`,
              }}
            >
              <Link
                href={art(a, `ontem-${i + 1}`)}
                style={{ color: C.ink, textDecoration: "none", fontWeight: 600 }}
              >
                {a.title}
              </Link>
            </Text>
          ))}
        </Section>
      ) : null}

      <Feedback base={p.feedbackBase} />
    </Shell>
  );
}

/* ---------------- números da semana: tirados dos títulos e linhas finas ---------------- */

const UNIDADE = "(?:trilhões|trilhão|bilhões|bilhão|milhões|milhão|mil|tri|bi|mi)(?![a-zà-ú])";
const NUM_RE = new RegExp(
  `((?:R\\$|US\\$|€)\\s?\\d[\\d.,]*(?:\\s?${UNIDADE})?|\\d[\\d.,]*\\s?%|\\d[\\d.,]*\\s${UNIDADE}|\\d{1,3}(?:\\.\\d{3})+)`,
  "i",
);

/** Extrai o primeiro número forte (dinheiro, %, milhares) do título ou da linha fina. */
export function numeroDe(a: NewsletterArticle): NumeroDaSemana | null {
  for (const txt of [a.title, a.dek ?? ""]) {
    const m = txt.match(NUM_RE);
    if (!m) continue;
    const valor = m[1]!.trim().replace(/\s+/g, " ");
    if (/^\d{4}$/.test(valor)) continue; // anos não são números da semana
    const curto = a.title.length > 96 ? `${a.title.slice(0, 93).replace(/\s+\S*$/, "")}…` : a.title;
    return { valor, texto: curto, slug: a.slug };
  }
  return null;
}
