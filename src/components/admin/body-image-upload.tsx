import { useId, useState } from "react";
import { Loader2 } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { stamp, toJpeg } from "@/components/admin/cover-upload";

/* Fotos no meio da matéria (opcional). Escolha 1 foto, ou 2 a 3 para sair lado a lado, escreva a
   legenda com o crédito e o site insere no fim do texto o bloco pronto em markdown, que pode ser
   movido para o ponto certo. Mesma redução e mesmo bucket da capa; só administradores enviam. */

const ACCEPT = "image/jpeg,image/png,image/webp";
const MAX_BYTES = 15 * 1024 * 1024;

export function BodyImageUpload({
  slug,
  onInsert,
}: {
  slug: string;
  onInsert: (md: string) => void;
}) {
  const fileId = useId();
  const capId = useId();
  const [legenda, setLegenda] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [inputKey, setInputKey] = useState(0);

  async function onFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []).slice(0, 3);
    setMsg(null);
    const reset = () => setInputKey((k) => k + 1);
    if (!files.length) return;
    const s = slug.trim();
    if (!/^[a-z0-9-]{3,}$/.test(s)) {
      setMsg({ ok: false, t: "Preencha o slug da matéria antes de enviar fotos." });
      return reset();
    }
    if (files.some((f) => !ACCEPT.split(",").includes(f.type) || f.size > MAX_BYTES)) {
      setMsg({ ok: false, t: "Use JPEG, PNG ou WebP de até 15 MB." });
      return reset();
    }
    setBusy(true);
    try {
      const urls: string[] = [];
      for (const [i, f] of files.entries()) {
        const jpeg = await toJpeg(f);
        const path = `${s}/texto-${stamp()}-${i + 1}.jpg`;
        const { error } = await supabase.storage.from("covers").upload(path, jpeg, {
          contentType: "image/jpeg",
          cacheControl: "31536000",
          upsert: false,
        });
        if (error) throw new Error(error.message);
        urls.push(supabase.storage.from("covers").getPublicUrl(path).data.publicUrl);
      }
      const cap = legenda.trim().replace(/"/g, "'") || "Foto: divulgação";
      const md = urls
        .map((u, i) => `![${i === 0 ? cap : ""}](${u}${i === 0 ? ` "${cap}"` : ""})`)
        .join(" ");
      onInsert(md);
      setLegenda("");
      setMsg({
        ok: true,
        t: `${urls.length === 1 ? "Foto inserida" : `${urls.length} fotos inseridas lado a lado`} no fim do texto. Mova o bloco para o ponto certo e salve.`,
      });
    } catch (err) {
      setMsg({
        ok: false,
        t: `Não foi possível enviar: ${err instanceof Error ? err.message : "erro desconhecido"}.`,
      });
    } finally {
      setBusy(false);
      reset();
    }
  }

  return (
    <div className="space-y-2 rounded-md border border-dashed border-input p-3">
      <p className="text-sm font-medium">Fotos no meio do texto (opcional)</p>
      <p className="text-xs text-muted-foreground">
        Só quando houver outras fotos além da capa. 1 foto ocupa a largura do texto; 2 ou 3 saem
        lado a lado.
      </p>
      <div className="space-y-1.5">
        <Label htmlFor={capId}>Legenda e crédito</Label>
        <Input
          id={capId}
          value={legenda}
          onChange={(e) => setLegenda(e.target.value)}
          placeholder="Ex.: Fulana na sede da empresa. Foto: divulgação"
          maxLength={180}
        />
      </div>
      <div className="flex items-center gap-2">
        <Label htmlFor={fileId} className="sr-only">
          Escolher fotos
        </Label>
        <Input
          key={inputKey}
          id={fileId}
          type="file"
          accept={ACCEPT}
          multiple
          onChange={onFiles}
          disabled={busy}
          className="cursor-pointer"
        />
        {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-label="Enviando" /> : null}
      </div>
      {msg ? (
        <p
          className={"text-xs " + (msg.ok ? "text-emerald-700" : "text-destructive")}
          role="status"
        >
          {msg.t}
        </p>
      ) : null}
    </div>
  );
}
