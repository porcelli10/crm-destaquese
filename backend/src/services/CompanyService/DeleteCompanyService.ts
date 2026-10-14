import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import Company from "../../models/Company";
import AppError from "../../errors/AppError";

/*
 * A exclusão é EXPLÍCITA e em SQL, por dois motivos medidos em 2026-10-14:
 *
 * 1. `company.destroy()` com `hooks: true` nas associações do model faz o
 *    Sequelize carregar e apagar uma a uma as linhas de usuários, conexões,
 *    contatos, tickets e mensagens, rodando os hooks de cada uma — lento
 *    para empresa com histórico e sujeito a estourar no meio.
 * 2. No banco, as FKs para `Companies` destas tabelas são SET NULL (e a de
 *    `Prompts` é NO ACTION, que RECUSA o delete). Um DELETE cru da empresa
 *    ou falharia ou deixaria usuários, contatos e tickets órfãos, com
 *    `companyId` nulo, para sempre.
 *
 * A ordem respeita as FKs entre elas: o que depende de ticket/contato/usuário
 * sai antes. As demais tabelas com `companyId` são CASCADE no banco e saem
 * junto com a empresa.
 */
const TABELAS_COM_COMPANY_ID_EM_ORDEM = [
  "Messages",
  "TicketTraking",
  "UserRatings",
  "Tickets",
  "Contacts",
  "Whatsapps",
  "Queues",
  "QueueIntegrations",
  "Prompts",
  "Settings",
  "Users"
];

const DeleteCompanyService = async (id: string): Promise<void> => {
  const company = await Company.findOne({
    where: { id }
  });

  if (!company) {
    throw new AppError("ERR_NO_COMPANY_FOUND", 404);
  }

  const companyId = company.id;

  await sequelize.transaction(async transaction => {
    for (const tabela of TABELAS_COM_COMPANY_ID_EM_ORDEM) {
      await sequelize.query(`DELETE FROM "${tabela}" WHERE "companyId" = :companyId`, {
        replacements: { companyId },
        type: QueryTypes.DELETE,
        transaction
      });
    }

    await sequelize.query(`DELETE FROM "Companies" WHERE id = :companyId`, {
      replacements: { companyId },
      type: QueryTypes.DELETE,
      transaction
    });
  });
};

export default DeleteCompanyService;
