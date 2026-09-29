import { Op } from "sequelize";

import Call from "../../models/Call";
import VoipIntegration from "../../models/VoipIntegration";
import {
  deveAplicarStatusDaLigacao,
  ehFinal,
  faseDoAviso,
  idDoAviso,
  numerosDoAviso,
  dataParaDirectcall,
  StatusDaLigacao
} from "../../helpers/ligacaoPeloCrm";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import { credencialDe } from "./VoipIntegrationService";
import { detalheDaLigacao } from "./directcallApi";
import { emitirLigacao } from "./emitirLigacao";
import { logger } from "../../utils/logger";

/**
 * Busca duração, custo e o link da gravação no extrato da Directcall.
 *
 * O aviso de status NÃO traz nada disso, e o extrato pode demorar a ter a
 * ligação logo que ela acaba. Por isso quem chama tenta algumas vezes
 * (`completarDetalhes`), e a rota de "ouvir gravação" tenta de novo na hora.
 * Devolve se achou.
 */
export const buscarDetalhes = async (ligacao: Call): Promise<boolean> => {
  if (!ligacao.externalId) return false;

  const integracao = await VoipIntegration.findOne({
    where: { companyId: ligacao.companyId }
  });
  if (!integracao) return false;
  const cred = credencialDe(integracao);
  if (!cred) return false;

  try {
    const detalhe = await detalheDaLigacao(cred, {
      callerid: ligacao.externalId,
      de: dataParaDirectcall(new Date(ligacao.createdAt.getTime() - 10 * 60 * 1000)),
      ate: dataParaDirectcall(new Date(Date.now() + 5 * 60 * 1000))
    });
    if (!detalhe) return false;

    await ligacao.update({
      durationSec: detalhe.durationSec ?? ligacao.durationSec,
      cost: detalhe.cost ?? ligacao.cost,
      recordingUrl: detalhe.recordingUrl ?? ligacao.recordingUrl,
      // O extrato é quem sabe: houve conversa, então foi atendida — mesmo que
      // o aviso de ANSWERED do cliente tenha se perdido no caminho.
      ...(detalhe.durationSec && detalhe.durationSec > 0 && ligacao.status === "nao_atendida"
        ? { status: "encerrada" }
        : {})
    } as any);
    emitirLigacao(ligacao);
    return true;
  } catch (err: any) {
    logger.warn(`[voip] ligação ${ligacao.id}: extrato indisponível: ${err?.message}`);
    return false;
  }
};

/**
 * Tenta o extrato em 20 s, 1 min e 3 min depois do fim. Fora da requisição do
 * aviso: a Directcall espera a resposta, e não há por que segurá-la.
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
        // best-effort — a rota de ouvir gravação tenta de novo sob demanda
      }
    }, esperas[i]);
  };
  tentar(0);
};

/**
 * A ligação a que o aviso se refere.
 *
 * 1. Pelo identificador (`callerid` / `uuid-origem`).
 * 2. Senão, pela ligação recente e ainda em curso com a MESMA origem e o
 *    MESMO destino. É o que cobre dois casos: o aviso que chega antes de o
 *    `callerid` ser gravado, e — enquanto não se confirma com uma conta real —
 *    o `uuid-origem` não ser o mesmo valor do `callerid`.
 */
const acharLigacao = async (companyId: number, payload: any): Promise<Call | null> => {
  const id = idDoAviso(payload);
  if (id) {
    const porId = await Call.findOne({ where: { companyId, externalId: id } });
    if (porId) return porId;
  }

  const { origem, destino } = numerosDoAviso(payload);
  if (!origem || !destino) return null;

  return Call.findOne({
    where: {
      companyId,
      origin: origem,
      destination: destino,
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
 * Aplica um aviso de status da Directcall.
 *
 * **Ligação desconhecida é caso NORMAL**: a conta é da loja, e ela liga pelo
 * app e pelo painel da Directcall também — esses avisos chegam aqui igual.
 * Responde "ignorado", nunca erro, senão a Directcall reenviaria para sempre.
 */
const ReceberStatusDaDirectcallService = async ({
  companyId,
  payload
}: {
  companyId: number;
  payload: any;
}): Promise<ResultadoDoAviso> => {
  const ligacao = await acharLigacao(companyId, payload);
  if (!ligacao) return { tratado: false, motivo: "ligacao_desconhecida" };

  const fase = faseDoAviso(payload);
  const bruto = [
    payload?.["origem-status"] || payload?.origem_status,
    payload?.["destino-status"] || payload?.destino_status
  ]
    .filter(Boolean)
    .join("/");

  // O identificador que veio no aviso fica guardado se a linha ainda não tinha
  // um — é o que faz os próximos avisos casarem pelo caminho rápido.
  const id = idDoAviso(payload);
  const extra: any = { rawStatus: bruto || ligacao.rawStatus };
  if (id && !ligacao.externalId) extra.externalId = id;

  let novo: StatusDaLigacao;
  if (fase === "atendida") novo = "atendida";
  else if (fase === "fim") novo = ligacao.answeredAt || ligacao.status === "atendida" ? "encerrada" : "nao_atendida";
  else novo = "chamando";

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
    completarDetalhes(ligacao.id);
  }

  return { tratado: true, callId: ligacao.id, status: novo };
};

export default ReceberStatusDaDirectcallService;
