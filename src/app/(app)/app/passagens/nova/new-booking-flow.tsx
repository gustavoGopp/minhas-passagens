"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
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

export function NewBookingFlow({ hasKey }: { hasKey: boolean }) {
  const [mode, setMode] = useState<Mode>(hasKey ? "texto" : "manual");
  const [state, extract, extracting] = useActionState<ExtractState, FormData>(extractAction, {});
  const [preparing, startPreparing] = useTransition();
  const [saved, setSaved] = useState<number[]>([]);
  const router = useRouter();

  const drafts: BookingDraft[] = mode === "manual" ? [emptyDraft()] : (state.drafts ?? []);
  const busy = extracting || preparing;

  const onSaved = (index: number) => (id: string) => {
    const next = saved.includes(index) ? saved : [...saved, index];
    setSaved(next);
    if (next.length >= drafts.length)
      router.push(drafts.length === 1 ? `/app/passagens/${id}` : "/app");
  };

  return (
    <div className="flex flex-col gap-5">
      <div
        role="tablist"
        className="border-linha-forte grid grid-cols-3 rounded-lg border p-1 text-sm"
      >
        {(["texto", "print", "manual"] as Mode[]).map((m) => (
          <button
            key={m}
            role="tab"
            type="button"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`rounded-md px-2 py-2 ${mode === m ? "bg-marca hover:bg-brand-strong text-sobre-marca" : ""}`}
          >
            {m === "texto" ? "Colar texto" : m === "print" ? "Print/PDF" : "Manual"}
          </button>
        ))}
      </div>

      <p className="text-apagado text-sm">
        Ônibus: escolha “Ônibus” em Companhia no modo Manual, ou{" "}
        <Link className="underline underline-offset-4" href="/app/passagens/onibus">
          cole uma lista de passagens de ônibus
        </Link>
        .
      </p>

      {mode !== "manual" && !hasKey ? (
        <p className="bg-alerta-fundo rounded-lg border border-amber-300 p-3 text-sm text-amber-900 dark:border-amber-900 dark:text-amber-100">
          A leitura automática usa sua chave da Anthropic (custa centavos).{" "}
          <Link className="underline underline-offset-2" href="/app/integracoes">
            Cadastrar chave
          </Link>{" "}
          ou use o modo Manual.
        </p>
      ) : null}

      {mode === "texto" && hasKey ? (
        <form action={extract} className="flex flex-col gap-2">
          <textarea
            name="text"
            rows={8}
            required
            placeholder="Cole aqui o e-mail de confirmação da companhia ou da agência."
            className="border-linha-forte bg-superficie rounded-lg border px-3 py-2 text-base sm:text-sm"
          />
          <button
            disabled={busy}
            className="bg-marca hover:bg-brand-strong text-sobre-marca rounded-xl px-4 py-3 text-sm font-medium disabled:opacity-60"
          >
            {busy ? "Lendo…" : "Ler com IA"}
          </button>
        </form>
      ) : null}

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
            className="file:bg-linha text-sm file:mr-3 file:rounded-lg file:border-0 file:px-3 file:py-2"
          />
          <button
            disabled={busy}
            className="bg-marca hover:bg-brand-strong text-sobre-marca rounded-xl px-4 py-3 text-sm font-medium disabled:opacity-60"
          >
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
            <BookingForm initial={d} onSaved={onSaved(i)} />
          </section>
        ),
      )}
    </div>
  );
}
