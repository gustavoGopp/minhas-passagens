import type { NextConfig } from "next";
import { ENDERECOS_ANTIGOS } from "./src/lib/telas/enderecos";

/**
 * Cabeçalhos de segurança básicos para todas as rotas. A CSP completa (com nonce
 * pelo proxy) fica para um passo seguinte; aqui só frame-ancestors, que impede o
 * app de ser embutido em outro site (clickjacking em "Apagar conta", por exemplo).
 */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(self), geolocation=(), payment=(), browsing-topics=()",
  },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Prints e PDFs de confirmação para a extração (limite da Vercel: 4,5 MB).
    serverActions: { bodySizeLimit: "4mb" },
  },
  /** Endereços das telas antigas (e-mails e avisos já entregues). Provisório: 307. */
  async redirects() {
    return ENDERECOS_ANTIGOS.map((e) => ({ ...e, permanent: false }));
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // Service worker sempre na versão nova (guia de PWA do Next).
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
