import { Request, Response } from "express";

import ShowPublicRouletteService from "../services/RouletteServices/ShowPublicRouletteService";
import GirarRoletaService from "../services/RouletteServices/GirarRoletaService";

/**
 * A página da roleta, aberta por quem escaneou o QR no balcão.
 *
 * Sem login — quem chega aqui é um desconhecido, e é isso mesmo. Quem
 * identifica a campanha é o TOKEN da URL, nunca o corpo do pedido.
 */
export const show = async (req: Request, res: Response): Promise<Response> => {
  const { token } = req.params;
  return res.status(200).json(await ShowPublicRouletteService(token));
};

export const spin = async (req: Request, res: Response): Promise<Response> => {
  const { token } = req.params;
  const { name, phone, email } = req.body || {};

  /*
   * O erro SOBE inteiro, com a mensagem que o serviço lançou.
   *
   * É o oposto do `/public/clique`, que engole tudo e responde 204: lá a
   * página só precisava abrir o WhatsApp, e um 4xx encheria o console do site
   * do cliente por um rastreamento que falhou. Aqui a pessoa está parada na
   * frente da tela esperando a roda girar — "você já girou nesta promoção" e
   * "o telefone está incompleto" mudam o que ela faz em seguida, e o silêncio
   * viraria um botão que não funciona.
   */
  return res
    .status(200)
    .json(await GirarRoletaService({ token, name, phone, email }));
};
