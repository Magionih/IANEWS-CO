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
import type { TemplateEntry } from "./registry";

/* Boas-vindas da newsletter (dez/2026), no visual do site e das edições.
   A inscrição já vale: o botão "Sim, quero receber" confirma o e-mail (marca confirmed_at e ajuda a
   entrega) e "Não quero receber e-mails" descadastra na hora. Mostra o valor da IA News, os dois
   formatos, as mais lidas da semana e como não cair no spam, com assinatura do fundador. */

const SITE = "https://ianewsbr.com";

export type WelcomeArticle = {
  slug: string;
  title: string;
  category: string;
  cover_image_url: string | null;
};

interface Props {
  name?: string;
  origin?: string;
  confirmUrl?: string;
  unsubscribeUrl?: string;
  articles?: WelcomeArticle[];
  totalArticles?: number;
}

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
};
const SANS = "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const SERIF = "'Source Serif 4', Georgia, 'Times New Roman', serif";
const CATS: Record<string, string> = {
  brasil: "IA no Brasil",
  startup: "Startups",
  bigtech: "Big Tech",
  mercado: "Mercado",
  ferramentas: "Ferramentas",
  generativa: "IA Generativa",
  global: "Global",
  pesquisa: "Pesquisa",
  regulacao: "Regulação",
};
const utm = (path: string, content: string) =>
  `${SITE}${path}${path.includes("?") ? "&" : "?"}utm_source=email&utm_medium=email&utm_campaign=boas-vindas&utm_content=${content}`;

const label = {
  fontFamily: SANS,
  fontSize: "11.5px",
  fontWeight: 700,
  letterSpacing: "1px",
  textTransform: "uppercase" as const,
  color: C.ink,
  margin: "0 0 12px",
};
const btn = {
  display: "inline-block",
  padding: "16px 30px",
  backgroundColor: C.blue,
  color: "#ffffff",
  borderRadius: "8px",
  fontFamily: SANS,
  fontSize: "17px",
  fontWeight: 700,
  textDecoration: "none",
};
const line = { borderTop: `1px solid ${C.rule}`, margin: "0 0 18px", lineHeight: 0, fontSize: 0 };
const pill = {
  display: "inline-block",
  margin: "0 6px 8px 0",
  padding: "7px 12px",
  fontFamily: SANS,
  fontSize: "13px",
  color: C.ink,
  backgroundColor: "#ffffff",
  border: "1px solid #DDE0E5",
  borderRadius: "999px",
  textDecoration: "none",
};

function Passo({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <Row style={{ marginBottom: "10px" }}>
      <Column style={{ width: "40px", verticalAlign: "top" }}>
        <div
          style={{
            width: "30px",
            height: "30px",
            lineHeight: "30px",
            borderRadius: "15px",
            backgroundColor: C.blueSoft,
            color: C.blue,
            fontFamily: SANS,
            fontWeight: 700,
            fontSize: "14px",
            textAlign: "center" as const,
          }}
        >
          {n}
        </div>
      </Column>
      <Column style={{ verticalAlign: "top" }}>
        <Text
          style={{
            fontFamily: SANS,
            fontSize: "14.5px",
            lineHeight: "1.5",
            color: C.ink2,
            margin: "4px 0 0",
          }}
        >
          {children}
        </Text>
      </Column>
    </Row>
  );
}

