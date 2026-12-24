import { startTransition, type FormEvent } from "react";

/**
 * Props do <form> de uma ação que não deve apagar o que a pessoa preencheu.
 *
 * O React limpa o formulário quando a ação termina, até com erro: os campos perdem o texto e
 * os <select> voltam para a primeira opção gravada, mesmo que o valor no React seja outro.
 * Aqui a ação é chamada pelo envio, sem essa limpeza. `action` continua no <form> para o
 * envio antes de o JavaScript carregar. Quem quer limpar depois de salvar faz isso à mão.
 */
export function semApagar(action: (fd: FormData) => void) {
  return {
    action,
    onSubmit: (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      startTransition(() => action(fd));
    },
  };
}
