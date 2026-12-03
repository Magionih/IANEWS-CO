import { createHmac, timingSafeEqual } from "node:crypto";

/* WhatsApp oficial pela YCloud (provedor oficial da Meta), em coexistência: o número continua no app
   WhatsApp Business do celular e tudo o que entra ou sai passa também pela API.
   Variáveis na Vercel: YCLOUD_API_KEY (chave da conta) e YCLOUD_WHATSAPP_NUMERO (número em E.164,
   ex.: +5531987485474). O segredo de assinatura do webhook é criado pela rota whatsapp-setup e fica
   na tabela integracoes_segredos (só o servidor lê). */

const BASE = "https://api.ycloud.com/v2";

export function ycloudKey(): string | null {
  const k = process.env.YCLOUD_API_KEY?.trim();
  return k ? k : null;
}

export function numeroOficial(): string | null {
  const n = (process.env.YCLOUD_WHATSAPP_NUMERO ?? "").replace(/[^\d+]/g, "");
  if (!n) return null;
  return n.startsWith("+") ? n : `+${n}`;
}

export async function ycloud<T = Record<string, any>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const key = ycloudKey();
  if (!key) throw new Error("YCLOUD_API_KEY ausente.");
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: { "X-API-Key": key, "content-type": "application/json", accept: "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const texto = await res.text();
  let json: Record<string, any> = {};
  try {
    json = texto ? JSON.parse(texto) : {};
  } catch {
    json = { raw: texto.slice(0, 300) };
  }
  if (!res.ok) {
    const msg = json?.error?.message ?? json?.message ?? json?.raw ?? `HTTP ${res.status}`;
    throw new Error(`YCloud ${res.status}: ${String(msg).slice(0, 300)}`);
  }
  return json as T;
}

/** Normaliza para E.164 brasileiro quando vier sem DDI. */
export function e164(numero: string): string | null {
  let d = (numero ?? "").replace(/\D+/g, "");
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d.length >= 12 && d.length <= 15 ? `+${d}` : null;
}

export async function enviarTexto(para: string, texto: string): Promise<{ id: string; wamid?: string; status?: string }> {
  const from = numeroOficial();
  const to = e164(para);
  if (!from) throw new Error("YCLOUD_WHATSAPP_NUMERO ausente.");
  if (!to) throw new Error("Número do lead inválido.");
  return ycloud("/whatsapp/messages/sendDirectly", {
    method: "POST",
    body: { from, to, type: "text", text: { body: texto.slice(0, 4096), preview_url: /https?:\/\//.test(texto) } },
  });
}

/** Envia um PDF (ou outro documento) por link público, sem legenda. */
export async function enviarDocumento(para: string, link: string, nome: string): Promise<{ id: string; wamid?: string; status?: string }> {
  const from = numeroOficial();
  const to = e164(para);
  if (!from) throw new Error("YCLOUD_WHATSAPP_NUMERO ausente.");
  if (!to) throw new Error("Número do lead inválido.");
  return ycloud("/whatsapp/messages/sendDirectly", {
    method: "POST",
    body: { from, to, type: "document", document: { link, filename: nome.slice(0, 120) } },
  });
}

/** Baixa a mídia de uma mensagem recebida (vale 30 dias, com a chave da conta). */
export async function baixarMidia(link: string): Promise<{ bytes: Buffer; tipo: string }> {
  const key = ycloudKey();
  if (!key) throw new Error("YCLOUD_API_KEY ausente.");
  if (!/^https:\/\/api\.ycloud\.com\//.test(link)) throw new Error("Link de mídia fora da YCloud.");
  const res = await fetch(link, { headers: { "X-API-Key": key }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`YCloud mídia ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > 25 * 1024 * 1024) throw new Error("Arquivo maior que 25 MB.");
  return { bytes, tipo: res.headers.get("content-type") ?? "application/octet-stream" };
}

export const TIPOS_MIDIA = ["image", "document", "audio", "voice", "video", "sticker"] as const;

/* ---------- Assinatura do webhook (YCloud-Signature: t=TIMESTAMP,s=HEX) ---------- */

export function assinaturaYcloudValida(corpo: string, cabecalho: string | null, segredo: string, agora = Date.now()): boolean {
  if (!cabecalho || !segredo) return false;
  const partes = Object.fromEntries(
    cabecalho.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  ) as { t?: string; s?: string };
  if (!partes.t || !partes.s) return false;
  const t = Number(partes.t);
  if (!Number.isFinite(t) || Math.abs(agora / 1000 - t) > 300) return false;
  const esperado = createHmac("sha256", segredo).update(`${partes.t}.${corpo}`).digest("hex");
  const a = Buffer.from(esperado);
  const b = Buffer.from(partes.s);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const EVENTOS_WEBHOOK = [
  "whatsapp.inbound_message.received",
  "whatsapp.smb.message.echoes",
  "whatsapp.message.updated",
] as const;

export const URL_WEBHOOK = "https://ianewsbr.com/api/public/hooks/whatsapp-ycloud";

/* ---------- Texto legível de uma mensagem (texto, mídia, botões) ---------- */

export function textoDaMensagem(m: Record<string, any>): string {
  const tipo = String(m?.type ?? "");
  if (tipo === "text") return String(m.text?.body ?? "");
  const midia = m?.[tipo] ?? {};
  const rotulo: Record<string, string> = {
    image: "imagem",
    audio: "áudio",
    voice: "áudio",
    video: "vídeo",
    document: "documento",
    sticker: "figurinha",
    location: "localização",
    contacts: "contato",
    reaction: "reação",
    button: "botão",
    interactive: "resposta",
  };
  if (tipo === "reaction") return `[reação ${midia.emoji ?? ""}]`.trim();
  if (tipo === "button") return String(midia.text ?? "[botão]");
  if (tipo === "interactive") return String(midia.button_reply?.title ?? midia.list_reply?.title ?? "[resposta]");
  const legenda = midia.caption ? `: ${midia.caption}` : "";
  const arquivo = midia.filename ? ` ${midia.filename}` : "";
  return `[${rotulo[tipo] ?? tipo}${arquivo}]${legenda}`;
}
