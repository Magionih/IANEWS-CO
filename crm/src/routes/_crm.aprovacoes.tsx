import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Check, Copy, ExternalLink, Send, X } from "lucide-react";
import { toast } from "sonner";

import { useAcao } from "@/components/crm/queries";
import { CabecalhoPagina, Carregando, Erro, Numero, PainelNumeros, Secao, Vazio } from "@/components/crm/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  descartarAcao,
  enviarPeloWhatsapp,
  marcarAcaoEnviada,
  painelAprovacoes,
  type AcaoProposta,
  salvarOperacao,
  type ModoOperacao,
  type PainelAprovacoes,
} from "@/lib/crm/aprovacoes.functions";
import { fmtDataHora } from "@/lib/crm/utils";

export const Route = createFileRoute("/_crm/aprovacoes")({
  component: AprovacoesPage,
});

const NOME_AGENTE: Record<string, string> = {
  prospeccao: "Prospecção · primeiro contato",
  fechamento: "Fechamento · contrato e pagamento",
  copiloto: "Copiloto · resposta",
  followup: "Follow-up",
  posvenda: "Pós-venda",
  producao: "Produção · prévia e data",
  publicacao: "Publicação",
  relacionamento: "Relacionamento",
};

const NOME_ETAPA: Record<string, string> = {
  E00: "Novo", E01: "Convite enviado", E02: "Em conversa", E03: "Proposta enviada", E04: "Dados do contrato",
  E05: "Contrato e link", E06: "Pago", E07: "Aguardando material", E08: "Faltam informações", E09: "Em produção",
  E10: "Em validação", E11: "Aprovada, a agendar", E12: "Agendada", E13: "Publicada", E14: "Cliente",
  L1: "Retomar depois", L2: "Sem resposta", L3: "Encerrado", L4: "Nutrição", L5: "Retomada 2027",
};

function linkDoCanal(a: AcaoProposta): string | null {
  if (!a.destino) return null;
  if (a.canal === "whatsapp") return `https://wa.me/${a.destino.replace(/\D/g, "")}`;
  if (a.canal === "instagram") return `https://ig.me/m/${a.destino.replace(/^@/, "")}`;
  if (a.canal === "email") return `mailto:${a.destino}`;
  return null;
}

function AprovacoesPage() {
  const fetchPainel = useServerFn(painelAprovacoes);
  const q = useQuery({ queryKey: ["crm", "aprovacoes"], queryFn: () => fetchPainel() });

  if (q.isLoading) return <Carregando texto="Carregando a fila de aprovação..." />;
  if (q.error) return <Erro erro={q.error} />;
  const { pendentes, resumo } = q.data!;
  const grupos = pendentes.reduce<Record<string, AcaoProposta[]>>((acc, a) => {
    (acc[a.agente] ??= []).push(a);
    return acc;
  }, {});
  const ordem = ["fechamento", "copiloto", "producao", "prospeccao", "followup", "posvenda", "publicacao", "relacionamento"];

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Aprovações"
        descricao="O que os agentes prepararam para você revisar. Nada sai sozinho: copie, envie pelo canal e marque como enviada (o CRM registra no histórico), ou descarte dizendo o motivo, que vira aprendizado para o agente."
      />

      <ChaveOperacao operacao={q.data!.operacao} />

      <PainelNumeros quantidade={4}>
        <Numero rotulo="Para revisar" valor={resumo.pendentes} destaque="azul" />
        <Numero rotulo="Com alerta" valor={resumo.comBloqueio} detalhe="pedem atenção antes de enviar" />
        <Numero rotulo="Enviadas hoje" valor={resumo.enviadasHoje} />
        <Numero rotulo="Descartadas hoje" valor={resumo.descartadasHoje} />
      </PainelNumeros>

      {!pendentes.length && <Vazio>Nada para aprovar agora. Os agentes rodam ao longo do dia.</Vazio>}

      {ordem
        .filter((g) => grupos[g]?.length)
        .map((g) => (
          <Secao key={g} titulo={NOME_AGENTE[g] ?? g} contagem={grupos[g].length}>
            <div className="space-y-4">
              {grupos[g].map((a) => (
                <CartaoAcao key={a.id} acao={a} whatsappOficial={q.data!.whatsappOficial} />
              ))}
            </div>
          </Secao>
        ))}
    </div>
  );
}

