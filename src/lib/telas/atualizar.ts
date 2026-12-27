import "server-only";
import { revalidatePath } from "next/cache";

/**
 * Depois de gravar, todas as telas do app leem de novo. São dez, e o mesmo dado aparece em
 * várias: dizer uma por uma deixava tela com dado velho.
 */
export const atualizarTelas = () => revalidatePath("/app", "layout");
