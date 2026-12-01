import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Tudo, exceto estáticos, imagens e rotas autenticadas por segredo próprio
    // (webhooks e o calendário no celular, lido pelo link secreto; liberado pelo dono em 01/12).
    "/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|api/jobs|api/inbound|api/telegram|api/calendario/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
