import Link from "next/link";
import { Ceu } from "@/components/ceu";
import { lista, acaoDeLinha, Estado, LinkButton, SectionTitle } from "@/components/ui";
import { ceuDe } from "@/lib/dia-do-voo/ceu";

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

/**
 * Página inicial (docs/DESIGN.md): o nome, um exemplo do painel com a hora
 * em destaque, o que o app faz em linhas e "Entrar com Google", o único botão cheio.
 */
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-10 px-4 py-12 sm:py-20">
      <header className="flex flex-col gap-3">
        <h1 className="font-placa text-texto-forte text-4xl font-bold sm:text-6xl">
          Minhas Passagens
        </h1>
        <p className="text-texto-medio text-lg leading-7">
          Suas passagens, preços e feriados em um só lugar. Código aberto, planos gratuitos e chaves
          de API próprias de cada pessoa.
        </p>
      </header>

      <figure
        aria-label="Exemplo de como o app mostra o próximo voo"
        className="bg-superficie m-0 overflow-hidden rounded-3xl"
      >
        <Ceu ceu={ceuDe("SDU", "07:00")} className="h-40 sm:h-52" />
        <div className="flex flex-col gap-1 p-4 sm:p-5">
          <figcaption className="text-apagado">Próximo voo (exemplo)</figcaption>
          <div className="flex flex-wrap items-center gap-x-4">
            <span className="font-placa text-texto-forte text-7xl leading-none font-bold tracking-tight tabular-nums">
              07:00
            </span>
            <span className="flex flex-col">
              <span className="font-placa text-texto-forte text-2xl leading-tight font-semibold">
                Rio → São Paulo
              </span>
              <span className="text-apagado">SDU → CGH, amanhã</span>
            </span>
          </div>
          <Estado tom="ok">Check-in aberto</Estado>
        </div>
      </figure>

      <section aria-labelledby="o-que-faz" className="flex flex-col gap-2">
        <SectionTitle id="o-que-faz">O que o app faz</SectionTitle>
        <ul className={lista}>
          {features.map((f) => (
            <li key={f.title} className="flex flex-col gap-1 py-3">
              <span className="text-texto-forte font-semibold">{f.title}</span>
              <span className="text-texto-medio">{f.text}</span>
            </li>
          ))}
        </ul>
      </section>

      <LinkButton href="/login" className="self-start">
        Entrar com Google
      </LinkButton>

      <footer className="flex flex-wrap gap-x-6">
        <a className={acaoDeLinha} href="https://github.com/gustavoGopp/minhas-passagens">
          Código no GitHub <span aria-hidden>›</span>
        </a>
        <Link className={acaoDeLinha} href="/privacidade">
          Política de Privacidade <span aria-hidden>›</span>
        </Link>
      </footer>
    </main>
  );
}
