import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import LeadOriginRule from "../../models/LeadOriginRule";

/**
 * As regras já decididas, com quantos atendimentos cada uma explica.
 *
 * A contagem vem de `TicketOrigins` por `ruleId`, numa consulta agrupada — não
 * um `count` por regra dentro de um laço, que faria N consultas para desenhar
 * uma tabela.
 */

export interface RegraComUso {
  id: number;
  marcador: string;
  exemplo: string;
  plataforma: string;
  campanha: string | null;
  status: string;
  atendimentos: number;
  createdAt: Date;
}

const ListarRegrasDeOrigemService = async (
  companyId: number
): Promise<RegraComUso[]> => {
  const regras = await LeadOriginRule.findAll({
    where: { companyId },
    order: [["status", "ASC"], ["createdAt", "DESC"]]
  });

  if (!regras.length) return [];

  const usos = await sequelize.query<{ ruleId: number; total: string }>(
    `SELECT "ruleId", count(*) AS total
       FROM "TicketOrigins"
      WHERE "companyId" = :companyId AND "ruleId" IS NOT NULL
      GROUP BY "ruleId"`,
    { type: QueryTypes.SELECT, replacements: { companyId } }
  );

  const porRegra = new Map(usos.map(u => [Number(u.ruleId), Number(u.total)]));

  return regras.map(r => ({
    id: r.id,
    marcador: r.marcador,
    exemplo: r.exemplo,
    plataforma: r.plataforma,
    campanha: r.campanha || null,
    status: r.status,
    atendimentos: porRegra.get(r.id) || 0,
    createdAt: r.createdAt
  }));
};

export default ListarRegrasDeOrigemService;
