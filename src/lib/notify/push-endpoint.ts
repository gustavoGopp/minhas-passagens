/**
 * Serviços de push dos navegadores (B3). O endereço de inscrição vem do navegador e
 * não é confiável: o servidor só envia para estes, por https e na porta padrão.
 */
const EXATOS = new Set([
  "fcm.googleapis.com", // Google: Chrome e Edge no Android
  "updates.push.services.mozilla.com", // Mozilla: Firefox
  "web.push.apple.com", // Apple: Safari e iPhone
]);
/** Microsoft (Edge no Windows): wns2-xxx.notify.windows.com, com subdomínio. */
const SUFIXOS = [".notify.windows.com"];

export function endpointDePushConhecido(endereco: string): boolean {
  let url: URL;
  try {
    url = new URL(endereco);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return EXATOS.has(host) || SUFIXOS.some((s) => host.endsWith(s) && host.length > s.length);
}
