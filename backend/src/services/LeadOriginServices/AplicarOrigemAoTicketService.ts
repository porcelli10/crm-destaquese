import TicketOrigin from "../../models/TicketOrigin";
import LeadOriginRule from "../../models/LeadOriginRule";
import { logger } from "../../utils/logger";

/**
 * O ÚNICO lugar que grava em `TicketOrigins`.
 *
 * Recebe uma lista de atendimentos porque os dois caminhos que atribuem origem
 * são o mesmo trabalho em escalas diferentes: a mensagem que acabou de chegar
 * (um ticket) e o backfill de uma regra recém-confirmada (centenas). Com duas
 * implementações, uma copiaria o nome da campanha e a outra faria join, e a
 * divergência apareceria meses depois como "a origem do card não bate com o
 * relatório".
 *
 * ## `ignoreDuplicates`, e não "ler antes para ver se já existe"
 *
 * A trava é o índice único em `ticketId`. Ler-comparar-gravar deixa uma janela
 * entre a leitura e a escrita — e aqui há concorrência de verdade: duas
 * mensagens do mesmo cliente chegando juntas passariam as duas pela
 * comparação. É a mesma razão do `UPDATE ... WHERE stock >= :qtd` do estoque e
 * do débito de SMS.
 *
 * ## A origem é uma FOTOGRAFIA da regra
 *
 * `plataforma`, `campanha` e `marcador` são copiados. Renomear a campanha
 * amanhã não reescreve o que já aconteceu, e apagar a regra não apaga a origem
 * de milhares de atendimentos (a FK é `SET NULL`).
 *
 * Nunca lança: perder a origem é ruim, derrubar a gravação da mensagem do
 * cliente é pior.
 */
const AplicarOrigemAoTicketService = async (
  ticketIds: number[],
  companyId: number,
  regra: LeadOriginRule
): Promise<number> => {
  if (!ticketIds?.length || !regra) return 0;

  try {
    const criadas = await TicketOrigin.bulkCreate(
      ticketIds.map(ticketId => ({
        ticketId,
        companyId,
        ruleId: regra.id,
        plataforma: regra.plataforma,
        campanha: regra.campanha || null,
        marcador: regra.marcador
      })) as any,
      { ignoreDuplicates: true }
    );

    // O Postgres devolve as linhas pedidas mesmo quando o conflito descartou
    // parte delas, então o retorno do `bulkCreate` não é a contagem real.
    // Quem quiser o número exato conta na tabela; aqui o valor serve de teto.
    return criadas.length;
  } catch (err) {
    logger.error(
      `Falha ao atribuir origem "${regra.plataforma}" a ${ticketIds.length} atendimento(s) da empresa ${companyId}: ${err}`
    );
    return 0;
  }
};

export default AplicarOrigemAoTicketService;
