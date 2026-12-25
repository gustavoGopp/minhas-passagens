"use client";

/**
 * Erro no layout raiz: substitui o documento inteiro, então leva o próprio estilo,
 * com as cores do app repetidas aqui (src/app/globals.css) nos dois temas.
 */
const ESTILO = `
  :root { color-scheme: light; --bg:#edf2f7; --fg:#101b28; --muted:#2f3c4c; --botao:#101b28; --sobre:#ffffff; --foco:#101b28; }
  @media (prefers-color-scheme: dark) {
    :root { color-scheme: dark; --bg:#0e141b; --fg:#eaf0f5; --muted:#c9d3dd; --botao:#eaf0f5; --sobre:#0e141b; --foco:#ffcb1f; }
  }
  body { margin:0; background:var(--bg); color:var(--fg); font:16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width:420px; margin:0 auto; padding:64px 16px; display:flex; flex-direction:column; gap:12px; align-items:flex-start; }
  h1 { font-size:24px; margin:0; }
  p { margin:0; color:var(--muted); }
  button { min-height:44px; padding:0 16px; font:600 16px system-ui, sans-serif; color:var(--sobre); background:var(--botao); border:0; border-radius:6px; }
  button:focus-visible { outline:2px solid var(--foco); outline-offset:2px; }
`;

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="pt-BR">
      <body>
        <title>Erro · Minhas Passagens</title>
        <style>{ESTILO}</style>
        <main role="alert">
          <h1>O Minhas Passagens não abriu</h1>
          <p>Isso costuma passar em alguns segundos. Seus dados estão salvos.</p>
          <button type="button" onClick={() => retry()}>
            Tentar de novo
          </button>
        </main>
      </body>
    </html>
  );
}