const TEXTO_MODO: Record<ModoOperacao, { titulo: string; texto: string; classe: string }> = {
  teste: {
    titulo: "Modo teste",
    texto: "Os agentes só trabalham para os contatos de teste. Nenhum lead recebe proposta nem mensagem até a ativação oficial.",
    classe: "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100",
  },
  ativa: {
    titulo: "Operação ativa",
    texto: "Os agentes preparam respostas, follow-ups, prospecção e pós-venda para todos os leads. Nada sai sem aprovação.",
    classe: "border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-100",
  },
  desligada: {
    titulo: "Operação desligada",
    texto: "Nenhum agente roda e nada sai pela API do WhatsApp.",
    classe: "border-border bg-muted text-foreground",
  },
};

/** Chave geral da operação comercial. Só o administrador muda; ativar pede um segundo clique. */
function ChaveOperacao({ operacao }: { operacao: PainelAprovacoes["operacao"] }) {
  const salvar = useServerFn(salvarOperacao);
  const qc = useQueryClient();
  const [confirmar, setConfirmar] = useState<ModoOperacao | null>(null);
  const m = useMutation({
    mutationFn: (modo: ModoOperacao) => salvar({ data: { modo } }),
    onSuccess: (_r, modo) => {
      setConfirmar(null);
      toast.success(modo === "ativa" ? "Operação comercial ativada." : modo === "teste" ? "Voltou para o modo teste." : "Operação desligada.");
      qc.invalidateQueries({ queryKey: ["crm", "aprovacoes"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível mudar."),
  });
  const t = TEXTO_MODO[operacao.modo];
  const opcoes = (["teste", "ativa", "desligada"] as ModoOperacao[]).filter((x) => x !== operacao.modo);
  return (
    <div className={`rounded-lg border p-4 ${t.classe}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{t.titulo}</p>
          <p className="mt-1 text-sm">
            {t.texto}
            {operacao.modo === "teste" ? ` Contatos de teste: ${operacao.contatosTeste}.` : ""}
          </p>
        </div>
        {operacao.isAdmin ? (
          <div className="flex flex-wrap gap-2">
            {confirmar ? (
              <>
                <Button size="sm" disabled={m.isPending} onClick={() => m.mutate(confirmar)}>
                  {confirmar === "ativa" ? "Confirmar ativação" : confirmar === "teste" ? "Confirmar modo teste" : "Confirmar desligar"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setConfirmar(null)}>
                  Cancelar
                </Button>
              </>
            ) : (
              opcoes.map((o) => (
                <Button key={o} size="sm" variant={o === "ativa" ? "default" : "outline"} onClick={() => setConfirmar(o)}>
                  {o === "ativa" ? "Ativar operação oficial" : o === "teste" ? "Voltar ao modo teste" : "Desligar agentes"}
                </Button>
              ))
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function CartaoAcao({ acao, whatsappOficial }: { acao: AcaoProposta; whatsappOficial: boolean }) {
  const enviar = useServerFn(marcarAcaoEnviada);
  const enviarApi = useServerFn(enviarPeloWhatsapp);
  const podeApi = whatsappOficial && acao.canal === "whatsapp" && acao.janela_whatsapp && !!acao.destino;
  const descartar = useServerFn(descartarAcao);
  const { executar, ocupado } = useAcao();
  const [msgs, setMsgs] = useState<string[]>(acao.mensagens.length ? acao.mensagens : [""]);
  const [motivo, setMotivo] = useState("");
  const [descartando, setDescartando] = useState(false);
  const link = linkDoCanal(acao);
  const editada = msgs.join("\u0000") !== acao.mensagens.join("\u0000");
  const semTexto = !msgs.some((m) => m.trim());

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      toast.success("Copiado.");
    } catch {
      toast.error("Não foi possível copiar.");
    }
  }

  return (
    <div className="rounded-lg border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="font-semibold">
            {acao.pessoa_id ? (
              <Link to="/pessoas/$id" params={{ id: acao.pessoa_id }} className="hover:underline">
                {acao.pessoa_nome ?? "Lead"}
              </Link>
            ) : (
              (acao.pessoa_nome ?? "Lead")
            )}
          </div>
          <div className="text-xs text-muted-foreground">
            {[
              acao.canal && `${acao.canal}${acao.destino ? ` · ${acao.destino}` : ""}`,
              acao.etapa_oficial && `${acao.etapa_oficial} ${NOME_ETAPA[acao.etapa_oficial] ?? ""}`,
              acao.categoria,
              acao.script,
              fmtDataHora(acao.created_at),
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          {acao.contexto && <div className="text-sm text-muted-foreground">{acao.contexto}</div>}
        </div>
        {link && (
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Abrir conversa <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      {acao.bloqueios.length > 0 && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          <div className="flex items-center gap-1 font-medium">
            <AlertTriangle className="h-4 w-4" /> Antes de enviar
          </div>
          <ul className="mt-1 list-disc pl-5">
            {acao.bloqueios.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}

      {acao.arquivo?.startsWith("contrato:") ? (
        <div className="text-sm">
          Envie junto o PDF do contrato:{" "}
          <Link to="/fechamento" search={{ c: acao.arquivo.slice(9) }} className="font-medium text-primary underline">
            abrir e baixar o contrato
          </Link>
        </div>
      ) : acao.arquivo?.startsWith("https://") ? (
        <div className="text-sm">
          Vai junto, depois do texto:{" "}
          <a href={acao.arquivo} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">
            {acao.tipo === "aviso_previa" ? "prévia em PDF (abrir e conferir)" : "abrir o arquivo"}
          </a>
        </div>
      ) : acao.arquivo ? (
        <div className="text-sm">
          Arquivo para enviar sem legenda: <span className="font-medium">{acao.arquivo}</span>
        </div>
      ) : null}

      <div className="space-y-2">
        {msgs.map((m, i) => (
          <div key={i} className="flex gap-2">
            <Textarea
              value={m}
              rows={Math.min(8, Math.max(2, Math.ceil(m.length / 70) + (m.match(/\n/g)?.length ?? 0)))}
              onChange={(e) => setMsgs((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))}
              className="text-sm"
            />
            <Button variant="outline" size="icon" title="Copiar esta mensagem" onClick={() => copiar(m)}>
              <Copy className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </div>

      {descartando ? (
        <div className="flex flex-wrap gap-2">
          <Input
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Por que descartar? (ex.: já respondi, tom errado, lead pediu para parar)"
            className="min-w-64 flex-1"
          />
          <Button
            variant="destructive"
            disabled={ocupado}
            onClick={() => executar(() => descartar({ data: { id: acao.id, motivo } }), "Descartada.")}
          >
            Descartar
          </Button>
          <Button variant="ghost" onClick={() => setDescartando(false)}>
            Voltar
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {podeApi && (
            <Button
              disabled={ocupado || semTexto}
              onClick={() =>
                executar(
                  () => enviarApi({ data: { id: acao.id, mensagens: editada ? msgs.filter((x) => x.trim()) : null } }),
                  "Enviando pelo WhatsApp oficial…",
                )
              }
            >
              <Send className="mr-1 h-4 w-4" /> Enviar pelo WhatsApp
            </Button>
          )}
          <Button
            variant={podeApi ? "outline" : "default"}
            disabled={ocupado || semTexto}
            onClick={() =>
              executar(
                () => enviar({ data: { id: acao.id, mensagens: editada ? msgs.filter((x) => x.trim()) : null } }),
                "Registrada como enviada.",
              )
            }
          >
            <Check className="mr-1 h-4 w-4" /> {editada ? "Enviei com minhas edições" : "Enviei"}
          </Button>
          <Button variant="outline" onClick={() => copiar(msgs.filter((x) => x.trim()).join("\n\n"))} disabled={semTexto}>
            <Copy className="mr-1 h-4 w-4" /> Copiar tudo
          </Button>
          <Button variant="ghost" onClick={() => setDescartando(true)}>
            <X className="mr-1 h-4 w-4" /> Descartar
          </Button>
        </div>
      )}
    </div>
  );
}
