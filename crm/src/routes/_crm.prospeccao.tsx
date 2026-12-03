import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, FileSpreadsheet, Pause, Play, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";

import { useCrm } from "@/components/crm/context";
import { useAcao } from "@/components/crm/queries";
import { CabecalhoPagina, Campo, Carregando, Erro, Etiqueta, Numero, PainelNumeros, Secao, Vazio } from "@/components/crm/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { acharCabecalho, CAMPOS, lerCsv, mapearColunas, montarLinhas, type CampoLead, type LinhaLead } from "@/lib/crm/planilha";
import {
  criarLista,
  decidirCategoria,
  importarLote,
  mudarStatusLista,
  painelProspeccao,
  type ListaResumo,
  type ResultadoImportacao,
} from "@/lib/crm/prospeccao.functions";
import { fmtDataHora } from "@/lib/crm/utils";

export const Route = createFileRoute("/_crm/prospeccao")({
  component: ProspeccaoPage,
});

const SELECT = "h-9 w-full rounded-md border bg-background px-2 text-sm";
const CANAL: Record<ListaResumo["canal_preferido"], string> = {
  auto: "Automático (Direct → e-mail → WhatsApp)",
  instagram: "Direct do Instagram",
  email: "E-mail",
  whatsapp: "WhatsApp",
};

function ProspeccaoPage() {
  const fetchPainel = useServerFn(painelProspeccao);
  const q = useQuery({ queryKey: ["crm", "prospeccao"], queryFn: () => fetchPainel() });
  const [importando, setImportando] = useState(false);

  if (q.isLoading) return <Carregando texto="Carregando as listas de prospecção..." />;
  if (q.error) return <Erro erro={q.error} />;
  const { listas, decisoes, whatsapp } = q.data!;
  const soma = (f: (l: ListaResumo) => number) => listas.filter((l) => l.status !== "encerrada").reduce((s, l) => s + f(l), 0);

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Prospecção"
        descricao="Só entram leads das listas que você sobe aqui. A importação faz a triagem (duplicado, bloqueado, já cliente, já em conversa, mais de 50 mil seguidores). Nos dias úteis, das 8h às 12h, o agente prepara o primeiro contato de cada lead em Aprovações, dentro dos limites por canal (Direct 14, e-mail 20, WhatsApp 30 por dia). Marcou “Enviei”, o lead vai para Contatado e entra no follow-up."
        acoes={
          <Button onClick={() => setImportando(true)}>
            <Upload className="h-4 w-4" /> Subir lista
          </Button>
        }
      />

      <PainelNumeros quantidade={5}>
        <Numero rotulo="Aguardando contato" valor={soma((l) => l.funil.novo)} detalhe="o agente prepara nos dias úteis" />
        <Numero rotulo="Na fila de aprovação" valor={soma((l) => l.funil.na_fila)} destaque="azul" link="/aprovacoes" />
        <Numero rotulo="Contatados" valor={soma((l) => l.funil.contatado)} />
        <Numero rotulo="Responderam" valor={soma((l) => l.funil.respondeu + l.funil.avancou)} />
        <Numero rotulo="Decidir pago ou cortesia" valor={decisoes.length} destaque={decisoes.length ? "azul" : undefined} />
      </PainelNumeros>

      <p className="text-[12.5px] text-muted-foreground">
        WhatsApp oficial:{" "}
        {whatsapp?.ativo ? (
          <Etiqueta tom="ok">ligado · {whatsapp.numero ?? ""}</Etiqueta>
        ) : (
          <Etiqueta tom="alerta">
            {whatsapp?.erro ?? "ainda não ligado (as mensagens do WhatsApp não entram sozinhas no CRM)"}
          </Etiqueta>
        )}
      </p>

      {decisoes.length > 0 && <Decisoes decisoes={decisoes} />}

      <Secao titulo="Listas" contagem={listas.length}>
        {!listas.length && <Vazio>Nenhuma lista ainda. Suba uma planilha (CSV ou Excel) com nome e pelo menos um contato: Instagram, e-mail ou WhatsApp.</Vazio>}
        <ul className="divide-y">
          {listas.map((l) => (
            <LinhaLista key={l.id} l={l} />
          ))}
        </ul>
      </Secao>

      {importando && <Importador onFechar={() => setImportando(false)} />}
    </div>
  );
}

