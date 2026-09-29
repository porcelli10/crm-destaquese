import { QueryTypes } from "sequelize";

import sequelize from "../../database";
import { PLATAFORMA_SQL, ROTULO_SQL, TEM_ORIGEM_SQL } from "./fechamentoPorOrigem";
import { toNumber } from "./messageTimes";

/*
 * As campanhas que já trouxeram lead para a empresa — as opções do filtro
 * "Campanha" dos Relatórios.
 *
 * Elas não podem sair do próprio relatório: ele é cortado pelo período, e
 * quem abre a tela em setembro precisa poder escolher uma campanha que rodou
 * em julho. Por isso a lista é da base INTEIRA da empresa, sem data.
 *
 * O rótulo é o MESMO da tabela "Fechamento por campanha" e do filtro
 * (`ROTULO_SQL`): o nome que aparece na opção é, por construção, o que a
 * condição do filtro compara. Uma segunda régua de rótulo aqui faria a opção
 * escolhida devolver zero leads sem nada explicando por quê.
 */

export interface CampanhaDaEmpresa {
  platform: string;
  title: string;
  leads: number;
  /** Quando o lead mais recente dessa campanha chegou. */
  lastAt: Date | null;
}

/** Teto: uma empresa com centenas de criativos não vai rolar um seletor maior. */
export const MAX_CAMPANHAS = 500;

export const campanhasDaEmpresaSql = (companyId: number): string => `
  SELECT plataforma, campanha, count(*) AS leads, max(criado) AS ultimo
    FROM (
      SELECT ${PLATAFORMA_SQL("t", "r", "o")} AS plataforma,
             ${ROTULO_SQL("t", "r", "o")} AS campanha,
             t."createdAt"               AS criado
        FROM "Tickets" t
        LEFT JOIN "TicketReferrals" r ON r."ticketId" = t."id"
        LEFT JOIN "TicketOrigins"  o ON o."ticketId" = t."id"
       WHERE t."companyId" = ${Number(companyId)}
         -- A mesma guarda do relatório: histórico importado não é
         -- atendimento desta operação, e uma campanha que só existisse nele
         -- seria uma opção que devolve zero.
         AND t."importedHistory" = false
         AND ${TEM_ORIGEM_SQL("t", "r", "o")}
    ) x
   GROUP BY 1, 2
   ORDER BY leads DESC, campanha ASC
   LIMIT ${MAX_CAMPANHAS}`;

const CampanhasDaEmpresaService = async (
  companyId: number
): Promise<CampanhaDaEmpresa[]> => {
  const linhas: any[] = await sequelize.query(
    campanhasDaEmpresaSql(companyId),
    { type: QueryTypes.SELECT }
  );

  return linhas.map(l => ({
    platform: l.plataforma,
    title: l.campanha,
    leads: toNumber(l.leads),
    lastAt: l.ultimo ? new Date(l.ultimo) : null
  }));
};

export default CampanhasDaEmpresaService;
