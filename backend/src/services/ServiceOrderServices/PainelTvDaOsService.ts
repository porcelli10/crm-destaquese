import ServiceOrderSituation from "../../models/ServiceOrderSituation";
import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Company from "../../models/Company";
import ServiceOrder from "../../models/ServiceOrder";
import Setting from "../../models/Setting";
import User from "../../models/User";
import { empresaEstaPausada } from "../../helpers/empresaPausada";
import {
  diaDaPrevisao,
  diasAtePrevisao,
  marcasDaOs,
  ordenarParaTv,
  resumoParaTv
} from "../../helpers/painelTvDaOs";
import { alertasDaTv, montarSemana } from "../../helpers/painelTvSemana";
import { gerarToken } from "./PublicServiceOrderService";
import {
  ShowServiceOrderColorService,
  ShowServiceOrderLogoService
} from "./ServiceOrderLogoService";
import { STATUS_QUE_ENCERRAM, rotuloDaOs } from "./serviceOrderStatus";
import { entradaNoStatus, ShowLembretesService } from "./lembretesDaOs";

/**
 * Modo TV das O.S. (2026-11-25): a tela que fica ligada na bancada.
 *
 * ## Um link por EMPRESA, com token, sem login
 *
 * A TV da loja não tem como fazer login e renovar sessão o dia inteiro; um
 * usuário logado nela também deixaria o painel inteiro aberto para quem
 * passar na frente. O link leva um token de 128 bits guardado em
 * `Settings.serviceOrderTvToken` — o mesmo formato do link público da O.S. —
 * e o admin gera outro (o antigo para de valer) ou revoga quando quiser.
 *
 * ## A resposta é montada por INCLUSÃO, e ela vai para uma TV na loja
 *
 * Quem está no balcão lê a tela. Por isso NÃO sai nome nem telefone do
 * cliente, valor, senha do aparelho ou observação interna: só o número da
 * O.S., o equipamento, a situação, o prazo, o primeiro nome do técnico e as
 * marcas de destaque. Campo novo só aparece aqui se for escrito aqui.
 */

export const SERVICE_ORDER_TV_TOKEN_KEY = "serviceOrderTvToken";

/** Teto de cartões: uma TV não rola, e 200 já não cabem em tela nenhuma. */
export const LIMITE_DA_TV = 200;

/** Teto das prontas sem retirada lidas para os alertas do painel da semana. */
export const LIMITE_DE_PRONTAS = 1000;

const settingDoToken = (companyId: number) =>
  Setting.findOne({ where: { companyId, key: SERVICE_ORDER_TV_TOKEN_KEY } });

export const ObterTokenDaTvService = async (
  companyId: number
): Promise<string | null> => {
  const setting = await settingDoToken(companyId);
  return setting?.value || null;
};

/** Gera um token novo; o anterior deixa de valer no mesmo instante. */
export const GerarTokenDaTvService = async (companyId: number): Promise<string> => {
  const token = gerarToken();
  const setting = await settingDoToken(companyId);
  if (setting) {
    await setting.update({ value: token });
  } else {
    await Setting.create({ companyId, key: SERVICE_ORDER_TV_TOKEN_KEY, value: token });
  }
  return token;
};

export const RevogarTokenDaTvService = async (companyId: number): Promise<void> => {
  await Setting.destroy({ where: { companyId, key: SERVICE_ORDER_TV_TOKEN_KEY } });
};

const primeiroNome = (nome?: string | null): string | null => {
  const limpo = String(nome || "").trim();
  return limpo ? limpo.split(/\s+/)[0] : null;
};

const equipamentoDaOs = (os: ServiceOrder): string =>
  [os.equipmentType, os.brand, os.model]
    .map(p => String(p || "").trim())
    .filter(Boolean)
    .join(" · ");

const urlDaLogo = (fileName: string | null): string | null => {
  const base = process.env.BACKEND_URL;
  if (!fileName || !base) return null;
  return `${base.replace(/\/+$/, "")}/public/${fileName}`;
};

/**
 * Token que não é hex de 32 nem é de ninguém responde o MESMO 404: diferenciar
 * contaria a quem tenta adivinhar que chegou perto.
 */
const empresaDoToken = async (token: string): Promise<number> => {
  if (!/^[a-f0-9]{32}$/i.test(String(token || ""))) {
    throw new AppError("ERR_TV_NOT_FOUND", 404);
  }
  const setting = await Setting.findOne({
    where: { key: SERVICE_ORDER_TV_TOKEN_KEY, value: token }
  });
  if (!setting) throw new AppError("ERR_TV_NOT_FOUND", 404);
  return setting.companyId;
};

