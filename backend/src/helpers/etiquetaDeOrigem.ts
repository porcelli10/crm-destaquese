/**
 * Qual etiqueta da empresa é a de uma ORIGEM ("Orgânico", "Tráfego Pago").
 *
 * A empresa liga a marcação automática criando a etiqueta — ver
 * `MarcarLeadOrganicoService`. O nome aceito é o exato ou o mesmo nome depois
 * de um grupo separado por " | " ("ORIGEM | Orgânico"): é o jeito que o RC Tech
 * (empresa 52, 29/10/2026) organiza as etiquetas em grupos (ASSUNTO, ORIGEM,
 * MODALIDADE...), e exigir o nome solto o obrigaria a quebrar o padrão só nessas
 * duas.
 *
 * Mesma régua do `MarcarLeadOrganicoService`: ignora maiúscula e espaço, mas
 * **não acento** ("Organico" e "Orgânico" são etiquetas diferentes na tela).
 * E é nome INTEIRO, não "contém": a empresa 52 já tinha "TRAFEGO PAGO NOVA
 * ESTRATEGIA", que é campanha dela, não a origem.
 *
 * O nome exato vence o agrupado: quem já tinha "Orgânico" segue usando a mesma
 * etiqueta mesmo que crie um "ORIGEM | Orgânico" depois.
 */
const limpar = (s?: string | null): string =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

export const ehNomeExato = (nome: string | null | undefined, alvo: string): boolean =>
  limpar(nome) === limpar(alvo);

export const ehNomeAgrupado = (nome: string | null | undefined, alvo: string): boolean => {
  const n = limpar(nome);
  const i = n.lastIndexOf("|");
  if (i <= 0) return false;
  return n.slice(0, i).trim().length > 0 && n.slice(i + 1).trim() === limpar(alvo);
};

export const escolherEtiquetaDeOrigem = <T extends { name?: string | null }>(
  tags: T[],
  alvo: string
): T | null =>
  tags.find(t => ehNomeExato(t.name, alvo)) ||
  tags.find(t => ehNomeAgrupado(t.name, alvo)) ||
  null;
