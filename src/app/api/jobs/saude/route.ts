import { connection, NextResponse } from "next/server";
import { isTickStale } from "@/lib/jobs/health";
import { comPrazo } from "@/lib/jobs/prazo";
import { getConfig } from "@/lib/notify/config";

/**
 * O app, o banco e o agendador estão de pé? Resposta pública, para um vigia de fora do
 * app: só diz "ok" ou não, sem dado de ninguém nem texto de erro.
 */
export async function GET() {
  await connection(); // conferido a cada pedido, não no build
  const cfg = await comPrazo(getConfig(["last_tick_at"])).catch(() => null);
  const banco = cfg ? "ok" : "fora";
  const agendador = !cfg
    ? "desconhecido"
    : isTickStale(cfg.last_tick_at, new Date().toISOString())
      ? "parado"
      : "ok";
  const ok = agendador === "ok";
  return NextResponse.json({ ok, banco, agendador }, { status: ok ? 200 : 503 });
}
