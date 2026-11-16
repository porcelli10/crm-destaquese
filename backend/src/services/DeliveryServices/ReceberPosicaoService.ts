import { Op } from "sequelize";

import Courier from "../../models/Courier";
import Delivery from "../../models/Delivery";
import CourierPosition from "../../models/CourierPosition";
import {
  PosicaoRecebida,
  RAIO_CHEGANDO_M,
  STATUS_ATIVOS,
  distanciaMetros
} from "../../helpers/entregaMotoboy";
import { avisarTela, carregarEntrega, marcarChegando } from "./DeliveryService";
import { logger } from "../../utils/logger";

/*
 * Recebe uma posição do app de rastreio (Traccar Client).
 *
 * ## Só grava durante entrega em andamento
 *
 * O app do motoboy fica ligado o dia inteiro; o CRM não. Fora de uma entrega
 * ativa a posição é DESCARTADA — respondemos 200 mesmo assim, senão o app a
 * guardaria e reenviaria para sempre. Ponto gravado ANTES da saída (fila
 * offline do app chegando depois) também é descartado: a loja só sabe onde o
 * motoboy esteve durante a entrega.
 *
 * ## Nunca lança
 *
 * A rota é pública e chamada a cada poucos segundos; qualquer erro vira log.
 */

const RETENCAO_DIAS = 30;
const VISTO_A_CADA_MS = 30 * 1000;
const AVISO_A_CADA_MS = 10 * 60 * 1000;
const avisados = new Map<string, number>();

/** Loga no máximo uma vez a cada 10 min por chave: o app reenvia sem parar. */
export const avisarUmaVez = (chave: string, texto: string): void => {
  const agora = Date.now();
  if (agora - (avisados.get(chave) || 0) < AVISO_A_CADA_MS) return;
  if (avisados.size > 500) avisados.clear();
  avisados.set(chave, agora);
  logger.warn(texto);
};
const PODA_A_CADA_MS = 60 * 60 * 1000;
let ultimaPoda = 0;

const podarSeForHora = () => {
  if (Date.now() - ultimaPoda < PODA_A_CADA_MS) return;
  ultimaPoda = Date.now();
  CourierPosition.destroy({
    where: { recordedAt: { [Op.lt]: new Date(Date.now() - RETENCAO_DIAS * 86400000) } }
  }).catch(err => logger.warn(`[rastreio] poda falhou: ${err?.message}`));
};

export interface Resultado {
  gravado: boolean;
  motivo?: string;
}

const ReceberPosicaoService = async (p: PosicaoRecebida): Promise<Resultado> => {
  try {
    podarSeForHora();

    const motoboy = await Courier.findOne({ where: { trackerToken: p.token, active: true } });
    if (!motoboy) {
      avisarUmaVez(
        `token:${p.token}`,
        `[rastreio] identificador desconhecido ou motoboy desativado: ${String(p.token).slice(0, 6)}…`
      );
      return { gravado: false, motivo: "identificador desconhecido" };
    }

    // "App conectado": sem isso a tela diria "nunca enviou posição" até a
    // primeira entrega, e não haveria como conferir a configuração do celular.
    if (!motoboy.lastSeenAt || Date.now() - new Date(motoboy.lastSeenAt).getTime() > VISTO_A_CADA_MS) {
      await motoboy.update({
        lastSeenAt: new Date(),
        ...(p.battery !== null ? { lastBattery: p.battery } : {})
      });
    }

    const ativas = await Delivery.findAll({
      where: {
        companyId: motoboy.companyId,
        courierId: motoboy.id,
        status: { [Op.in]: STATUS_ATIVOS }
      }
    });
    if (!ativas.length) return { gravado: false, motivo: "sem entrega em andamento" };

    const primeiraSaida = Math.min(
      ...ativas.map(e => (e.startedAt ? new Date(e.startedAt).getTime() : Date.now()))
    );
    if (p.recordedAt.getTime() < primeiraSaida - 60000) {
      return { gravado: false, motivo: "ponto anterior à saída" };
    }

    await CourierPosition.create({
      companyId: motoboy.companyId,
      courierId: motoboy.id,
      lat: p.lat,
      lng: p.lng,
      speed: p.speedKmh,
      bearing: p.bearing,
      accuracy: p.accuracy,
      battery: p.battery,
      recordedAt: p.recordedAt
    } as any);

    // A fila offline do app chega fora de ordem: só o ponto mais novo vira a
    // "posição atual".
    const maisNovo = !motoboy.lastAt || p.recordedAt.getTime() >= new Date(motoboy.lastAt).getTime();
    if (maisNovo) {
      await motoboy.update({
        lastLat: p.lat,
        lastLng: p.lng,
        lastAt: p.recordedAt,
        lastSpeed: p.speedKmh,
        lastBearing: p.bearing,
        ...(p.battery !== null ? { lastBattery: p.battery } : {})
      });
    }

    for (const e of ativas) {
      if (
        maisNovo &&
        e.status === "a_caminho" &&
        e.destLat !== null &&
        e.destLng !== null &&
        distanciaMetros(p.lat, p.lng, e.destLat, e.destLng) <= RAIO_CHEGANDO_M
      ) {
        // Sem await: a mensagem ao cliente não pode atrasar a resposta ao app.
        carregarEntrega(e.id, e.companyId)
          .then(atual => marcarChegando(atual, true))
          .catch(err => logger.warn(`[rastreio] chegando ${e.id}: ${err?.message}`));
      } else {
        avisarTela(e.companyId, e.id);
      }
    }

    return { gravado: true };
  } catch (err: any) {
    logger.warn(`[rastreio] posição não gravada: ${err?.message || err}`);
    return { gravado: false, motivo: "erro" };
  }
};

export default ReceberPosicaoService;
