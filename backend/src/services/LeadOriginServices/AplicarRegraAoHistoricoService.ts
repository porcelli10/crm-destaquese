import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import LeadOriginRule from "../../models/LeadOriginRule";
import TicketOrigin from "../../models/TicketOrigin";
import AplicarOrigemAoTicketService from "./AplicarOrigemAoTicketService";
import { expressaoSemAcento } from "../../helpers/buscaSemAcento";
import { MINIMO_DE_CARACTERES } from "../../helpers/marcadorDeOrigem";

/**
 * Aplica uma regra recém-confirmada aos atendimentos que já existem.
 *
 * ## Isto é o que separa este caminho do referral da Meta
 *
 * O referral chega uma vez e some: o que não for gravado no instante do
 * webhook está perdido para sempre. O marcador é diferente — ele **está no
 * `Messages`, já gravado**. Confirmar uma frase hoje atribui origem a tudo que
 * chegou com ela desde sempre, e o Kanban nasce com a informação em vez de
 * começar a acumular do zero. Nenhuma outra fonte de origem tem essa
 * propriedade, e é por isso que a confirmação chama o backfill em vez de só
 * gravar a regra.
 *
 * Medido em produção em 2026-08-19: a varredura das 446 mil mensagens da
 * empresa 9 levou **882 ms** e encontrou **982 atendimentos** para uma única
 * frase. Cabe numa requisição, então a tela informa o número de verdade em vez
 * de "iniciado" — não há por que jogar isto para segundo plano.
 *
 * ## Qualquer mensagem recebida, e o histórico importado também
 *
 * Não só a primeira: a mesma frase reaparece quando o cliente clica no link de
 * novo, e o índice único faz a primeira valer. O `importedHistory` entra
 * porque a frase é a mesma — a conversa veio do CRM antigo, mas o lead veio do
 * mesmo anúncio.
 */
const AplicarRegraAoHistoricoService = async (
  regra: LeadOriginRule
): Promise<number> => {
  if (!regra || regra.status !== "confirmada") return 0;

  const corpoNormalizado = `btrim(regexp_replace(${expressaoSemAcento(
    "m.body"
  // As duas barras são obrigatórias, e `[[:space:]]` não serve — o porquê das
  // duas coisas está em `SugerirMarcadoresService`, que usa a mesma expressão.
  )}, '\\s+', ' ', 'g'))`;

  const linhas = await sequelize.query<{ ticketId: number }>(
    `
    SELECT DISTINCT m."ticketId"
      FROM "Messages" m
     WHERE m."companyId" = :companyId
       AND m."fromMe" = false
       AND m.body IS NOT NULL
       -- Comprimento antes da normalização: descarta a maior parte das
       -- mensagens sem pagar o regexp em cada uma.
       AND length(m.body) >= :minCaracteres
       AND ${corpoNormalizado} = :marcador
    `,
    {
      type: QueryTypes.SELECT,
      replacements: {
        companyId: regra.companyId,
        minCaracteres: MINIMO_DE_CARACTERES,
        marcador: regra.marcador
      }
    }
  );

  const ticketIds = linhas.map(l => l.ticketId).filter(Boolean);
  if (ticketIds.length) {
    await AplicarOrigemAoTicketService(ticketIds, regra.companyId, regra);
  }

  // A contagem vem da TABELA, não do retorno do insert: com
  // `ignoreDuplicates` o Postgres não informa quantas linhas o conflito
  // descartou, e anunciar o número pedido faria a tela dizer "982 atendimentos
  // marcados" numa segunda rodada que não marcou nenhum.
  return TicketOrigin.count({ where: { ruleId: regra.id } });
};

export default AplicarRegraAoHistoricoService;
