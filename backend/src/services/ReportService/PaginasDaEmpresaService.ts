import { QueryTypes } from "sequelize";

import sequelize from "../../database";
import { toNumber } from "./messageTimes";

/*
 * As páginas do site que já trouxeram lead — as opções do filtro "Página do
 * site" dos Relatórios. Da base INTEIRA, sem data, pela mesma razão do filtro
 * de campanha: quem abre a tela em dezembro precisa poder escolher a página
 * que rodou em outubro.
 *
 * Só existem desde 2026-10-14, quando a landing passou a registrar o clique
 * com a URL; a origem pela frase do wa.me não tem página.
 */
export const MAX_PAGINAS = 200;

export interface PaginaDaEmpresa {
  page: string;
  leads: number;
}

const PaginasDaEmpresaService = async (
  companyId: number
): Promise<PaginaDaEmpresa[]> => {
  const linhas: any[] = await sequelize.query(
    `SELECT o."pagina" AS pagina, count(*) AS leads
       FROM "TicketOrigins" o
       JOIN "Tickets" t ON t."id" = o."ticketId"
      WHERE o."companyId" = :companyId
        AND o."pagina" IS NOT NULL
        AND t."importedHistory" = false
      GROUP BY 1
      ORDER BY leads DESC, pagina ASC
      LIMIT ${MAX_PAGINAS}`,
    { type: QueryTypes.SELECT, replacements: { companyId: Number(companyId) } }
  );

  return linhas.map(l => ({ page: l.pagina, leads: toNumber(l.leads) }));
};

export default PaginasDaEmpresaService;
