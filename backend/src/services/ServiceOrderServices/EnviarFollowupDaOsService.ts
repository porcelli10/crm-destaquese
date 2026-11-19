import { Op } from "sequelize";

import ServiceOrder from "../../models/ServiceOrder";
import Contact from "../../models/Contact";
import Setting from "../../models/Setting";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { diaCivil, inicioDoDia, fimDoDia } from "../../helpers/periodoDoRelatorio";
import { montarComponentes } from "../../helpers/variaveisDeTemplate";
import { logger } from "../../utils/logger";
import ShowTicketService from "../TicketServices/ShowTicketService";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";
import ResolverDestinoDaOsService from "./ResolverDestinoDaOsService";
import { variaveisDoTemplate } from "./serviceOrderTemplate";
import {
  FOLLOWUP_POSVENDA_KEY,
  parseFollowupConfig,
  FollowupPosVendaConfig
} from "./followupPosVenda";

// Teto por rodada, por empresa. Ligar a opção não pode virar uma enxurrada de
// conversas iniciadas (cada template é cobrado). Mesma régua da cobrança e da
// sincronização de catálogo.
const MAX_POR_RODADA = 50;
const UM_DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Manda o follow-up pós-venda das O.S. finalizadas há N dias (job diário).
 *
 * ## Qual O.S. entra
 *
 * As `concluido` cujo `closedAt` cai no DIA CIVIL `hoje - dias` (fuso do
 * Brasil), ainda sem `followupEnviadoAt`. O corte é um dia só, de propósito:
 *
 * - não repete (o carimbo garante, e o dia é único);
 * - **não estoura o histórico ao LIGAR a opção** — pega no máximo um dia de
 *   O.S. já concluídas, não todas de uma vez. É o cuidado "só daqui pra frente"
 *   da régua de cobrança, aqui pela própria janela.
 *
 * ## Só por template, só no canal oficial
 *
 * 7 dias depois a janela de 24h está fechada, então a mensagem só sai por
 * template aprovado — e template só existe no canal oficial. Sem template
 * configurado/aprovado, loga e pula (como a cobrança). O carimbo
 * `followupEnviadoAt` sobe só no SUCESSO.
 *
 * Best-effort: uma O.S. que falha não derruba as outras, e uma empresa não
 * derruba as demais.
 */
const EnviarFollowupDaOsService = async (): Promise<void> => {
  const settings = await Setting.findAll({
    where: { key: FOLLOWUP_POSVENDA_KEY }
  });

  const empresas = settings
    .map(s => ({ companyId: s.companyId, config: parseFollowupConfig(s.value) }))
    .filter(e => e.config.enabled);

  // Ordenado por empresa, como o job de catálogo: o log de uma rodada fica
  // comparável com o da anterior.
  empresas.sort((a, b) => a.companyId - b.companyId);

  for (const { companyId, config } of empresas) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await enviarDaEmpresa(companyId, config);
    } catch (err: any) {
      logger.error(
        `[O.S. follow-up] falha na empresa ${companyId}: ${err?.message || err}`
      );
    }
  }
};

const enviarDaEmpresa = async (
  companyId: number,
  config: FollowupPosVendaConfig
): Promise<void> => {
  const diaAlvo = diaCivil(Date.now() - config.dias * UM_DIA_MS);

  // `where: any` como o `serviceOrderFilters`: o Op.between com datas não casa
  // com a tipagem do Sequelize para a coluna, e o projeto resolve assim.
  const where: any = {
    companyId,
    status: "concluido",
    followupEnviadoAt: null,
    closedAt: { [Op.between]: [inicioDoDia(diaAlvo), fimDoDia(diaAlvo)] }
  };

  const ordens = await ServiceOrder.findAll({
    where,
    include: [{ model: Contact, as: "contact", attributes: ["id", "name", "number"] }],
    order: [["closedAt", "ASC"]],
    limit: MAX_POR_RODADA
  });

  if (!ordens.length) return;

  logger.info(
    `[O.S. follow-up] empresa ${companyId}: ${ordens.length} O.S. finalizadas em ${diaAlvo} para avisar`
  );

  for (const serviceOrder of ordens) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await enviarUma(companyId, config, serviceOrder);
    } catch (err: any) {
      logger.error(
        `[O.S. follow-up] O.S. ${serviceOrder.id} (empresa ${companyId}): ${err?.message || err}`
      );
    }
  }
};

const enviarUma = async (
  companyId: number,
  config: FollowupPosVendaConfig,
  serviceOrder: ServiceOrder
): Promise<void> => {
  const destino = await ResolverDestinoDaOsService({
    serviceOrder,
    companyId,
    criarContato: false
  });

  if (!destino.ticketId) {
    logger.info(
      `[O.S. follow-up] O.S. ${serviceOrder.id}: sem atendimento para enviar — pulada`
    );
    return;
  }

  const ticket = await ShowTicketService(destino.ticketId, companyId);
  const canal = ticket.whatsapp?.channel;

  if (!canal || !CANAIS_COM_TEMPLATE.includes(canal)) {
    logger.info(
      `[O.S. follow-up] O.S. ${serviceOrder.id}: canal "${canal}" não manda template — pulada`
    );
    return;
  }

  const { variaveis, vazias } = variaveisDoTemplate(config, serviceOrder);
  if (vazias.length) {
    logger.warn(
      `[O.S. follow-up] O.S. ${serviceOrder.id}: template usa {{${vazias.join(
        ", "
      )}}} e falta esse dado — pulada`
    );
    return;
  }

  await EnviarTemplatePeloCanal({
    ticket,
    templateName: config.name,
    languageCode: config.languageCode,
    components: montarComponentes({ manualVariables: variaveis }),
    autor: AUTOR_SISTEMA
  });

  // Carimba só no sucesso: template pendente/recusado lança acima e a O.S. fica
  // sem o carimbo, para tentar de novo enquanto estiver na janela do dia.
  await serviceOrder.update({ followupEnviadoAt: new Date() });

  logger.info(
    `[O.S. follow-up] O.S. ${serviceOrder.id}: enviado pelo template "${config.name}"`
  );
};

export default EnviarFollowupDaOsService;
