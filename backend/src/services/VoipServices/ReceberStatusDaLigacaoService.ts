import { Op } from "sequelize";

import Call from "../../models/Call";
import VoipIntegration from "../../models/VoipIntegration";
import {
  deveAplicarStatusDaLigacao,
  ehFinal,
  statusDaFase
} from "../../helpers/ligacaoPeloCrm";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import { credencialDe } from "./VoipIntegrationService";
import { AvisoDeLigacao, provedor } from "./provedorDeVoz";
import { emitirLigacao } from "./emitirLigacao";
import { logger } from "../../utils/logger";

export interface ResultadoDoAviso {
  tratado: boolean;
  motivo?: string;
  callId?: number;
  status?: string;
}

/**
 * Aplica um resultado a uma ligação JÁ ACHADA — o caminho único do aviso
 * (webhook) e da consulta (job). Final é terminal, o resto só avança; ao
 * terminar, vira o marcador `call_ended` na conversa.
 *
 * `aviso.atendida` vence a dedução por `answeredAt`: na consulta ao relatório
 * não houve aviso de "atendida" antes, e a duração real é quem sabe.
 */
export const aplicarAviso = async (
  ligacao: Call,
  aviso: AvisoDeLigacao & { atendida?: boolean; cost?: number | null; failureReason?: string }
): Promise<ResultadoDoAviso> => {
  const extra: any = {};
  if (aviso.bruto) extra.rawStatus = aviso.bruto;
  if (aviso.externalId && !ligacao.externalId) extra.externalId = aviso.externalId;
  if (aviso.durationSec) extra.durationSec = aviso.durationSec;
  if (aviso.cost !== undefined && aviso.cost !== null) extra.cost = aviso.cost;
  if (aviso.recordingUrl) extra.recordingUrl = aviso.recordingUrl;
  if (aviso.failureReason) extra.failureReason = aviso.failureReason;

  const jaFoiAtendida =
    aviso.atendida !== undefined
      ? aviso.atendida
      : Boolean(ligacao.answeredAt) || ligacao.status === "atendida";
  const novo = statusDaFase(aviso.fase, jaFoiAtendida);

  if (!deveAplicarStatusDaLigacao(ligacao.status, novo)) {
    if (Object.keys(extra).length) await ligacao.update(extra);
    return { tratado: true, motivo: "status_nao_avancou", callId: ligacao.id, status: ligacao.status };
  }

  const agora = new Date();
  await ligacao.update({
    ...extra,
    status: novo,
    ...(novo === "atendida" || (novo === "encerrada" && !ligacao.answeredAt)
      ? { answeredAt: agora }
      : {}),
    ...(ehFinal(novo) ? { endedAt: agora } : {})
  } as any);

  emitirLigacao(ligacao);

  if (ehFinal(novo) && ligacao.ticketId) {
    RegistrarEventoDoTicketService({
      ticketId: ligacao.ticketId,
      companyId: ligacao.companyId,
      type: "call_ended",
      userId: ligacao.userId,
      payload: { callId: ligacao.id, atendida: novo === "encerrada" }
    });
  }

  return { tratado: true, callId: ligacao.id, status: novo };
};

/**
 * Procura a gravação no provedor e guarda a referência. Devolve se achou.
 * A referência leva o nome do provedor (`digitalvox:1976`): é ele quem sabe
 * baixar o áudio.
 */
export const buscarGravacao = async (ligacao: Call): Promise<boolean> => {
  if (ligacao.recordingUrl) return true;

  const integracao = await VoipIntegration.findOne({
    where: { companyId: ligacao.companyId }
  });
  const p = provedor(integracao?.provider);
  if (!integracao || !p?.acharGravacao) return false;
  const cred = credencialDe(integracao);
  if (!cred) return false;

  try {
    const achada = await p.acharGravacao(cred, ligacao);
    if (!achada) return false;
    await ligacao.update({
      recordingUrl: `${p.nome}:${achada.ref}`,
      // A duração da gravação é a conversa de verdade; a do relatório pode ser
      // a cobrada (mínimo de 30 s na Digital Vox).
      ...(achada.durationSec ? { durationSec: achada.durationSec } : {})
    } as any);
    emitirLigacao(ligacao);
    return true;
  } catch (err: any) {
    logger.warn(`[voip] ligação ${ligacao.id}: gravação indisponível: ${err?.message}`);
    return false;
  }
};

/**
 * A ligação a que um aviso (webhook) se refere: pelo id do provedor e, se não
 * casar, pela ligação recente e ainda em curso com a mesma origem e destino.
 */
const acharLigacao = async (
  companyId: number,
  aviso: AvisoDeLigacao
): Promise<Call | null> => {
  if (aviso.externalId) {
    const porId = await Call.findOne({
      where: { companyId, externalId: aviso.externalId }
    });
    if (porId) return porId;
  }

  if (!aviso.origem || !aviso.destino) return null;

  return Call.findOne({
    where: {
      companyId,
      origin: aviso.origem,
      destination: aviso.destino,
      status: { [Op.in]: ["iniciando", "chamando", "atendida"] },
      createdAt: { [Op.gte]: new Date(Date.now() - 2 * 60 * 60 * 1000) }
    },
    order: [["createdAt", "DESC"]]
  });
};

/**
 * Aplica um aviso de webhook, já traduzido pelo provedor. **Ligação
 * desconhecida é caso NORMAL** — a loja liga por fora do CRM também.
 */
const ReceberStatusDaLigacaoService = async ({
  companyId,
  aviso
}: {
  companyId: number;
  aviso: AvisoDeLigacao;
}): Promise<ResultadoDoAviso> => {
  const ligacao = await acharLigacao(companyId, aviso);
  if (!ligacao) return { tratado: false, motivo: "ligacao_desconhecida" };
  return aplicarAviso(ligacao, aviso);
};

export default ReceberStatusDaLigacaoService;
