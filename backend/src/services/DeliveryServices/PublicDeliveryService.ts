import Delivery from "../../models/Delivery";
import Courier from "../../models/Courier";
import Company from "../../models/Company";
import AppError from "../../errors/AppError";
import { nomeDaLojaParaAssinatura } from "../ServiceOrderServices/GenerateServiceOrderPdfService";
import {
  ShowServiceOrderLogoService,
  resolveServiceOrderColor
} from "../ServiceOrderServices/ServiceOrderLogoService";
import {
  SEM_SINAL_MS,
  STATUS_ATIVOS,
  distanciaMetros,
  numeroDaEntrega,
  primeiroNome
} from "../../helpers/entregaMotoboy";
import { trajetoDaEntrega } from "./DeliveryService";

/*
 * O que o CLIENTE vê em /entrega/<token>, sem login.
 *
 * Montado por INCLUSÃO, campo a campo. Fica de fora: telefone e nome
 * completo do motoboy, o identificador do app, a observação interna, o
 * endereço (quem tem o link pode tê-lo recebido encaminhado).
 *
 * A POSIÇÃO só sai com a entrega em andamento. Encerrada ou ainda
 * aguardando, a página mostra a situação e mais nada — o motoboy não fica
 * visível para sempre a quem guardou o link.
 */
const PublicDeliveryService = async (token: string) => {
  const limpo = String(token || "").trim();
  if (!/^[a-f0-9]{32}$/.test(limpo)) throw new AppError("Entrega não encontrada.", 404);

  const e = await Delivery.findOne({
    where: { publicToken: limpo },
    include: [{ model: Courier, as: "courier" }]
  });
  // Token errado e entrega inexistente respondem igual.
  if (!e) throw new AppError("Entrega não encontrada.", 404);

  const [company, logo, cor] = await Promise.all([
    Company.findByPk(e.companyId, { attributes: ["id", "name"] }),
    ShowServiceOrderLogoService(e.companyId).catch(() => ({ fileName: null })),
    resolveServiceOrderColor(e.companyId)
  ]);

  const backend = (process.env.BACKEND_URL || "").replace(/\/+$/, "");
  const ativa = STATUS_ATIVOS.includes(e.status);
  const c = e.courier;
  const temPosicao = ativa && c && c.lastLat !== null && c.lastLng !== null;
  const temDestino = e.destLat !== null && e.destLng !== null;

  return {
    numero: numeroDaEntrega(e.number),
    tipo: e.kind,
    status: e.status,
    loja: {
      nome: nomeDaLojaParaAssinatura(company?.name),
      logo: logo.fileName && backend ? `${backend}/public/${logo.fileName}` : null,
      cor: cor || null
    },
    motoboy: c ? primeiroNome(c.name) : null,
    destino: temDestino && ativa ? { lat: e.destLat, lng: e.destLng } : null,
    posicao: temPosicao
      ? {
          lat: c.lastLat,
          lng: c.lastLng,
          em: c.lastAt,
          velocidade: c.lastSpeed,
          direcao: c.lastBearing,
          semSinal: !c.lastAt || Date.now() - new Date(c.lastAt).getTime() > SEM_SINAL_MS
        }
      : null,
    distanciaM:
      temPosicao && temDestino
        ? distanciaMetros(c.lastLat as number, c.lastLng as number, e.destLat as number, e.destLng as number)
        : null,
    trajeto: ativa ? await trajetoDaEntrega(e, 400) : [],
    saiuEm: e.startedAt,
    chegandoEm: e.arrivingAt,
    encerradaEm: e.finishedAt
  };
};

export default PublicDeliveryService;
