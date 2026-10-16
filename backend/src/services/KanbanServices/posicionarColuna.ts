import Tag from "../../models/Tag";

/*
 * Põe uma coluna LOGO DEPOIS de outra no quadro (16/10/2026, pedido do Fábio:
 * "Orçamento enviado" e "Recuperar orçamento" nasciam no fim do quadro, longe de
 * "Agendado"/"Vai sem agendar", onde fazem sentido).
 *
 * O quadro inteiro é renumerado 0..n-1 — a mesma coisa que o arrastar do painel
 * faz (PUT /tags/reorder). Só mexer na posição da coluna movida não basta: há
 * quadros com várias colunas na mesma posição (o default do Tag é 0), e aí a
 * ordem cai no id e a coluna "depois" de outra pode aparecer antes dela.
 */

/** Ordem nova dos ids, mantendo as demais colunas como estão. Pura, para testar. */
export function ordemComColunaDepois(
  colunas: Array<{ id: number; position?: number | null }>,
  moverId: number,
  depoisDeId: number
): number[] {
  const atual = colunas
    .slice()
    .sort(
      (a, b) =>
        (Number(a.position) || 0) - (Number(b.position) || 0) || a.id - b.id
    )
    .map(c => c.id);
  if (moverId === depoisDeId || !atual.includes(moverId) || !atual.includes(depoisDeId)) {
    return atual;
  }
  const sem = atual.filter(id => id !== moverId);
  sem.splice(sem.indexOf(depoisDeId) + 1, 0, moverId);
  return sem;
}

/** Grava a ordem nova; só atualiza quem mudou de posição. Devolve a posição final da coluna movida. */
export async function posicionarColunaDepois(
  companyId: number,
  pipelineId: number,
  moverId: number,
  depoisDeId: number
): Promise<number> {
  const colunas = await Tag.findAll({
    where: { companyId, kanban: 1, pipelineId },
    attributes: ["id", "position"],
    raw: true
  });
  const ordem = ordemComColunaDepois(colunas as any, moverId, depoisDeId);
  const posAtual = new Map(colunas.map(c => [c.id, Number(c.position) || 0]));
  for (let i = 0; i < ordem.length; i += 1) {
    if (posAtual.get(ordem[i]) !== i) {
      // eslint-disable-next-line no-await-in-loop
      await Tag.update({ position: i }, { where: { id: ordem[i], companyId } });
    }
  }
  return ordem.indexOf(moverId);
}
