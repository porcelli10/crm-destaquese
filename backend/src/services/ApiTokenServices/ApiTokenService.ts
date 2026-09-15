import AppError from "../../errors/AppError";
import ApiToken from "../../models/ApiToken";
import Whatsapp from "../../models/Whatsapp";
import User from "../../models/User";
import {
  gerarTokenDeApi,
  hashDoToken,
  prefixoVisivel
} from "../../helpers/tokenDeApi";
import { logger } from "../../utils/logger";

/**
 * Tokens de API da empresa: criar, listar, revogar e — o que o `tokenAuth`
 * chama — resolver um token recebido para a conexão por onde ele vale.
 *
 * ## Por que existe, além do token da conexão
 *
 * O token da conexão (`Whatsapps.token`) é a credencial de ENVIO daquele
 * número, e era a única forma de usar a API externa. Quem só quer criar card
 * no Kanban ou ler relatórios tinha de copiar aquele segredo do menu
 * Conexões, e revogar o acesso de um integrador exigia trocar o token da
 * conexão inteira — derrubando o agente de IA junto.
 *
 * ## O token amarrado, ou a conexão padrão
 *
 * Todo serviço externo deriva a empresa da CONEXÃO (`Whatsapp.findByPk`), e
 * vários precisam dela de verdade. Em vez de reescrever 18 rotas para
 * aceitarem `companyId`, o `tokenAuth` continua entregando um `whatsappId` —
 * o da amarração, ou a padrão da empresa. É o que faz um token criado hoje
 * valer para tudo que já existe.
 */

const TETO_POR_EMPRESA = 20;

