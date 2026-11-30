import Link from "next/link";

const features = [
  {
    title: "Minhas passagens",
    text: "Registre compras colando o e-mail de confirmação, enviando um print ou PDF, ou à mão. Próximo voo em destaque e avisos de check-in, conflito, trecho faltando e compra duplicada.",
  },
  {
    title: "Monitor de preços",
    text: "Defina rotas, período e preço-alvo. O app consulta periodicamente e avisa por Telegram, push ou e-mail quando o preço chega lá ou perto.",
  },
  {
    title: "Feriados",
    text: "Nacionais, estaduais, municipais e religiosos que você escolher, destacados perto das suas viagens e datas monitoradas.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-10 px-4 py-12 sm:py-20">
      <header className="flex flex-col gap-3">
        <p className="text-apagado text-sm font-medium tracking-wide uppercase">Em construção</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Minhas Passagens</h1>
        <p className="text-apagado text-lg leading-7">
          Suas passagens, preços e feriados em um só lugar. Código aberto, planos gratuitos e chaves
          de API próprias de cada pessoa.
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-1">
        {features.map((f) => (
          <article key={f.title} className="border-linha bg-superficie rounded-xl border p-5">
            <h2 className="text-base font-semibold">{f.title}</h2>
            <p className="text-apagado mt-1 text-sm leading-6">{f.text}</p>
          </article>
        ))}
      </section>

      <p>
        <Link
          href="/login"
          className="bg-marca hover:bg-brand-strong text-sobre-marca inline-block rounded-xl px-4 py-3 text-sm font-medium"
        >
          Entrar com Google
        </Link>
      </p>

      <footer className="text-apagado text-sm">
        Acompanhe o andamento no{" "}
        <a
          className="text-texto-forte font-medium underline underline-offset-4"
          href="https://github.com/gustavoGopp/minhas-passagens"
        >
          repositório no GitHub
        </a>
        .{" "}
        <Link className="underline underline-offset-4" href="/privacidade">
          Política de Privacidade
        </Link>
      </footer>
    </main>
  );
}
