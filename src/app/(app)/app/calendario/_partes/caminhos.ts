/** Endereços do Calendário: o mês aberto, ou um dia aberto (que já diz o mês). */
export const hrefMes = (ano: number, mes: number) => `/app/calendario?ano=${ano}&mes=${mes}`;
export const hrefDia = (dia: string) => `/app/calendario?dia=${dia}`;

export const passo = (ano: number, mes: number, delta: number) => {
  const i = ano * 12 + (mes - 1) + delta;
  return { ano: Math.floor(i / 12), mes: (i % 12) + 1 };
};