function LinhaLista({ l }: { l: ListaResumo }) {
  const { executar, ocupado } = useAcao();
  const mudar = useServerFn(mudarStatusLista);
  const f = l.funil;
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{l.nome}</span>
          <Etiqueta tom={l.status === "ativa" ? "ok" : "neutro"}>{l.status}</Etiqueta>
          <span className="text-xs text-muted-foreground">{CANAL[l.canal_preferido]}</span>
        </div>
        <p className="text-[12.5px] text-muted-foreground">
          {l.total} linhas · {l.novos} novos · {l.existentes} já no CRM · {l.ignorados} fora (bloqueados, clientes ou sem contato) ·{" "}
          {fmtDataHora(l.created_at)}
        </p>
        <p className="text-[12.5px]">
          Aguardando {f.novo} · na fila {f.na_fila} · contatados {f.contatado} · responderam {f.respondeu} · avançaram {f.avancou}
          {f.aguardando_decisao ? ` · ${f.aguardando_decisao} aguardando sua decisão` : ""}
        </p>
      </div>
      <div className="flex gap-2">
        {l.status === "ativa" ? (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => executar(() => mudar({ data: { id: l.id, status: "pausada" } }), "Lista pausada.")}>
            <Pause className="h-4 w-4" /> Pausar
          </Button>
        ) : l.status === "pausada" ? (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => executar(() => mudar({ data: { id: l.id, status: "ativa" } }), "Lista retomada.")}>
            <Play className="h-4 w-4" /> Retomar
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function Decisoes({ decisoes }: { decisoes: { negocio_id: string; titulo: string; pessoa: string | null; instagram: string | null; seguidores: number | null; lista: string }[] }) {
  const { isAdmin } = useCrm();
  const { executar, ocupado } = useAcao();
  const decidir = useServerFn(decidirCategoria);
  return (
    <Secao titulo="Mais de 50 mil seguidores: pago ou cortesia?" contagem={decisoes.length}>
      <p className="mb-2 text-[12.5px] text-muted-foreground">Regra C01: esses leads só entram na prospecção depois da decisão do Henrique.</p>
      <ul className="divide-y">
        {decisoes.map((d) => (
          <li key={d.negocio_id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 text-sm">
              <span className="font-medium">{d.pessoa ?? d.titulo}</span>{" "}
              {d.instagram && (
                <a className="text-primary underline" href={`https://instagram.com/${d.instagram}`} target="_blank" rel="noreferrer">
                  @{d.instagram}
                </a>
              )}{" "}
              <span className="text-muted-foreground">
                · {d.seguidores?.toLocaleString("pt-BR") ?? "?"} seguidores · {d.lista}
              </span>
            </div>
            {isAdmin ? (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={ocupado} onClick={() => executar(() => decidir({ data: { negocio_id: d.negocio_id, categoria: "pago" } }), "Marcado como pago.")}>
                  Pago
                </Button>
                <Button size="sm" disabled={ocupado} onClick={() => executar(() => decidir({ data: { negocio_id: d.negocio_id, categoria: "cortesia" } }), "Cortesia aprovada.")}>
                  Cortesia
                </Button>
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">Aguardando o Henrique</span>
            )}
          </li>
        ))}
      </ul>
    </Secao>
  );
}

function Importador({ onFechar }: { onFechar: () => void }) {
  const { executar, ocupado } = useAcao();
  const criar = useServerFn(criarLista);
  const importar = useServerFn(importarLote);
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [brutas, setBrutas] = useState<unknown[][]>([]);
  const [cab, setCab] = useState(0);
  const [mapa, setMapa] = useState<(CampoLead | null)[]>([]);
  const [nome, setNome] = useState("");
  const [canal, setCanal] = useState<ListaResumo["canal_preferido"]>("auto");
  const [progresso, setProgresso] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);

  const linhas: LinhaLead[] = useMemo(() => (brutas.length ? montarLinhas(brutas, cab, mapa) : []), [brutas, cab, mapa]);
  const comContato = linhas.filter((l) => l.instagram || l.email || l.whatsapp).length;
  const titulos = brutas[cab] ?? [];

  async function ler(f: File) {
    try {
      let rows: unknown[][];
      if (/\.(xlsx|xlsm)$/i.test(f.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        rows = (await readSheet(f)) as unknown[][];
      } else if (/\.(csv|txt|tsv)$/i.test(f.name)) {
        rows = lerCsv(await f.text());
      } else {
        toast.error("Use CSV ou Excel (.xlsx). No Google Planilhas: Arquivo → Fazer download → CSV.");
        return;
      }
      const c = acharCabecalho(rows);
      setBrutas(rows);
      setCab(c);
      setMapa(mapearColunas(rows[c] ?? []));
      setArquivo(f.name);
      setNome((n) => n || f.name.replace(/\.[^.]+$/, "").slice(0, 80));
      setResultado(null);
    } catch (err) {
      toast.error(err instanceof Error ? `Não consegui ler o arquivo: ${err.message}` : "Não consegui ler o arquivo.");
    }
  }

  async function confirmar() {
    const r = await executar(async () => {
      const { id } = await criar({ data: { nome, arquivo, canal_preferido: canal } });
      const total: ResultadoImportacao = { novos: 0, existentes: 0, ignorados: 0, linhas: [] };
      for (let i = 0; i < linhas.length; i += 200) {
        setProgresso(`Importando ${Math.min(i + 200, linhas.length)} de ${linhas.length}...`);
        const parte = await importar({ data: { lista_id: id, linhas: linhas.slice(i, i + 200) } });
        total.novos += parte.novos;
        total.existentes += parte.existentes;
        total.ignorados += parte.ignorados;
        total.linhas.push(...parte.linhas);
      }
      return total;
    }, (t) => `Lista importada: ${t.novos} novos, ${t.existentes} já no CRM, ${t.ignorados} fora.`);
    setProgresso(null);
    if (r) setResultado(r);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Subir lista de prospecção</DialogTitle>
          <DialogDescription>CSV ou Excel. Uma linha por lead, com nome e pelo menos um contato (Instagram, e-mail ou WhatsApp). A coluna “gancho” é opcional e personaliza o primeiro contato.</DialogDescription>
        </DialogHeader>

        {resultado ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> {resultado.novos} novos · {resultado.existentes} já no CRM · {resultado.ignorados} fora
            </p>
            <ul className="max-h-72 divide-y overflow-y-auto rounded border text-[12.5px]">
              {resultado.linhas
                .filter((l) => l.situacao !== "novo" || l.motivo)
                .map((l, i) => (
                  <li key={i} className="flex gap-2 px-2 py-1.5">
                    {l.situacao === "ignorado" ? <XCircle className="h-3.5 w-3.5 text-destructive" /> : <CheckCircle2 className="h-3.5 w-3.5 text-muted-foreground" />}
                    <span>
                      Linha {l.linha} · {l.nome ?? "sem nome"} · {l.situacao}
                      {l.motivo ? ` (${l.motivo})` : ""}
                    </span>
                  </li>
                ))}
            </ul>
            <DialogFooter>
              <Button asChild variant="outline">
                <Link to="/aprovacoes">Ver Aprovações</Link>
              </Button>
              <Button onClick={onFechar}>Fechar</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed p-4 hover:bg-muted/40">
              <FileSpreadsheet className="h-6 w-6 text-muted-foreground" />
              <span className="text-sm">{arquivo ?? "Escolher arquivo (.csv ou .xlsx)"}</span>
              <input type="file" accept=".csv,.tsv,.txt,.xlsx,.xlsm" className="hidden" onChange={(e) => e.target.files?.[0] && void ler(e.target.files[0])} />
            </label>

            {brutas.length > 0 && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Campo rotulo="Nome da lista">
                    <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Fundadores de IA · dezembro" />
                  </Campo>
                  <Campo rotulo="Canal do primeiro contato" dica="Se o lead não tiver esse contato, o agente usa o próximo disponível.">
                    <select className={SELECT} value={canal} onChange={(e) => setCanal(e.target.value as ListaResumo["canal_preferido"])}>
                      {Object.entries(CANAL).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </Campo>
                </div>

                <div>
                  <p className="mb-1.5 text-xs font-semibold">Colunas (confira o que cada uma é)</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {titulos.map((t, j) => (
                      <label key={j} className="space-y-1 text-[12px]">
                        <span className="block truncate text-muted-foreground">{String(t ?? `Coluna ${j + 1}`) || `Coluna ${j + 1}`}</span>
                        <select
                          className={SELECT}
                          value={mapa[j] ?? ""}
                          onChange={(e) => setMapa((m) => m.map((x, k) => (k === j ? ((e.target.value || null) as CampoLead | null) : x)))}
                        >
                          <option value="">Ignorar</option>
                          {CAMPOS.map((c) => (
                            <option key={c.campo} value={c.campo}>
                              {c.rotulo}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="rounded-md bg-muted px-3 py-2 text-[13px]">
                  {linhas.length} leads na planilha · {comContato} com contato
                  {linhas.length - comContato > 0 ? ` · ${linhas.length - comContato} sem contato (ficam de fora)` : ""}
                </div>
                <div className="max-h-48 overflow-auto rounded border">
                  <table className="w-full text-[12px]">
                    <thead className="bg-muted/60">
                      <tr>
                        {CAMPOS.filter((c) => mapa.includes(c.campo)).map((c) => (
                          <th key={c.campo} className="px-2 py-1 text-left font-semibold">
                            {c.rotulo}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {linhas.slice(0, 8).map((l) => (
                        <tr key={l._linha} className="border-t">
                          {CAMPOS.filter((c) => mapa.includes(c.campo)).map((c) => (
                            <td key={c.campo} className="max-w-[180px] truncate px-2 py-1">
                              {l[c.campo] ?? ""}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <DialogFooter>
              {progresso && <span className="mr-auto text-xs text-muted-foreground">{progresso}</span>}
              <Button variant="outline" onClick={onFechar}>
                Cancelar
              </Button>
              <Button disabled={ocupado || !nome.trim() || !comContato} onClick={() => void confirmar()}>
                <Upload className="h-4 w-4" /> Importar {comContato || ""} leads
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
