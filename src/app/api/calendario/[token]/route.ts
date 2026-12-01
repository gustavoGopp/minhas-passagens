import { connection, NextResponse } from "next/server";
import { carregarCalendario } from "@/lib/calendar/feed";
import { getRequestOrigin } from "@/lib/request-origin";

/**
 * Calendário no celular (.ics). Sem sessão: quem tem o link secreto vê os voos
 * ativos daquela pessoa. Nunca fica em cache, para o calendário receber a versão
 * atual. Fora da proteção de login (src/proxy.ts), com o sim do dono em 01/12.
 */
const CABECALHOS = {
  "cache-control": "no-store, private, max-age=0",
  "x-robots-tag": "noindex, nofollow",
  "referrer-policy": "no-referrer",
};

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await ctx.params;
  const r = await carregarCalendario(token, await getRequestOrigin(), new Date().toISOString());
  if (r.status === 404) {
    return new NextResponse("Calendário não encontrado.", {
      status: 404,
      headers: { ...CABECALHOS, "content-type": "text/plain; charset=utf-8" },
    });
  }
  return new NextResponse(r.body, {
    headers: {
      ...CABECALHOS,
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'inline; filename="minhas-passagens.ics"',
    },
  });
}
