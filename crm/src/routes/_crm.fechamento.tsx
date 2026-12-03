import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Check, Copy, FileSignature, FileText, Printer, Search, Wand2, X } from "lucide-react";
import { toast } from "sonner";

import { useCrm } from "@/components/crm/context";
import { useAcao } from "@/components/crm/queries";
import { CabecalhoPagina, Campo, Carregando, Erro, Etiqueta, Numero, PainelNumeros, Secao, Vazio } from "@/components/crm/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  codigoContrato,
  conteudoPadrao,
  extrairDados,
  fmtCep,
  fmtDocumento,
  fmtReais,
  montarContrato,
  pendenciasContrato,
  PLANOS,
  totais,
  type DadosContrato,
  type PlanoContrato,
} from "@/lib/crm/contrato-modelo";
import {
  aprovarContrato,
  consultarCep,
  consultarCnpj,
  marcarNotaFiscal,
  mudarStatusContrato,
  painelFechamento,
  salvarContrato,
  type ContratoLinha,
  type NegocioFechamento,
  type NotaFiscal,
} from "@/lib/crm/fechamento.functions";
import { fmtDataHora } from "@/lib/crm/utils";

export const Route = createFileRoute("/_crm/fechamento")({
  validateSearch: (s: Record<string, unknown>): { c?: string } => (typeof s.c === "string" ? { c: s.c } : {}),
  component: FechamentoPage,
});

const STATUS: Record<ContratoLinha["status"], { rotulo: string; tom: "neutro" | "azul" | "alerta" | "ok" }> = {
  rascunho: { rotulo: "Rascunho · aprovar", tom: "azul" },
  aprovado: { rotulo: "Gerando links", tom: "neutro" },
  pronto: { rotulo: "Pronto para enviar", tom: "azul" },
  enviado: { rotulo: "Aguardando pagamento", tom: "neutro" },
  assinado: { rotulo: "Assinado · aguardando pagamento", tom: "neutro" },
  pago: { rotulo: "Pago", tom: "ok" },
  cancelado: { rotulo: "Cancelado", tom: "neutro" },
  erro: { rotulo: "Erro no link", tom: "alerta" },
};

const SELECT = "h-9 w-full rounded-md border bg-background px-2 text-sm";

function hojeBr() {
  return new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
}

function dadosVazios(): DadosContrato {
  return {
    numero: null,
    ano: Number(hojeBr().slice(0, 4)),
    data: hojeBr(),
    tipo_parte: "pj",
    nome: "",
    nome_fantasia: "",
    natureza: "",
    documento: "",
    inscricao_municipal: "",
    endereco: "",
    cep: "",
    cidade: "",
    uf: "",
    email: "",
    telefone: "",
    representante: "",
    genero: "m",
    profissao: "",
    plano: "presenca",
    conteudo: "",
    periodo_dias: 30,
    instagrams: [],
    site: "",
    valor_tabela: PLANOS.presenca.valor,
    desconto: 0,
    forma_pagamento: "pix_ou_cartao",
    parcelas: 6,
    desconto_pix: true,
    momento_pagamento: "antecipado",
    condicoes_especiais: "",
  };
}

function copiar(t: string, msg = "Copiado.") {
  void navigator.clipboard.writeText(t).then(() => toast.success(msg));
}

function nomeCliente(c: ContratoLinha) {
  return c.dados.nome_fantasia || c.dados.nome || c.pessoa_nome || c.negocio_titulo || "Cliente";
}

