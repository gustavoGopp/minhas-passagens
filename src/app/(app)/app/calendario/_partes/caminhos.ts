/** Endereços do Calendário: o mês aberto, ou um dia aberto (que já diz o mês). */
export const hrefMes = (ano: number, mes: number) => `/app/viagens?ver=mes&ano=${ano}&mes=${mes}`;
export const hrefDia = (dia: string) => `/app/viagens?ver=mes&dia=${dia}`;

export const passo = (ano: number, mes: number, delta: number) => {
  const i = ano * 12 + (mes - 1) + delta;
  return { ano: Math.floor(i / 12), mes: (i % 12) + 1 };
};
