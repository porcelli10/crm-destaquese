import { Request, Response } from "express";

import SmsIntegration from "../models/SmsIntegration";
import ReceberStatusDoDizparosService from "../services/SmsServices/ReceberStatusDoDizparosService";
import { logger } from "../utils/logger";

/**
 * O status de entrega que o provedor devolve.
 *
 * ## Quem é a empresa: o TOKEN da URL, nunca o corpo
 *
 * Cada empresa conecta a **própria** conta no provedor (BYOA) e cola o próprio
 * endereço no painel dele. O token é o que amarra o evento à empresa — e é a
 * única coisa que este endereço prova. Ler um `companyId` do corpo daria a
 * qualquer um a capacidade de escrever status na conta de outro cliente do
 * CRM, que é a mesma armadilha já anotada no callback do Google e no do
 * Instagram (lá a proteção é o `state` assinado).
 *
 * ## Qual código HTTP, e por quê
 *
 * A documentação do Dizparos diz que webhook que não responde 2xx é
 * **reprocessado até 3 vezes, com 5 minutos de intervalo**. Isso transforma o
 * código de resposta numa decisão de produto, não de estilo:
 *
 * | situação | resposta | por quê |
 * |---|---|---|
 * | evento tratado, ou nada a fazer com ele | **200** | repetir não muda nada |
 * | token que não existe | **404** | é o único jeito de uma URL colada errada aparecer NO PAINEL DELES, que é onde a pessoa que configurou está olhando |
 * | erro nosso (banco fora, bug) | **500** | é exatamente para isso que a retentativa deles existe |
 *
 * Um 200 no token errado deixaria a configuração quebrada em silêncio, e o
 * sintoma seria "o status nunca atualiza" — sem nada, em lugar nenhum,
 * dizendo por quê.
 */
export const dizparos = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { token } = req.params;

  /*
   * O token é procurado SEM `active: true`, de propósito.
   *
   * Uma empresa que pausa a integração continua recebendo o status das
   * mensagens que já saíram — elas estão a caminho do aparelho. Recusar aqui
   * congelaria essas linhas no último status conhecido, e a aba Entregas
   * passaria a mentir sobre envios reais.
   */
  const integracao = await SmsIntegration.findOne({
    where: { webhookToken: String(token || "") }
  });

  if (!integracao) {
    logger.warn(
      `[sms:dizparos] webhook com token desconhecido (${String(token).slice(
        0,
        8
      )}…) — confira o endereço colado no painel do provedor`
    );
    return res.status(404).json({ ok: false });
  }

  try {
    const resultado = await ReceberStatusDoDizparosService({
      companyId: integracao.companyId,
      payload: req.body
    });

    return res.status(200).json({ ok: true, ...resultado });
  } catch (err: any) {
    /*
     * Só o inesperado chega aqui — o serviço trata sozinho tudo que é decisão
     * de conteúdo. Devolver 500 é o que faz o provedor tentar de novo em 5
     * minutos, que é a chance de o banco ter voltado.
     */
    logger.error(
      `[sms:dizparos] falha ao tratar o webhook da empresa ${integracao.companyId}: ${err?.message ||
        err}`
    );
    return res.status(500).json({ ok: false });
  }
};
