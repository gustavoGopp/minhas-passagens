"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useRef, useState, useTransition, type RefObject } from "react";
import { semApagar } from "@/components/sem-apagar";
import { acaoDeLinha, button } from "@/components/ui";
import { partidaNaData } from "@/lib/trips/data-do-endereco";
import { emptyDraft, type BookingDraft } from "@/lib/trips/draft";
import { extractAction, type ExtractState } from "../actions";
import { BookingForm } from "../booking-form";

type Mode = "texto" | "print" | "manual";

/** Reduz prints grandes para JPEG de até 2000 px, cabendo no limite de envio. */
async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 1_500_000) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  return blob ? new File([blob], "print.jpg", { type: "image/jpeg" }) : file;
}

/**
 * Rascunho manual; vindo de "Adicionar trecho", já com a rota no trecho 1; vindo de um
 * dia do Calendário, já com a data na partida (a hora começa em 00:00). A companhia começa
 * sem escolha (M2): esquecer de trocar não salva uma passagem da Gol como Azul.
 */
function rascunhoManual(rota: { de: string; para: string } | null, data: string | null) {
  const vazio = emptyDraft();
  const d: BookingDraft = {
    ...vazio,
    airline: "",
    legs: vazio.legs.map((l) => ({ ...l, airline: "" })),
  };
  if (rota) d.legs[0] = { ...d.legs[0], origin: rota.de, destination: rota.para };
  if (data) d.legs[0] = { ...d.legs[0], departure_local: partidaNaData(data) };
  return d;
}

export function NewBookingFlow({
  hasKey,
  rota = null,
  data = null,
}: {
  hasKey: boolean;
  /** De "Adicionar trecho": abre em "Manual" com origem e destino preenchidos. */
  rota?: { de: string; para: string } | null;
  /** De "Adicionar passagem nesta data": abre em "Manual" com a data na partida. */
  data?: string | null;
}) {
  const [mode, setMode] = useState<Mode>(rota || data || !hasKey ? "manual" : "texto");
  const texto = useRef<HTMLFormElement>(null);
  const [state, extract, extracting] = useActionState<ExtractState, FormData>(async (antes, fd) => {
    const r = await extractAction(antes, fd);
    // Lido: o e-mail colado sai da tela. Com erro, fica, para tentar de novo.
    if (r.drafts?.length) texto.current?.reset();
    return r;
  }, {});
  const [preparing, startPreparing] = useTransition();
  const [saved, setSaved] = useState<number[]>([]);
  const router = useRouter();

  const drafts: BookingDraft[] =
    mode === "manual" ? [rascunhoManual(rota, data)] : (state.drafts ?? []);
  const busy = extracting || preparing;

  const onSaved = (index: number) => (id: string) => {
    const next = saved.includes(index) ? saved : [...saved, index];
    setSaved(next);
    if (next.length >= drafts.length)
      router.push(
        drafts.length === 1
          ? `/app/passagens/${id}?salvo=1`
          : `/app/passagens?salvas=${drafts.length}`,
      );
  };

  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label="Como cadastrar" className="border-linha flex gap-1 border-b">
        {(["texto", "print", "manual"] as Mode[]).map((m) => (
          <button
            key={m}
            role="tab"
            type="button"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`-mb-px min-h-11 border-b-2 px-3 text-base ${
              mode === m
                ? "border-texto-forte text-texto-forte font-semibold"
                : "text-apagado hover:text-texto-forte border-transparent"
            }`}
          >
            {m === "texto" ? "Colar texto" : m === "print" ? "Print ou PDF" : "Manual"}
          </button>
        ))}
      </div>

      <div className="flex flex-col items-start">
        {mode !== "manual" ? (
          <p className="text-apagado text-sm">
            Ônibus: escolha “Ônibus” em Companhia no modo Manual, ou cole várias de uma vez.
          </p>
        ) : null}
        <Link className={acaoDeLinha} href="/app/passagens/onibus">
          Colar uma lista de passagens de ônibus <span aria-hidden>›</span>
        </Link>
      </div>

      {mode !== "manual" && !hasKey ? (
        <div className="border-linha-forte bg-fundo-sutil text-texto-forte flex flex-col items-start rounded-lg border px-3 pt-3 text-sm">
          <p>
            A leitura automática usa sua chave da Anthropic (custa centavos). Sem ela, use o modo
            Manual.
          </p>
          <Link className={acaoDeLinha} href="/app/integracoes">
            Cadastrar chave em Integrações <span aria-hidden>›</span>
          </Link>
        </div>
      ) : null}

      {mode === "texto" && hasKey ? <ColarTexto form={texto} ler={extract} busy={busy} /> : null}

      {mode === "print" && hasKey ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const file = fd.get("file");
            startPreparing(async () => {
              if (file instanceof File && file.size > 0) fd.set("file", await shrinkImage(file));
              extract(fd);
            });
          }}
        >
          <input
            name="file"
            type="file"
            accept="image/*,application/pdf"
            required
            className="file:bg-fundo-sutil file:text-texto-forte min-h-11 text-base file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:px-3"
          />
          <button disabled={busy} className={`${button.primary} disabled:opacity-60`}>
            {busy ? "Lendo…" : "Ler com IA"}
          </button>
        </form>
      ) : null}

      {mode !== "manual" && state.error ? (
        <p role="alert" className="text-erro text-sm">
          {state.error}
        </p>
      ) : null}
      {mode !== "manual" && state.warnings?.length ? (
        <ul className="bg-fundo-sutil text-texto-medio list-disc rounded-lg p-3 pl-6 text-sm">
          {state.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      ) : null}

      {drafts.length > 0 && mode !== "manual" ? (
        <p className="text-apagado text-sm">
          Confira os dados antes de salvar
          {drafts.length > 1 ? ` (${drafts.length} reservas encontradas)` : ""}.
        </p>
      ) : null}

      {drafts.map((d, i) =>
        saved.includes(i) ? (
          <p key={i} className="text-sucesso text-sm">
            Reserva {d.locator || i + 1} salva.
          </p>
        ) : (
          <section key={`${mode}-${i}-${d.locator}`} className="flex flex-col gap-2">
            {drafts.length > 1 ? (
              <h2 className="font-semibold">Reserva {d.locator || i + 1}</h2>
            ) : null}
            <BookingForm
              initial={d}
              onSaved={onSaved(i)}
              conferirHora={mode === "manual" && Boolean(data)}
            />
          </section>
        ),
      )}
    </div>
  );
}

/** O e-mail colado, para ler com IA. */
function ColarTexto({
  form,
  ler,
  busy,
}: {
  form: RefObject<HTMLFormElement | null>;
  ler: (fd: FormData) => void;
  busy: boolean;
}) {
  return (
    <form ref={form} {...semApagar(ler)} className="flex flex-col gap-2">
      <textarea
        name="text"
        rows={8}
        required
        placeholder="Cole aqui o e-mail de confirmação da companhia ou da agência."
        className="border-linha-forte bg-superficie text-texto-forte rounded-lg border px-3 py-2 text-base"
      />
      <button disabled={busy} className={`${button.primary} disabled:opacity-60`}>
        {busy ? "Lendo…" : "Ler com IA"}
      </button>
    </form>
  );
}
