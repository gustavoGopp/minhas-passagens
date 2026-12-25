/**
 * "Comprei, mas não vou usar" (exemplos 16 a 21, aprovados pelo dono em 25/12/2026): a
 * passagem fica guardada e nos gastos, e sai de tudo que ajuda a viajar. Lógica pura.
 */
import { z } from "zod";

/** `nao_viajo`: não faz a viagem. `outro_jeito`: o trecho volta a faltar comprar. */
export const semUsoSchema = z.enum(["nao_viajo", "outro_jeito"]);
export type SemUso = z.infer<typeof semUsoSchema>;

export const emUso = (f: { sem_uso?: SemUso | null }) => !f.sem_uso;