function FechamentoPage() {
  const fetchPainel = useServerFn(painelFechamento);
  const q = useQuery({ queryKey: ["crm", "fechamento"], queryFn: () => fetchPainel() });
  const { c: abrirId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [editando, setEditando] = useState<{ id: string | null; negocio_id: string | null; dados: DadosContrato } | null>(null);
  const [vendo, setVendo] = useState<ContratoLinha | null>(null);

  if (q.isLoading) return <Carregando texto="Carregando contratos e cobranças..." />;
  if (q.error) return <Erro erro={q.error} />;
  const { contratos, notas, negocios } = q.data!;
  const ativos = contratos.filter((c) => c.status !== "cancelado");
  const porStatus = (s: ContratoLinha["status"][]) => ativos.filter((c) => s.includes(c.status));
  const aEmitir = notas.filter((n) => n.status === "a_emitir");
  const pagosMes = contratos.filter((c) => c.status === "pago" && c.pago_em && c.pago_em.slice(0, 7) === hojeBr().slice(0, 7));
  const vistoDaUrl = abrirId && !vendo ? contratos.find((c) => c.id === abrirId) : null;

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Fechamento"
        descricao="Do “quero o plano” ao pagamento confirmado. Cole os dados do cliente: o contrato nº 004/2026 sai preenchido. O Henrique aprova, o sistema cria os links do Asaas (Pix com 5% e cartão em até 6x) e o texto do financeiro vai para Aprovações. O pagamento cai sozinho e abre a nota fiscal. Cortesia nunca recebe contrato nem cobrança."
        acoes={
          <Button onClick={() => setEditando({ id: null, negocio_id: null, dados: dadosVazios() })}>
            <FileSignature className="h-4 w-4" /> Novo contrato
          </Button>
        }
      />

      <PainelNumeros quantidade={5}>
        <Numero rotulo="Para aprovar" valor={porStatus(["rascunho", "erro"]).length} destaque="azul" detalhe="rascunhos e erros" />
        <Numero rotulo="Prontos para enviar" valor={porStatus(["pronto", "aprovado"]).length} detalhe="contrato e links" />
        <Numero
          rotulo="Aguardando pagamento"
          valor={porStatus(["enviado", "assinado"]).length}
          detalhe={fmtReais(porStatus(["enviado", "assinado"]).reduce((s, c) => s + c.valor_total, 0))}
        />
        <Numero rotulo="Pagos no mês" valor={pagosMes.length} detalhe={fmtReais(pagosMes.reduce((s, c) => s + c.valor_total, 0))} />
        <Numero rotulo="Notas a emitir" valor={aEmitir.length} destaque={aEmitir.length ? "azul" : undefined} />
      </PainelNumeros>

      <Secao titulo="Contratos" contagem={ativos.length}>
        {!ativos.length && <Vazio>Nenhum contrato ainda. Quando o cliente escolher o plano e mandar os dados, clique em “Novo contrato”.</Vazio>}
        <ul className="divide-y">
          {ativos.map((c) => (
            <LinhaContrato
              key={c.id}
              c={c}
              onVer={() => setVendo(c)}
              onEditar={() => setEditando({ id: c.id, negocio_id: c.negocio_id, dados: c.dados })}
            />
          ))}
        </ul>
      </Secao>

      <Secao titulo="Notas fiscais" contagem={aEmitir.length}>
        {!notas.length && <Vazio>As notas aparecem aqui assim que um pagamento é confirmado.</Vazio>}
        <ul className="divide-y">
          {notas.map((n) => (
            <LinhaNota key={n.id} n={n} />
          ))}
        </ul>
      </Secao>

      {editando && (
        <EditorContrato
          inicial={editando}
          negocios={negocios}
          onFechar={() => setEditando(null)}
          onVer={(c) => setVendo(c)}
        />
      )}
      {(vendo || vistoDaUrl) && (
        <PreviaContrato
          c={(vendo ?? vistoDaUrl)!}
          onFechar={() => {
            setVendo(null);
            if (abrirId) void navigate({ search: {} });
          }}
        />
      )}
    </div>
  );
}