const Email = ({ name, origin, confirmUrl, unsubscribeUrl, articles = [], totalArticles }: Props) => {
  const convite = origin === "prospeccao";
  const confirm = confirmUrl ?? `${SITE}/newsletter`;
  const unsub = unsubscribeUrl ?? `${SITE}/newsletter`;
  const total =
    totalArticles && totalArticles > 50 ? `${Math.floor(totalArticles / 10) * 10}+` : "440+";
  return (
    <Html lang="pt-BR" dir="ltr">
      <Head>
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
      </Head>
      <Preview>
        {convite
          ? "Um convite para receber a IA explicada para quem decide, todo dia às 7h. Você escolhe."
          : "Confirme em 1 clique e receba a IA explicada no seu e-mail, todo dia às 7h."}
      </Preview>
      <Body
        style={{ backgroundColor: C.soft, margin: 0, padding: "18px 0 28px", fontFamily: SANS }}
      >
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
                <Link href={utm("/", "logo")}>
                  <Img
                    src={`${SITE}/email/ianews-logo.png`}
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
                    color: C.blue,
                    backgroundColor: C.blueSoft,
                    padding: "6px 10px",
                    borderRadius: "4px",
                  }}
                >
                  Boas-vindas
                </span>
              </Column>
            </Row>
          </Section>

          <Section style={{ padding: "36px 32px 30px", textAlign: "center" as const }}>
            <Text style={{ ...label, color: C.blue, margin: "0 0 10px" }}>
              {convite ? "Convite da IA News" : "Sua inscrição está feita"}
            </Text>
            <Text
              style={{
                fontFamily: SERIF,
                fontSize: "30px",
                lineHeight: "1.18",
                fontWeight: 600,
                color: C.ink,
                margin: "0 0 14px",
              }}
            >
              {name ? `${name}, confirme em 1 clique` : "Confirme em 1 clique"} e receba a IA
              explicada no seu e-mail, todo dia às 7h.
            </Text>
            <Text
              style={{
                fontFamily: SANS,
                fontSize: "16px",
                lineHeight: "1.55",
                color: C.ink3,
                margin: "0 auto 26px",
                maxWidth: "470px",
              }}
            >
              {convite
                ? "Como a sua empresa já trocou e-mails com a IA News, queremos te convidar para a nossa newsletter: as notícias de IA que importam para quem decide, em 5 minutos. Se não fizer sentido, um clique em \"não quero receber\" e você sai na hora."
                : "Confirmar mostra para o seu e-mail que você quer a IA News. É assim que a newsletter chega na caixa de entrada, e não no spam."}
            </Text>
            <Link href={confirm} style={btn}>
              Sim, quero receber
            </Link>
            <Text
              style={{ fontFamily: SANS, fontSize: "13.5px", color: C.mute, margin: "16px 0 0" }}
            >
              {convite ? "Prefere não receber?" : "Não foi você ou mudou de ideia?"}{" "}
              <Link href={unsub} style={{ color: C.ink3, textDecoration: "underline" }}>
                Não quero receber e-mails
              </Link>
            </Text>
          </Section>

          <Section style={{ padding: "0 32px 28px" }}>
            <Row style={{ border: `1px solid ${C.rule}`, borderRadius: "10px" }}>
              {[
                ["5 min", "de leitura por edição"],
                [total, "matérias sobre IA no Brasil e no mundo"],
                ["1 mi+", "visualizações em 30 dias"],
              ].map(([v, t], i) => (
                <Column
                  key={v}
                  style={{
                    width: "33%",
                    padding: "16px 10px",
                    textAlign: "center" as const,
                    borderLeft: i ? `1px solid ${C.rule}` : undefined,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: SERIF,
                      fontSize: "24px",
                      fontWeight: 700,
                      color: C.ink,
                      margin: "0 0 2px",
                    }}
                  >
                    {v}
                  </Text>
                  <Text
                    style={{
                      fontFamily: SANS,
                      fontSize: "12.5px",
                      lineHeight: "1.4",
                      color: C.ink3,
                      margin: 0,
                    }}
                  >
                    {t}
                  </Text>
                </Column>
              ))}
            </Row>
          </Section>

          <Section style={{ padding: "0 32px 28px" }}>
            <div style={line}>&nbsp;</div>
            <Text style={label}>O que você vai receber</Text>
            <Row>
              <Column style={{ width: "50%", verticalAlign: "top", paddingRight: "5px" }}>
                <Section
                  style={{ border: `1px solid ${C.rule}`, borderRadius: "10px", padding: "18px" }}
                >
                  <span
                    style={{
                      fontFamily: SANS,
                      fontSize: "10.5px",
                      fontWeight: 700,
                      letterSpacing: "1px",
                      textTransform: "uppercase",
                      color: C.blue,
                      backgroundColor: C.blueSoft,
                      padding: "5px 8px",
                      borderRadius: "4px",
                    }}
                  >
                    Edição das 7h
                  </span>
                  <Text
                    style={{
                      fontFamily: SERIF,
                      fontSize: "18px",
                      fontWeight: 600,
                      lineHeight: "1.25",
                      color: C.ink,
                      margin: "12px 0 6px",
                    }}
                  >
                    O que importa em IA, antes do café
                  </Text>
                  <Text
                    style={{
                      fontFamily: SANS,
                      fontSize: "13.5px",
                      lineHeight: "1.5",
                      color: C.ink3,
                      margin: 0,
                    }}
                  >
                    A manchete do dia com o porquê de importar, as notícias rápidas e o Ranking IA
                    da semana.
                  </Text>
                </Section>
              </Column>
              <Column style={{ width: "50%", verticalAlign: "top", paddingLeft: "5px" }}>
                <Section
                  style={{ border: `1px solid ${C.rule}`, borderRadius: "10px", padding: "18px" }}
                >
                  <span
                    style={{
                      fontFamily: SANS,
                      fontSize: "10.5px",
                      fontWeight: 700,
                      letterSpacing: "1px",
                      textTransform: "uppercase",
                      color: "#ffffff",
                      backgroundColor: C.ink,
                      padding: "5px 8px",
                      borderRadius: "4px",
                    }}
                  >
                    Para quem decide
                  </span>
                  <Text
                    style={{
                      fontFamily: SERIF,
                      fontSize: "18px",
                      fontWeight: 600,
                      lineHeight: "1.25",
                      color: C.ink,
                      margin: "12px 0 6px",
                    }}
                  >
                    Um caso real, com números
                  </Text>
                  <Text
                    style={{
                      fontFamily: SANS,
                      fontSize: "13.5px",
                      lineHeight: "1.5",
                      color: C.ink3,
                      margin: 0,
                    }}
                  >
                    Como empresas brasileiras usam IA para vender e crescer, e o que dá para levar
                    para o seu negócio.
                  </Text>
                </Section>
              </Column>
            </Row>
            <Text
              style={{
                fontFamily: SANS,
                fontSize: "13px",
                color: C.mute,
                textAlign: "center" as const,
                margin: "12px 0 0",
              }}
            >
              Um formato por dia, sempre às 7h. Grátis, e você cancela quando quiser.
            </Text>
          </Section>

          {articles.length ? (
            <Section style={{ padding: "0 32px 12px" }}>
              <div style={line}>&nbsp;</div>
              <Text style={{ ...label, margin: "0 0 4px" }}>
                Comece por aqui: as mais lidas da semana
              </Text>
              {articles.slice(0, 3).map((a, i) => (
                <Section
                  key={a.slug}
                  style={{ padding: "16px 0", borderBottom: `1px solid ${C.rule2}` }}
                >
                  <Row>
                    <Column style={{ verticalAlign: "top", paddingRight: "14px" }}>
                      <Text
                        style={{
                          fontFamily: SANS,
                          fontSize: "11px",
                          fontWeight: 600,
                          letterSpacing: "1px",
                          textTransform: "uppercase",
                          color: C.blue,
                          margin: "0 0 5px",
                        }}
                      >
                        {CATS[a.category] ?? a.category}
                      </Text>
                      <Link
                        href={utm(`/materia/${a.slug}`, `mais-lida-${i + 1}`)}
                        style={{ textDecoration: "none" }}
                      >
                        <Text
                          style={{
                            fontFamily: SERIF,
                            fontSize: "17px",
                            fontWeight: 600,
                            lineHeight: "1.3",
                            color: C.ink,
                            margin: 0,
                          }}
                        >
                          {a.title}
                        </Text>
                      </Link>
                    </Column>
                    {a.cover_image_url ? (
                      <Column style={{ width: "104px", verticalAlign: "top" }}>
                        <Link href={utm(`/materia/${a.slug}`, `mais-lida-${i + 1}-img`)}>
                          <Img
                            src={a.cover_image_url}
                            width="104"
                            height="78"
                            alt=""
                            style={{
                              display: "block",
                              width: "104px",
                              height: "78px",
                              objectFit: "cover",
                              borderRadius: "4px",
                            }}
                          />
                        </Link>
                      </Column>
                    ) : null}
                  </Row>
                </Section>
              ))}
            </Section>
          ) : null}

          <Section style={{ padding: "20px 32px 28px" }}>
            <Section
              style={{ backgroundColor: C.soft2, borderRadius: "10px", padding: "22px 24px" }}
            >
              <Text style={{ ...label, margin: "0 0 8px" }}>O que é a IA News</Text>
              <Text
                style={{
                  fontFamily: SERIF,
                  fontSize: "17px",
                  lineHeight: "1.5",
                  color: C.ink2,
                  margin: "0 0 14px",
                }}
              >
                Uma redação brasileira que acompanha a corrida da IA para quem decide: as notícias
                que importam, as empresas e as pessoas por trás delas, em português e sem jargão.
              </Text>
              <Link href={utm("/", "portal")} style={pill}>
                Portal ianewsbr.com
              </Link>
              <Link href={utm("/ranking", "ranking")} style={pill}>
                Ranking IA
              </Link>
              <Link href={utm("/lista100", "lista100")} style={pill}>
                Lista IA News 100
              </Link>
              <Link href={utm("/palco", "palco")} style={pill}>
                Palco IA News
              </Link>
              <Link href="https://www.instagram.com/ianews.co/" style={pill}>
                Instagram @ianews.co
              </Link>
            </Section>
          </Section>

          <Section style={{ padding: "0 32px 28px" }}>
            <div style={line}>&nbsp;</div>
            <Text style={label}>Para nunca perder uma edição</Text>
            <Passo n={1}>
              Adicione <b>news@ianewsbr.com</b> aos seus contatos.
            </Passo>
            <Passo n={2}>
              No Gmail, se este e-mail caiu em Promoções, arraste para <b>Principal</b>.
            </Passo>
            <Passo n={3}>
              Responda este e-mail com <b>o que você quer aprender sobre IA</b>. A gente lê todos e
              usa nas próximas pautas.
            </Passo>
            <Link
              href="https://chat.whatsapp.com/Is5edILjICj0D2MMHUmGbL"
              style={{
                display: "block",
                marginTop: "18px",
                padding: "14px 16px",
                border: `1px solid ${C.rule}`,
                borderRadius: "10px",
                textDecoration: "none",
              }}
            >
              <Text
                style={{
                  fontFamily: SANS,
                  fontSize: "15px",
                  fontWeight: 700,
                  color: C.ink,
                  margin: "0 0 2px",
                }}
              >
                Canal das 7h no WhatsApp{" "}
                <span style={{ color: C.blue, fontSize: "14px" }}>· Entrar →</span>
              </Text>
              <Text style={{ fontFamily: SANS, fontSize: "13px", color: C.mute, margin: 0 }}>
                As matérias do dia também no celular
              </Text>
            </Link>
          </Section>

          <Section
            style={{
              padding: "28px 32px 32px",
              borderTop: `1px solid ${C.rule}`,
              textAlign: "center" as const,
            }}
          >
            <Text
              style={{
                fontFamily: SERIF,
                fontSize: "20px",
                fontWeight: 600,
                color: C.ink,
                margin: "0 0 6px",
              }}
            >
              Confirma para a gente?
            </Text>
            <Text
              style={{ fontFamily: SANS, fontSize: "14.5px", color: C.ink3, margin: "0 0 18px" }}
            >
              Um clique e a próxima edição chega direto na sua caixa de entrada.
            </Text>
            <Link href={confirm} style={{ ...btn, padding: "15px 28px", fontSize: "16px" }}>
              Sim, quero receber
            </Link>
            <Text style={{ fontFamily: SANS, fontSize: "13px", color: C.mute, margin: "14px 0 0" }}>
              <Link href={unsub} style={{ color: C.mute, textDecoration: "underline" }}>
                Não quero receber e-mails
              </Link>
            </Text>
          </Section>

          <Section
            style={{
              padding: "22px 32px",
              backgroundColor: C.soft2,
              borderTop: `1px solid ${C.rule}`,
            }}
          >
            <Text
              style={{
                fontFamily: SERIF,
                fontSize: "16px",
                fontStyle: "italic",
                lineHeight: "1.5",
                color: C.ink2,
                margin: "0 0 4px",
              }}
            >
              “Obrigado por chegar até aqui. A ideia é simples: cinco minutos por dia para você
              entender a IA melhor do que a maioria.”
            </Text>
            <Text style={{ fontFamily: SANS, fontSize: "13.5px", color: C.ink3, margin: 0 }}>
              <b style={{ color: C.ink }}>Henrique Magioni</b>, fundador da IA News
            </Text>
          </Section>
        </Container>
        <Text
          style={{
            fontFamily: SANS,
            fontSize: "12px",
            lineHeight: "1.6",
            color: C.mute,
            textAlign: "center" as const,
            margin: "22px auto 0",
            maxWidth: "520px",
            padding: "0 20px",
          }}
        >
          {convite
            ? "Você recebeu este convite porque a sua empresa já trocou e-mails com a IA News. Para não receber mais nada, clique em "
            : "Você recebeu este e-mail porque se inscreveu na IA News em ianewsbr.com. Se não foi você, clique em "}
          <Link href={unsub} style={{ color: C.mute, textDecoration: "underline" }}>
            não quero receber e-mails
          </Link>
          .
        </Text>
      </Body>
    </Html>
  );
};

export const template = {
  component: Email,
  subject: (d: Record<string, unknown>) =>
    d.origin === "prospeccao"
      ? d.name
        ? `${d.name}, a IA explicada para quem decide, todo dia às 7h`
        : "A IA explicada para quem decide, todo dia às 7h"
      : d.name
      ? `${d.name}, confirme sua inscrição na IA News (1 clique)`
      : "Confirme sua inscrição na IA News (1 clique)",
  displayName: "Boas-vindas ao lead",
  previewData: {
    name: "Ana",
    origin: "site",
    confirmUrl: `${SITE}/confirmar?t=exemplo`,
    unsubscribeUrl: `${SITE}/descadastrar?t=exemplo`,
    articles: [],
    totalArticles: 442,
  },
} satisfies TemplateEntry;
