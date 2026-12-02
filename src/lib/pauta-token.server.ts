import { createHmac, timingSafeEqual } from "crypto";

/* Assinatura da pauta iniciada no 1º passo: só quem recebeu o id na resposta consegue completar
   a mesma pauta (empresa, história e áudio). */
function segredo() {
  return process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "ianews-pauta";
}

export function tokenDe(id: string) {
  return createHmac("sha256", segredo()).update(`pauta-inicio:${id}`).digest("hex").slice(0, 40);
}

export function tokenOk(id: string, token: string) {
  const a = Buffer.from(tokenDe(id));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
