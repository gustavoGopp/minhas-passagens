"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { lerBusca } from "@/lib/pessoas/busca";
import {
  criarBuscas,
  dePessoa,
  listarBuscas,
  marcarComprada,
  mudarBusca,
} from "@/lib/pessoas/repo";
import { deleteMonitor, getMonitor } from "@/lib/prices/repo";
import { getProfile } from "@/lib/profiles/repo";
import { atualizarTelas } from "@/lib/telas/atualizar";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";

export interface EstadoDaBusca {
  erro?: string;
}

/** Cria a busca (ida e, se houver, volta) ou, com `id`, muda uma que já existe. */
export async function salvarBuscaAction(
  _antes: EstadoDaBusca,
  fd: FormData,
): Promise<EstadoDaBusca> {
  const user = await getCurrentUser();
  const id = z
    .uuid()
    .or(z.literal(""))
    .parse(fd.get("id") ?? "");
  const [perfil, buscas] = await Promise.all([getProfile(user.id), listarBuscas(user.id)]);
  const timeZone = perfil?.timezone || DEFAULT_TZ;
  const campo = (nome: string) => String(fd.get(nome) ?? "");
  const lida = lerBusca(
    {
      para: campo("para"),
      de: campo("de"),
      ate: campo("ate"),
      ida: campo("ida"),
      volta: id ? "" : campo("volta"),
      varia: campo("varia"),
      teto: campo("teto"),
      conexao: fd.get("conexao") === "on",
    },
    {
      hoje: utcToLocal(new Date().toISOString(), timeZone).slice(0, 10),
      // Ao editar, a própria busca não segura a escrita antiga do nome.
      nomes: buscas.filter((b) => b.id !== id).map((b) => b.para),
    },
  );
  if (!lida.ok) return { erro: lida.erro };
  if (id) {
    const antes = buscas.find((b) => b.id === id);
    if (!antes) return { erro: "Esta busca não existe mais." };
    if (antes.comprada_em) return { erro: "Esta passagem já foi comprada." };
    const ficou = await mudarBusca(user.id, antes, { para: lida.para, trecho: lida.trechos[0] });
    atualizarTelas();
    redirect(`/app/pessoas/${ficou}?salvo=1`);
  }
  await criarBuscas(user.id, lida.para, lida.trechos);
  atualizarTelas();
  redirect("/app/pessoas?salvo=1");
}

/** "Já comprei" (`comprada=true`) e "Voltar a olhar" (`false`). */
export async function compradaAction(fd: FormData) {
  const user = await getCurrentUser();
  await marcarComprada(user.id, z.uuid().parse(fd.get("id")), fd.get("comprada") === "true");
  atualizarTelas();
}

export async function apagarBuscaAction(fd: FormData) {
  const user = await getCurrentUser();
  const id = z.uuid().parse(fd.get("id"));
  if (dePessoa(await getMonitor(user.id, id))) await deleteMonitor(user.id, id);
  atualizarTelas();
  redirect("/app/pessoas");
}
