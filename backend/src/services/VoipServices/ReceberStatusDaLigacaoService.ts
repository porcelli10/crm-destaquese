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

/**
 * Busca duração, custo e o link da gravação no provedor, quando o aviso não
 * os traz. Devolve se achou. Sem `detalhe` no provedor, não há o que buscar.
 */
export const buscarDetalhes = async (ligacao: Call): Promise<boolean> => {
  if (!ligacao.externalId) return false;

  const integracao = await VoipIntegration.findOne({
    where: { companyId: ligacao.companyId }
  });
  const p = provedor(integracao?.provider);
  if (!integracao || !p?.detalhe) return false;
  const cred = credencialDe(integracao);
  if (!cred) return false;

  try {
    const detalhe = await p.detalhe(cred, {
      externalId: ligacao.externalId,
      createdAt: ligacao.createdAt
    });
    if (!detalhe) return false;

    await ligacao.update({
      durationSec: detalhe.durationSec ?? ligacao.durationSec,
      cost: detalhe.cost ?? ligacao.cost,
      recordingUrl: detalhe.recordingUrl ?? ligacao.recordingUrl,
      // Houve conversa, então foi atendida — mesmo que o aviso de "atendida"
      // tenha se perdido no caminho.
      ...(detalhe.durationSec && detalhe.durationSec > 0 && ligacao.status === "nao_atendida"
        ? { status: "encerrada" }
        : {})
    } as any);
    emitirLigacao(ligacao);
    return true;
  } catch (err: any) {
    logger.warn(`[voip] ligação ${ligacao.id}: detalhe indisponível: ${err?.message}`);
    return false;
  }
};

/**
 * Tenta o detalhe em 20 s, 1 min e 3 min depois do fim: o provedor costuma
 * demorar a ter o áudio. Fora da requisição do aviso, que o provedor espera.
 */
const completarDetalhes = (ligacaoId: number): void => {
  const esperas = [20000, 60000, 180000];
  const tentar = (i: number) => {
    setTimeout(async () => {
      try {
        const ligacao = await Call.findByPk(ligacaoId);
        if (!ligacao) return;
        const achou = await buscarDetalhes(ligacao);
        if (!achou && i + 1 < esperas.length) tentar(i + 1);
      } catch {
        // best-effort — a rota da ligação tenta de novo sob demanda
      }
    }, esperas[i]);
  };
  tentar(0);
};

/**
 * A ligação a que o aviso se refere: pelo id do provedor e, se não casar,
 * pela ligação recente e ainda em curso com a MESMA origem e o MESMO destino
 * — o aviso pode chegar antes de o id ser gravado.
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

export interface ResultadoDoAviso {
  tratado: boolean;
  motivo?: string;
  callId?: number;
  status?: string;
}

/**
 * Aplica um aviso de status, já traduzido pelo provedor.
 *
 * **Ligação desconhecida é caso NORMAL**: a conta é da loja, e ela liga por
 * fora do CRM também. Responde "ignorado", nunca erro.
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

  const extra: any = { rawStatus: aviso.bruto || ligacao.rawStatus };
  // O id do aviso fica guardado se a linha ainda não tinha um — é o que faz os
  // próximos avisos casarem pelo caminho rápido.
  if (aviso.externalId && !ligacao.externalId) extra.externalId = aviso.externalId;
  if (aviso.durationSec) extra.durationSec = aviso.durationSec;
  if (aviso.recordingUrl) extra.recordingUrl = aviso.recordingUrl;

  const novo = statusDaFase(
    aviso.fase,
    Boolean(ligacao.answeredAt) || ligacao.status === "atendida"
  );

  if (!deveAplicarStatusDaLigacao(ligacao.status, novo)) {
    await ligacao.update(extra);
    return { tratado: true, motivo: "status_nao_avancou", callId: ligacao.id, status: ligacao.status };
  }

  const agora = new Date();
  await ligacao.update({
    ...extra,
    status: novo,
    ...(novo === "atendida" ? { answeredAt: agora } : {}),
    ...(ehFinal(novo) ? { endedAt: agora } : {})
  } as any);

  emitirLigacao(ligacao);

  if (ehFinal(novo)) {
    if (ligacao.ticketId) {
      RegistrarEventoDoTicketService({
        ticketId: ligacao.ticketId,
        companyId,
        type: "call_ended",
        userId: ligacao.userId,
        payload: { callId: ligacao.id, atendida: novo === "encerrada" }
      });
    }
    if (!ligacao.recordingUrl || !ligacao.durationSec) completarDetalhes(ligacao.id);
  }

  return { tratado: true, callId: ligacao.id, status: novo };
};

export default ReceberStatusDaLigacaoService;
