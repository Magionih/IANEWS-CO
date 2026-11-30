import { createHmac, timingSafeEqual } from "crypto";

/* Assinatura do id de cada visita: só quem recebeu o id na resposta do /api/public/track
   consegue mandar depois a rolagem, o tempo e a velocidade daquela visita. */
function segredo() {
  return process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "ianews-visitas";
}

export function tokenDaVisita(id: string) {
  return createHmac("sha256", segredo()).update(`visita:${id}`).digest("hex").slice(0, 32);
}

export function tokenDaVisitaOk(id: string, token: string) {
  const a = Buffer.from(tokenDaVisita(id));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
