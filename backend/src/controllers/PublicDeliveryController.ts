import { Request, Response } from "express";

import { lerPosicao } from "../helpers/entregaMotoboy";
import ReceberPosicaoService, { avisarUmaVez } from "../services/DeliveryServices/ReceberPosicaoService";
import PublicDeliveryService from "../services/DeliveryServices/PublicDeliveryService";

/**
 * Posição vinda do app de rastreio (Traccar Client: POST de formulário com
 * `id`, `lat`, `lon`, `timestamp`...). Responde 200 SEMPRE que o pedido é
 * legível — inclusive quando a posição é descartada por não haver entrega em
 * andamento. Um erro faria o app guardar o ponto e reenviar para sempre.
 * Só pedido ilegível leva 400 (não adianta reenviar).
 */
export const receive = async (req: Request, res: Response): Promise<Response> => {
  const dados = { ...(req.query || {}), ...(req.body || {}) };
  const posicao = lerPosicao(dados, req.params.token || null);
  if (!posicao) {
    // O Traccar Client registra o aparelho para notificações com só `id` e
    // `notificationToken`, sem posição. Não é erro: responde 200 calado.
    if ((dados as any).notificationToken) return res.status(200).send("ok");
    avisarUmaVez(
      `ilegivel:${req.ip}`,
      `[rastreio] pedido ilegível de ${req.ip}: campos ${Object.keys(dados).join(",") || "(nenhum)"}`
    );
    return res.status(400).send("posição inválida");
  }
  await ReceberPosicaoService(posicao);
  return res.status(200).send("ok");
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  res.setHeader("Cache-Control", "no-store");
  return res.json(await PublicDeliveryService(req.params.token));
};