function LinhaContrato({ c, onVer, onEditar }: { c: ContratoLinha; onVer: () => void; onEditar: () => void }) {
  const { isAdmin } = useCrm();
  const { executar, ocupado } = useAcao();
  const aprovar = useServerFn(aprovarContrato);
  const mudar = useServerFn(mudarStatusContrato);
  const st = STATUS[c.status];
  const codigo = codigoContrato(c.numero, c.ano);
  const plano = PLANOS[c.plano ?? "materia"]?.nome ?? c.plano;
  const links = [c.link_pix && `Pix (5% de desconto): ${c.link_pix}`, c.link_cartao && `Cartão em até ${c.parcelas}x: ${c.link_cartao}`].filter(Boolean).join("\n");

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{nomeCliente(c)}</span>
          <Etiqueta tom={st.tom}>{st.rotulo}</Etiqueta>
          {codigo && <span className="text-xs text-muted-foreground">Contrato nº {codigo}</span>}
        </div>
        <p className="text-[12.5px] text-muted-foreground">
          {plano} · {fmtReais(c.valor_total)}
          {c.valor_pix ? ` (Pix ${fmtReais(c.valor_pix)})` : ""}
          {c.vence_em ? ` · vence ${c.vence_em.slice(8, 10)}/${c.vence_em.slice(5, 7)}` : ""}
          {c.pago_em ? ` · pago ${fmtDataHora(c.pago_em)}` : ""}
          {c.assinado_em ? " · assinado" : ""}
        </p>
        {c.erro && (
          <p className="flex items-start gap-1 text-[12.5px] text-destructive">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {c.erro}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onVer}>
          <FileText className="h-4 w-4" /> Contrato
        </Button>
        {["rascunho", "erro"].includes(c.status) && (
          <>
            <Button size="sm" variant="outline" onClick={onEditar}>
              Editar
            </Button>
            {isAdmin && (
              <Button
                size="sm"
                disabled={ocupado}
                onClick={() => executar(() => aprovar({ data: { id: c.id } }), c.status === "erro" ? "Tentando de novo." : "Aprovado. Gerando os links do Asaas…")}
              >
                <Check className="h-4 w-4" /> {c.status === "erro" ? "Tentar de novo" : "Aprovar e gerar links"}
              </Button>
            )}
          </>
        )}
        {links && (
          <Button size="sm" variant="outline" onClick={() => copiar(links, "Links copiados.")}>
            <Copy className="h-4 w-4" /> Links
          </Button>
        )}
        {["enviado", "pronto", "pago"].includes(c.status) && !c.assinado_em && (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => executar(() => mudar({ data: { id: c.id, status: "assinado" } }), "Marcado como assinado.")}>
            Assinado
          </Button>
        )}
        {!["pago", "cancelado"].includes(c.status) && (
          <Button
            size="sm"
            variant="ghost"
            disabled={ocupado}
            onClick={() => {
              if (window.confirm("Cancelar este contrato? Os links de pagamento deixam de valer no CRM.")) {
                void executar(() => mudar({ data: { id: c.id, status: "cancelado" } }), "Contrato cancelado.");
              }
            }}
          >
            <X className="h-4 w-4" /> Cancelar
          </Button>
        )}
      </div>
    </li>
  );
}

function LinhaNota({ n }: { n: NotaFiscal }) {
  const { executar, ocupado } = useAcao();
  const marcar = useServerFn(marcarNotaFiscal);
  const [numero, setNumero] = useState("");
  const [chave, setChave] = useState("");
  const { isAdmin } = useCrm();
  const t = n.tomador;
  const tomador = [
    t.nome,
    t.documento ? `${t.tipo_parte === "pf" ? "CPF" : "CNPJ"} ${fmtDocumento(t.documento)}` : null,
    t.inscricao_municipal ? `Inscrição municipal ${t.inscricao_municipal}` : null,
    t.endereco ? `${t.endereco}, CEP ${fmtCep(t.cep ?? "")}, ${t.cidade}/${t.uf}` : null,
    t.email,
  ]
    .filter(Boolean)
    .join("\n");
  const texto = `${tomador}\n\nServiço: ${n.descricao}\nValor: ${fmtReais(n.valor)}${n.forma ? ` (${n.forma})` : ""}\nSimples Nacional, alíquota ${n.aliquota}%`;

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{t.nome_fantasia || t.nome || "Tomador sem contrato"}</span>
          <Etiqueta tom={n.status === "a_emitir" ? "azul" : "ok"}>
            {n.status === "a_emitir" ? "A emitir" : n.status === "emitida" ? `Emitida nº ${n.numero}` : `Enviada nº ${n.numero}`}
          </Etiqueta>
        </div>
        <pre className="whitespace-pre-wrap font-sans text-[12.5px] text-muted-foreground">{texto}</pre>
        {!t.nome && <p className="text-[12.5px] text-destructive">Pagamento sem contrato no CRM: confira os dados do tomador com o cliente.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => copiar(texto, "Dados da nota copiados.")}>
          <Copy className="h-4 w-4" /> Dados
        </Button>
        {n.status === "a_emitir" && isAdmin && (
          <>
            <Input className="h-9 w-24" placeholder="Nº da nota" value={numero} onChange={(e) => setNumero(e.target.value)} />
            <Input className="h-9 w-44" placeholder="Chave de acesso (opcional)" value={chave} onChange={(e) => setChave(e.target.value)} />
            <Button
              size="sm"
              disabled={ocupado || !numero.trim()}
              onClick={() => executar(() => marcar({ data: { id: n.id, status: "emitida", numero, chave } }), "Nota registrada no Financeiro.")}
            >
              Emitida
            </Button>
          </>
        )}
        {n.status === "emitida" && (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => executar(() => marcar({ data: { id: n.id, status: "enviada" } }), "Nota marcada como enviada.")}>
            Enviei ao cliente
          </Button>
        )}
      </div>
    </li>
  );
}