export interface TokenParaTela {
  id: number;
  name: string;
  prefix: string;
  whatsappId: number | null;
  whatsappName: string | null;
  createdBy: string | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

const paraTela = (t: ApiToken): TokenParaTela => ({
  id: t.id,
  name: t.name,
  prefix: t.prefix,
  whatsappId: t.whatsappId ?? null,
  whatsappName: t.whatsapp?.name ?? null,
  createdBy: t.creator?.name ?? null,
  lastUsedAt: t.lastUsedAt ?? null,
  revokedAt: t.revokedAt ?? null,
  createdAt: t.createdAt
});

const INCLUDES = [
  { model: Whatsapp, as: "whatsapp", attributes: ["id", "name"], required: false },
  { model: User, as: "creator", attributes: ["id", "name"], required: false }
];

export const listar = async (companyId: number): Promise<TokenParaTela[]> => {
  const tokens = await ApiToken.findAll({
    where: { companyId },
    include: INCLUDES,
    order: [["id", "DESC"]]
  });
  return tokens.map(paraTela);
};

interface CriarRequest {
  companyId: number;
  userId: number;
  name: string;
  whatsappId?: number | null;
}

/**
 * Devolve o token EM CLARO uma única vez — é a única chance de a pessoa
 * copiá-lo. Depois só o hash existe.
 */
export const criar = async ({
  companyId,
  userId,
  name,
  whatsappId
}: CriarRequest): Promise<{ token: string; registro: TokenParaTela }> => {
  const nome = String(name || "").trim();
  if (!nome) {
    throw new AppError("Dê um nome ao token (ex.: Site, n8n).", 400);
  }
  if (nome.length > 80) {
    throw new AppError("O nome do token é longo demais (máx. 80).", 400);
  }

  /*
   * A conexão entra na BUSCA escopada pela empresa: um id solto amarraria o
   * token à conexão de outro cliente do CRM, e as chamadas dele passariam a
   * enviar e criar atendimento no número de outra empresa.
   */
  let conexao: Whatsapp | null = null;
  if (whatsappId) {
    conexao = await Whatsapp.findOne({
      where: { id: whatsappId, companyId },
      attributes: ["id", "name"]
    });
    if (!conexao) {
      throw new AppError("Conexão não encontrada nesta empresa", 404);
    }
  }

  const ativos = await ApiToken.count({
    where: { companyId, revokedAt: null }
  });
  if (ativos >= TETO_POR_EMPRESA) {
    throw new AppError(
      `A empresa já tem ${TETO_POR_EMPRESA} tokens ativos. Revogue um antes de criar outro.`,
      400
    );
  }

  const token = gerarTokenDeApi();
  const registro = await ApiToken.create({
    companyId,
    name: nome,
    tokenHash: hashDoToken(token),
    prefix: prefixoVisivel(token),
    whatsappId: conexao?.id ?? null,
    createdBy: userId
  } as any);

  logger.info(
    `[api-token] empresa ${companyId}: token "${nome}" (${registro.prefix}…) criado pelo usuário ${userId}${
      conexao ? `, amarrado à conexão ${conexao.id}` : ""
    }`
  );

  const completo = await ApiToken.findByPk(registro.id, { include: INCLUDES });
  return { token, registro: paraTela(completo || registro) };
};

/**
 * Revogar é carimbar `revokedAt`, nunca apagar: o registro de que o token
 * existiu, quem o criou e quando foi usado pela última vez é o que se procura
 * depois de um incidente. Revogar duas vezes é sucesso — o estado pedido já é
 * o que vale.
 */
export const revogar = async (
  companyId: number,
  id: number
): Promise<TokenParaTela> => {
  const token = await ApiToken.findOne({
    where: { id, companyId },
    include: INCLUDES
  });
  if (!token) {
    throw new AppError("Token não encontrado", 404);
  }
  if (!token.revokedAt) {
    await token.update({ revokedAt: new Date() });
    logger.info(
      `[api-token] empresa ${companyId}: token "${token.name}" (${token.prefix}…) revogado`
    );
  }
  return paraTela(token);
};

/** Não realerta o banco a cada chamada: o carimbo sobe no máximo a cada minuto. */
const INTERVALO_DO_CARIMBO_MS = 60_000;

/**
 * O que o `tokenAuth` chama. Devolve a conexão por onde o token vale, ou
 * `null` quando o token não existe ou foi revogado — o middleware transforma
 * os dois no mesmo 401, de propósito: distinguir contaria a quem tenta
 * adivinhar que chegou perto.
 */
export const resolverConexaoDoToken = async (
  token: string
): Promise<{ whatsappId: number; companyId: number } | null> => {
  const registro = await ApiToken.findOne({
    where: { tokenHash: hashDoToken(token), revokedAt: null }
  });
  if (!registro) return null;

  let conexao: Whatsapp | null = null;
  if (registro.whatsappId) {
    conexao = await Whatsapp.findOne({
      where: { id: registro.whatsappId, companyId: registro.companyId },
      attributes: ["id"]
    });
  }
  if (!conexao) {
    /*
     * A padrão da empresa, e na falta dela a mais antiga. NÃO exige
     * `CONNECTED` (o `GetDefaultWhatsApp` exige): relatório e Kanban não
     * precisam de conexão viva, e recusar aqui derrubaria a leitura inteira
     * de uma empresa cujo número caiu por um dia.
     */
    conexao = await Whatsapp.findOne({
      where: { companyId: registro.companyId },
      attributes: ["id"],
      order: [
        ["isDefault", "DESC"],
        ["id", "ASC"]
      ]
    });
  }
  if (!conexao) {
    logger.warn(
      `[api-token] empresa ${registro.companyId}: token "${registro.name}" usado, mas a empresa não tem conexão nenhuma`
    );
    return null;
  }

  // Best-effort e sem `await`: o carimbo não pode segurar nem derrubar a chamada.
  const ultimo = registro.lastUsedAt ? new Date(registro.lastUsedAt).getTime() : 0;
  if (Date.now() - ultimo > INTERVALO_DO_CARIMBO_MS) {
    ApiToken.update(
      { lastUsedAt: new Date() },
      { where: { id: registro.id }, silent: true } as any
    ).catch(err =>
      logger.warn(`[api-token] falha ao carimbar lastUsedAt do token ${registro.id}: ${err?.message}`)
    );
  }

  return { whatsappId: conexao.id, companyId: registro.companyId };
};
