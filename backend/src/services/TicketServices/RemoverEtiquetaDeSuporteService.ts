import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import EmitTicketUpdate from "./EmitTicketUpdate";

/**
 * O nome da etiqueta que decide a aba "Suporte" da lista de atendimentos.
 *
 * **Não há coluna no banco marcando "esta é a etiqueta de suporte".** A aba
 * (`TicketsManagerTabs`, no frontend) acha a etiqueta pelo NOME, comparando em
 * minúsculas e sem espaços nas pontas — e este serviço tem de usar exatamente
 * a mesma regra, senão a aba mostra o ticket e o Retornar não consegue tirá-lo
 * de lá. Se um dia isso virar configuração, os dois lados mudam juntos.
 */
export const NOME_DA_ETIQUETA_DE_SUPORTE = "suporte";

/**
 * Tira o ticket da fila de **Suporte**, e só dela.
 *
 * ## O que essa etiqueta significa nas duas telas
 *
 * | Onde | O que ela decide |
 * |---|---|
 * | Atendimentos | a aba: `Aguardando` é `pending` SEM ela; `Suporte` é `pending` COM ela |
 * | Kanban | a coluna "Suporte" |
 *
 * ## Por que só ela, e não todas as colunas
 *
 * "Suporte" é fila de espera: alguém precisa pegar. "Agendado", "Serviço
 * finalizado" e "Fechado" são ETAPAS do funil — apagá-las ao devolver o
 * atendimento jogaria fora a informação de onde o lead estava, que é
 * justamente o que aquelas colunas guardam. Decisão do Fabio em 2026-08-18,
 * depois de uma primeira versão que limpava todas.
 *
 * ## Por que não passa pelo `SetTicketKanbanColumnService`
 *
 * Aquele serviço é o "trocar de coluna" — ele tira o card de todas as colunas
 * e o põe em uma. Aqui a operação é outra: sair de UMA etiqueta específica,
 * preservando qualquer outra. Forçar isso lá dentro faria o serviço de coluna
 * responder por duas regras diferentes e a próxima pessoa teria de descobrir
 * qual delas está em jogo.
 */
const RemoverEtiquetaDeSuporteService = async ({
  ticketId,
  companyId
}: {
  ticketId: number;
  companyId: number;
}): Promise<{ removida: boolean }> => {
  const tags = await Tag.findAll({ where: { companyId } });

  const suporte = tags.find(
    t => (t.name || "").trim().toLowerCase() === NOME_DA_ETIQUETA_DE_SUPORTE
  );

  // Empresa sem essa etiqueta não tem a aba Suporte: não há o que fazer.
  if (!suporte) return { removida: false };

  const removidas = await TicketTag.destroy({
    where: { ticketId, tagId: suporte.id }
  });

  if (!removidas) return { removida: false };

  // Só avisa a interface quando algo mudou de verdade — um emit por devolução
  // de ticket que nunca esteve em Suporte é trabalho para todo mundo que
  // estiver com a tela aberta.
  await EmitTicketUpdate(ticketId, companyId);

  return { removida: true };
};

export default RemoverEtiquetaDeSuporteService;