export const PainelTvPorTokenService = async (
  token: string,
  agora: number = Date.now()
) => {
  const companyId = await empresaDoToken(token);

  // Empresa pausada perde o acesso ao CRM; a TV dela também. Código próprio,
  // e não ERR_COMPANY_PAUSED: aquele faz o painel mandar o navegador ao login,
  // e a TV não tem login.
  if (await empresaEstaPausada(companyId)) {
    throw new AppError("ERR_TV_PAUSED", 403);
  }

  const [company, logo, cor, ordens, lembretes] = await Promise.all([
    Company.findByPk(companyId, { attributes: ["id", "name"] }),
    ShowServiceOrderLogoService(companyId),
    ShowServiceOrderColorService(companyId),
    ServiceOrder.findAll({
      where: { companyId, status: { [Op.notIn]: STATUS_QUE_ENCERRAM } },
      attributes: [
        "id",
        "number",
        "status",
        "equipmentType",
        "brand",
        "model",
        "deliveryForecast",
        "urgent",
        "needsPart",
        "partDescription",
        "openedAt",
        "createdAt",
        // Só para os alertas do painel da semana (entrada no orçamento); não
        // saem na resposta.
        "statusHistory",
        "updatedAt"
      ],
      include: [
        { model: User, as: "technician", attributes: ["id", "name"] },
        { model: ServiceOrderSituation, as: "situation", attributes: ["id", "name", "color"] }
      ],
      order: [["number", "ASC"]],
      // Lê um pouco além do teto: a ordenação por destaque é feita aqui, e
      // cortar no banco pelo número esconderia uma O.S. vencida recente.
      limit: LIMITE_DA_TV * 3
    }),
    ShowLembretesService(companyId)
  ]);

  const ordenadas = ordenarParaTv(ordens, agora);
  const cartoes = ordenadas.map(os => ({
    id: os.id,
    numero: os.number,
    status: os.status,
    situacao: rotuloDaOs(os as any),
    equipamento: equipamentoDaOs(os),
    prazo: diaDaPrevisao(os.deliveryForecast),
    diasParaPrazo: diasAtePrevisao(os.deliveryForecast, agora),
    marcas: marcasDaOs(os, agora),
    peca: os.needsPart ? os.partDescription || null : null,
    tecnico: primeiroNome(os.technician?.name),
    entradaEm: os.openedAt || os.createdAt
  }));

  /*
   * Painel da semana (2026-11-30). As prontas sem retirada vêm numa consulta
   * à parte e SÓ da régua de lembretes em diante (`ativadoEm`): antes dela
   * ninguém marcava a retirada, e o passivo concluído apareceria para sempre.
   * Régua nunca ligada = nem consulta.
   */
  const ativadoEm = lembretes.ativadoEm;
  const prontas = ativadoEm
    ? await ServiceOrder.findAll({
        where: {
          companyId,
          status: "concluido",
          retiradoEm: null,
          abandonadoEm: null,
          closedAt: { [Op.gte]: new Date(ativadoEm) }
        },
        attributes: [
          "id",
          "number",
          "status",
          "equipmentType",
          "brand",
          "model",
          "closedAt",
          "retiradoEm",
          "abandonadoEm"
        ],
        order: [["closedAt", "ASC"]],
        limit: LIMITE_DE_PRONTAS
      })
    : [];

  const { semana, atrasadas } = montarSemana(cartoes, agora);
  const alertas = alertasDaTv(
    ordens.map(os => ({
      numero: os.number,
      equipamento: equipamentoDaOs(os),
      status: os.status,
      abertaEm: os.openedAt || os.createdAt,
      entradaNoOrcamento:
        os.status === "orcamento"
          ? entradaNoStatus(os.statusHistory, "orcamento") || os.updatedAt
          : null,
      deliveryForecast: os.deliveryForecast
    })),
    prontas.map(os => ({
      numero: os.number,
      equipamento: equipamentoDaOs(os),
      status: os.status,
      closedAt: os.closedAt,
      retiradoEm: os.retiradoEm,
      abandonadoEm: os.abandonadoEm
    })),
    ativadoEm,
    agora
  );

  return {
    company: {
      name: company?.name || "",
      logoUrl: urlDaLogo(logo.fileName),
      color: cor
    },
    atualizadoEm: new Date(agora).toISOString(),
    resumo: resumoParaTv(ordens, agora),
    total: ordens.length,
    ordens: cartoes.slice(0, LIMITE_DA_TV),
    // Painel da semana (`?modo=semana` na TV). Campos novos: quem lê só
    // `ordens` continua igual.
    semana,
    atrasadas,
    alertas
  };
};