function EditorContrato({
  inicial,
  negocios,
  onFechar,
  onVer,
}: {
  inicial: { id: string | null; negocio_id: string | null; dados: DadosContrato };
  negocios: NegocioFechamento[];
  onFechar: () => void;
  onVer: (c: ContratoLinha) => void;
}) {
  const { executar, ocupado } = useAcao();
  const salvar = useServerFn(salvarContrato);
  const buscarCnpj = useServerFn(consultarCnpj);
  const buscarCep = useServerFn(consultarCep);
  const [d, setD] = useState<DadosContrato>({ ...dadosVazios(), ...inicial.dados });
  const [negocioId, setNegocioId] = useState<string | null>(inicial.negocio_id);
  const [filtro, setFiltro] = useState("");
  const [colado, setColado] = useState("");
  const [buscando, setBuscando] = useState(false);
  const set = <K extends keyof DadosContrato>(k: K, v: DadosContrato[K]) => setD((x) => ({ ...x, [k]: v }));
  const falta = pendenciasContrato(d);
  const t = totais(d);

  const opcoes = useMemo(() => {
    const f = filtro.trim().toLowerCase();
    return negocios
      .filter((n) => !f || [n.titulo, n.pessoa_nome, n.empresa_nome].some((x) => x?.toLowerCase().includes(f)))
      .slice(0, 60);
  }, [negocios, filtro]);
  const negocio = negocios.find((n) => n.id === negocioId) ?? null;

  function escolherNegocio(id: string) {
    setNegocioId(id || null);
    const n = negocios.find((x) => x.id === id);
    if (!n) return;
    setD((x) => ({
      ...x,
      email: x.email || n.email || "",
      instagrams: x.instagrams?.length ? x.instagrams : n.instagram ? [n.instagram.replace(/^@/, "")] : [],
      site: x.site || n.site || "",
      nome_fantasia: x.nome_fantasia || n.empresa_nome || "",
    }));
  }

  async function completarCnpj(doc: string) {
    setBuscando(true);
    try {
      const r = await buscarCnpj({ data: { cnpj: doc } });
      setD((x) => ({
        ...x,
        tipo_parte: "pj",
        nome: r.nome || x.nome,
        nome_fantasia: r.nome_fantasia || x.nome_fantasia,
        natureza: r.natureza || x.natureza,
        endereco: r.endereco || x.endereco,
        cep: r.cep || x.cep,
        cidade: r.cidade || x.cidade,
        uf: r.uf || x.uf,
        email: x.email || r.email || "",
      }));
      toast.success(r.situacao && r.situacao !== "ATIVA" ? `Dados da Receita preenchidos. Atenção: situação ${r.situacao}.` : "Dados da Receita preenchidos.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao consultar o CNPJ.");
    } finally {
      setBuscando(false);
    }
  }

  async function lerColado() {
    const r = extrairDados(colado);
    if (!Object.keys(r).length) return toast.error("Não encontrei dados nessa mensagem.");
    setD((x) => ({
      ...x,
      ...Object.fromEntries(Object.entries(r).filter(([, v]) => v != null && v !== "")),
      instagrams: r.instagrams?.length ? r.instagrams : x.instagrams,
    }));
    toast.success("Dados lidos. Confira os campos.");
    if (r.tipo_parte === "pj" && r.documento) await completarCnpj(r.documento);
    else if (r.cep) {
      const c = await buscarCep({ data: { cep: r.cep } }).catch(() => null);
      if (c) setD((x) => ({ ...x, cidade: x.cidade || c.cidade, uf: x.uf || c.uf }));
    }
  }

  async function aoSairDoCep() {
    if (d.cep.replace(/\D/g, "").length !== 8 || (d.cidade && d.uf)) return;
    const c = await buscarCep({ data: { cep: d.cep } }).catch(() => null);
    if (c) setD((x) => ({ ...x, cidade: c.cidade, uf: c.uf, endereco: x.endereco || [c.logradouro, c.bairro && `Bairro ${c.bairro}`].filter(Boolean).join(", ") }));
  }

  function previa() {
    onVer({
      id: inicial.id ?? "previa",
      numero: null,
      ano: d.ano,
      status: "rascunho",
      negocio_id: negocioId,
      pessoa_id: null,
      empresa_id: null,
      dados: d,
      plano: d.plano,
      valor_total: t.total,
      valor_pix: t.pix,
      forma_pagamento: d.forma_pagamento,
      parcelas: t.parcelas,
      link_pix: null,
      link_cartao: null,
      erro: null,
      vence_em: null,
      aprovado_em: null,
      enviado_em: null,
      assinado_em: null,
      pago_em: null,
      created_at: new Date().toISOString(),
      negocio_titulo: negocio?.titulo ?? null,
      pessoa_nome: negocio?.pessoa_nome ?? null,
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{inicial.id ? "Editar contrato" : "Novo contrato"}</DialogTitle>
          <DialogDescription>Modelo nº 004/2026: só mudam os dados do cliente, o plano, o valor, o pagamento e o número (definido na aprovação).</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <Campo rotulo="Negócio no CRM" dica="Só aparecem negócios pagos (cortesia não recebe contrato).">
            <div className="flex gap-2">
              <Input placeholder="Filtrar por nome" value={filtro} onChange={(e) => setFiltro(e.target.value)} className="w-40" />
              <select className={SELECT} value={negocioId ?? ""} onChange={(e) => escolherNegocio(e.target.value)}>
                <option value="">Sem negócio (avulso)</option>
                {negocio && !opcoes.some((o) => o.id === negocio.id) && <option value={negocio.id}>{negocio.titulo}</option>}
                {opcoes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {[n.pessoa_nome, n.empresa_nome].filter(Boolean).join(" · ") || n.titulo} ({n.etapa_oficial ?? "?"})
                  </option>
                ))}
              </select>
            </div>
          </Campo>

          <Campo rotulo="Mensagem do cliente com os dados" dica="Cole o que ele mandou: CNPJ ou CPF, endereço, CEP, e-mail. Com CNPJ, o resto vem da Receita.">
            <Textarea rows={3} value={colado} onChange={(e) => setColado(e.target.value)} placeholder="Razão social: … CNPJ: … Endereço: … CEP: … E-mail: …" />
            <Button type="button" size="sm" variant="outline" className="mt-2" disabled={!colado.trim() || buscando} onClick={() => void lerColado()}>
              <Wand2 className="h-4 w-4" /> Ler dados
            </Button>
          </Campo>

          <div className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo="Tipo">
              <select className={SELECT} value={d.tipo_parte} onChange={(e) => set("tipo_parte", e.target.value as "pj" | "pf")}>
                <option value="pj">Empresa (CNPJ)</option>
                <option value="pf">Pessoa física (CPF)</option>
              </select>
            </Campo>
            <Campo rotulo={d.tipo_parte === "pj" ? "CNPJ" : "CPF"}>
              <div className="flex gap-2">
                <Input value={fmtDocumento(d.documento)} onChange={(e) => set("documento", e.target.value.replace(/\D/g, "").slice(0, 14))} />
                {d.tipo_parte === "pj" && (
                  <Button type="button" size="sm" variant="outline" className="h-9" disabled={buscando || d.documento.length !== 14} onClick={() => void completarCnpj(d.documento)}>
                    <Search className="h-4 w-4" /> Receita
                  </Button>
                )}
              </div>
            </Campo>
            <Campo rotulo={d.tipo_parte === "pj" ? "Razão social" : "Nome completo"} className="sm:col-span-2">
              <Input value={d.nome} onChange={(e) => set("nome", e.target.value)} />
            </Campo>
            {d.tipo_parte === "pj" ? (
              <>
                <Campo rotulo="Nome fantasia">
                  <Input value={d.nome_fantasia ?? ""} onChange={(e) => set("nome_fantasia", e.target.value)} />
                </Campo>
                <Campo rotulo="Natureza jurídica" dica="Ex.: sociedade empresária limitada">
                  <Input value={d.natureza ?? ""} onChange={(e) => set("natureza", e.target.value)} />
                </Campo>
                <Campo rotulo="Quem assina (opcional)" dica="Vazio: “seu administrador”.">
                  <Input value={d.representante ?? ""} onChange={(e) => set("representante", e.target.value)} />
                </Campo>
                <Campo rotulo="Inscrição municipal (opcional)">
                  <Input value={d.inscricao_municipal ?? ""} onChange={(e) => set("inscricao_municipal", e.target.value)} />
                </Campo>
              </>
            ) : (
              <Campo rotulo="Profissão ou cargo" className="sm:col-span-2" dica="Ex.: empresário, CEO e cofundador da SCOUTT">
                <Input value={d.profissao ?? ""} onChange={(e) => set("profissao", e.target.value)} />
              </Campo>
            )}
            <Campo rotulo="Concordância de quem assina">
              <select className={SELECT} value={d.genero} onChange={(e) => set("genero", e.target.value as "m" | "f")}>
                <option value="m">Masculino</option>
                <option value="f">Feminino</option>
              </select>
            </Campo>
            <Campo rotulo="E-mail">
              <Input type="email" value={d.email ?? ""} onChange={(e) => set("email", e.target.value)} />
            </Campo>
            <Campo rotulo="Endereço" className="sm:col-span-2" dica="Logradouro, número, complemento e bairro.">
              <Input value={d.endereco} onChange={(e) => set("endereco", e.target.value)} />
            </Campo>
            <Campo rotulo="CEP">
              <Input value={fmtCep(d.cep)} onBlur={() => void aoSairDoCep()} onChange={(e) => set("cep", e.target.value.replace(/\D/g, "").slice(0, 8))} />
            </Campo>
            <div className="grid grid-cols-[1fr_4.5rem] gap-2">
              <Campo rotulo="Cidade">
                <Input value={d.cidade} onChange={(e) => set("cidade", e.target.value)} />
              </Campo>
              <Campo rotulo="UF">
                <Input value={d.uf} maxLength={2} onChange={(e) => set("uf", e.target.value.toUpperCase())} />
              </Campo>
            </div>
            <Campo rotulo="Telefone (opcional)">
              <Input value={d.telefone ?? ""} onChange={(e) => set("telefone", e.target.value)} />
            </Campo>
          </div>

          <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
            <Campo rotulo="Plano">
              <select
                className={SELECT}
                value={d.plano}
                onChange={(e) => {
                  const p = e.target.value as PlanoContrato;
                  setD((x) => ({ ...x, plano: p, valor_tabela: PLANOS[p].valor || x.valor_tabela, conteudo: "" }));
                }}
              >
                {(Object.keys(PLANOS) as PlanoContrato[]).map((k) => (
                  <option key={k} value={k}>
                    {PLANOS[k].nome}
                    {PLANOS[k].valor ? ` · ${fmtReais(PLANOS[k].valor)}` : ""}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Valor da tabela que ele recebeu" dica="Tabela antiga (280/350): ajuste aqui.">
              <Input inputMode="decimal" value={String(d.valor_tabela)} onChange={(e) => set("valor_tabela", Number(e.target.value.replace(",", ".")) || 0)} />
            </Campo>
            <Campo rotulo="Desconto comercial (R$)" dica="Fora das condições: só com o OK do Henrique.">
              <Input inputMode="decimal" value={String(d.desconto)} onChange={(e) => set("desconto", Number(e.target.value.replace(",", ".")) || 0)} />
            </Campo>
            <Campo rotulo="Pagamento">
              <select className={SELECT} value={d.forma_pagamento} onChange={(e) => set("forma_pagamento", e.target.value as DadosContrato["forma_pagamento"])}>
                <option value="pix_ou_cartao">Pix (5% off) ou cartão</option>
                <option value="pix">Só Pix</option>
                <option value="cartao">Só cartão</option>
              </select>
            </Campo>
            {d.forma_pagamento !== "pix" && (
              <Campo rotulo="Parcelas sem juros (máximo)">
                <Input type="number" min={1} max={12} value={d.parcelas} onChange={(e) => set("parcelas", Number(e.target.value) || 1)} />
              </Campo>
            )}
            <Campo rotulo="Momento do pagamento">
              <select className={SELECT} value={d.momento_pagamento} onChange={(e) => set("momento_pagamento", e.target.value as DadosContrato["momento_pagamento"])}>
                <option value="antecipado">Antecipado (na assinatura)</option>
                <option value="apos_previa">Após a aprovação da prévia</option>
              </select>
            </Campo>
            {d.plano !== "materia" && (
              <Campo rotulo="Período de execução (dias)">
                <Input type="number" min={1} max={365} value={d.periodo_dias ?? 30} onChange={(e) => set("periodo_dias", Number(e.target.value) || 30)} />
              </Campo>
            )}
            <Campo rotulo="Instagram para collab" dica="Separe por vírgula: pessoa, empresa.">
              <Input
                value={(d.instagrams ?? []).map((s) => `@${s}`).join(", ")}
                onChange={(e) => set("instagrams", e.target.value.split(/[,\s]+/).map((s) => s.replace(/^@/, "")).filter(Boolean))}
              />
            </Campo>
            <Campo rotulo="Site do cliente">
              <Input value={d.site ?? ""} onChange={(e) => set("site", e.target.value)} />
            </Campo>
            <Campo rotulo="O que está incluído" className="sm:col-span-2" dica={d.plano === "personalizado" ? "Obrigatório no pacote personalizado." : "Vazio: texto padrão do plano."}>
              <Textarea rows={3} value={d.conteudo ?? ""} placeholder={conteudoPadrao(d.plano)} onChange={(e) => set("conteudo", e.target.value)} />
            </Campo>
            <Campo rotulo="Condições especiais (opcional)" className="sm:col-span-2">
              <Textarea rows={2} value={d.condicoes_especiais ?? ""} onChange={(e) => set("condicoes_especiais", e.target.value)} />
            </Campo>
            <Campo rotulo="Data do contrato">
              <Input type="date" value={d.data} onChange={(e) => setD((x) => ({ ...x, data: e.target.value, ano: Number(e.target.value.slice(0, 4)) || x.ano }))} />
            </Campo>
            <div className="self-end rounded-md bg-muted px-3 py-2 text-[13px]">
              Total <b>{fmtReais(t.total)}</b>
              {d.forma_pagamento !== "cartao" && d.desconto_pix ? ` · Pix ${fmtReais(t.pix)}` : ""}
              {d.forma_pagamento !== "pix" ? ` · até ${t.parcelas}x de ${fmtReais(t.parcela)}` : ""}
            </div>
          </div>

          {falta.length > 0 && (
            <p className="flex items-start gap-1.5 text-[12.5px] text-amber-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Falta: {falta.join(", ")}.
            </p>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={previa}>
            <FileText className="h-4 w-4" /> Ver contrato
          </Button>
          <Button
            disabled={ocupado || falta.length > 0}
            onClick={async () => {
              const r = await executar(
                () => salvar({ data: { id: inicial.id, negocio_id: negocioId, dados: d } }),
                "Contrato salvo. Falta a aprovação do Henrique.",
              );
              if (r) onFechar();
            }}
          >
            <Check className="h-4 w-4" /> Salvar para aprovação
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviaContrato({ c, onFechar }: { c: ContratoLinha; onFechar: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const html = useMemo(() => montarContrato({ ...c.dados, numero: c.numero, ano: c.ano }), [c]);
  const codigo = codigoContrato(c.numero, c.ano);
  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="flex h-[92vh] max-w-4xl flex-col">
        <DialogHeader>
          <DialogTitle>{codigo ? `Contrato nº ${codigo}` : "Prévia do contrato"}</DialogTitle>
          <DialogDescription>
            {codigo
              ? "Para enviar: “Baixar PDF” e escolha “Salvar como PDF”. O cliente assina pelo gov.br."
              : "Rascunho: o número entra quando o Henrique aprovar. Não envie esta versão."}
          </DialogDescription>
        </DialogHeader>
        <iframe ref={frame} title="Contrato" srcDoc={html} className="min-h-0 flex-1 rounded-md border bg-white" />
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>
            Fechar
          </Button>
          <Button onClick={() => frame.current?.contentWindow?.print()}>
            <Printer className="h-4 w-4" /> Baixar PDF
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
