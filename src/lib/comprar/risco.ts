/**
 * Agências em recuperação judicial (a 123 Milhas e a MaxMilhas, no mesmo processo; conferido em
 * 25/12/2026). O dono quis vê-las, com o risco escrito ao lado. Lógica pura.
 */
export function emRecuperacaoJudicial(vendedor: string): boolean {
  return /^(123|max)milhas/.test(vendedor.toLowerCase().replace(/[^a-z0-9]/g, ""));
}
