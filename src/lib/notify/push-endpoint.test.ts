import { describe, expect, it, vi } from "vitest";
import { endpointDePushConhecido } from "./push-endpoint";

// PR 3 do plano de 02/12 (B3): o servidor só envia push para serviços de push
// conhecidos, por https. O endereço vem do navegador e não é confiável.
describe("endereço de push", () => {
  it.each([
    ["Google (Chrome, Edge no Android)", "https://fcm.googleapis.com/fcm/send/abc:APA91b"],
    ["Mozilla (Firefox)", "https://updates.push.services.mozilla.com/wpush/v2/gAAAAA"],
    ["Apple (Safari, iPhone)", "https://web.push.apple.com/QGuQyavXutnMH"],
    ["Microsoft (Edge no Windows)", "https://wns2-par02p.notify.windows.com/w/?token=BQYAAA"],
    // A Apple orienta liberar *.push.apple.com (revisão em sessão limpa do PR 106).
    ["Apple, outro subdomínio de push.apple.com", "https://web2.push.apple.com/QGuQyavXutnMH"],
  ])("aceita %s", (_, url) => {
    expect(endpointDePushConhecido(url)).toBe(true);
  });

  it.each([
    ["http sem s", "http://fcm.googleapis.com/fcm/send/abc"],
    ["IP interno", "https://10.0.0.5/push"],
    ["IP de metadados da nuvem", "https://169.254.169.254/latest"],
    ["localhost", "https://localhost:3000/push"],
    ["domínio estranho", "https://evil.example.com/push"],
    ["domínio que imita o Google", "https://fcm.googleapis.com.evil.com/x"],
    ["serviço conhecido no caminho", "https://evil.com/fcm.googleapis.com/x"],
    ["usuário e senha antes do domínio", "https://fcm.googleapis.com@evil.com/x"],
    ["porta fora do padrão", "https://fcm.googleapis.com:8443/fcm/send/abc"],
    ["sufixo da Microsoft sem subdomínio", "https://notify.windows.com/x"],
    ["sufixo da Apple sem subdomínio", "https://push.apple.com/x"],
    ["domínio que imita a Apple", "https://evilpush.apple.com.evil.com/x"],
    ["texto que não é endereço", "fcm.googleapis.com"],
  ])("recusa %s", (_, url) => {
    expect(endpointDePushConhecido(url)).toBe(false);
  });
});

vi.mock("server-only", () => ({}));
const enviar = vi.fn(async () => ({}));
vi.mock("web-push", () => ({ default: { sendNotification: enviar } }));
const { sendPush } = await import("./channels");

describe("envio de push", () => {
  const vapid = { publicKey: "p", privateKey: "k", subject: "mailto:x@example.com" };
  const aviso = { title: "t", body: "b", url: "/app" };
  const sub = (endpoint: string) => ({
    id: "1",
    endpoint,
    p256dh: "p".repeat(20),
    auth: "a".repeat(8),
  });

  it("não envia para endereço desconhecido já gravado", async () => {
    enviar.mockClear();
    expect(await sendPush(vapid, sub("https://10.0.0.5/push"), aviso)).toBe("error");
    expect(enviar).not.toHaveBeenCalled();
  });

  it("envia para serviço conhecido", async () => {
    enviar.mockClear();
    expect(await sendPush(vapid, sub("https://fcm.googleapis.com/fcm/send/abc"), aviso)).toBe("ok");
    expect(enviar).toHaveBeenCalledOnce();
  });
});
